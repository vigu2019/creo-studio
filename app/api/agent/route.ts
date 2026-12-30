
import { NextResponse } from "next/server";
import { falClient, falAgent } from "@/lib/fal";
import {
  isApprovedModel,
  type GenerationOperation,
} from "@/lib/approved-models";
import { isAuthenticatedRequest } from "@/lib/auth";
import { runApprovedModel } from "@/lib/run-approved-model";

const MAX_REFERENCES = 5;
const MAX_FILE_SIZE = 10 * 1024 * 1024;

function responseData(response: any, referenceUrls: string[] = []) {
  return {
    id: response.id,
    status: response.status,
    output_text: response.output_text,
    artifacts: response.artifacts,
    final_artifacts: response.final_artifacts,
    pending_inputs: response.pending_inputs,
    conversation_id: response.fal?.conversation_id,
    phase: response.fal?.phase,
    reference_urls: referenceUrls,
  };
}

function parsePlan(output: string) {
  const cleaned = output
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();

  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");

  if (start === -1 || end === -1 || end <= start) {
    return null;
  }

  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

function validateReferenceUrl(value: string): string {
  const url = new URL(value);

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("Reference URLs must use HTTP or HTTPS.");
  }

  return url.toString();
}

async function uploadReferences(files: File[], urls: string[]) {
  if (files.length + urls.length > MAX_REFERENCES) {
    throw new Error(`You can attach up to ${MAX_REFERENCES} references.`);
  }

  const uploadedUrls: string[] = [];

  for (const file of files) {
    if (!file.type.startsWith("image/")) {
      throw new Error("Only image references are supported.");
    }

    if (file.size > MAX_FILE_SIZE) {
      throw new Error("Each image must be 10 MB or smaller.");
    }

    uploadedUrls.push(await falClient.storage.upload(file));
  }

  for (const value of urls) {
    uploadedUrls.push(validateReferenceUrl(value));
  }

  return uploadedUrls;
}

function makePlannerPrompt(userPrompt: string, hasReferences: boolean) {
  const example = hasReferences
    ? `{
  "operation": "edit",
  "model": "google/nano-banana-2.1/edit",
  "prompt": "A complete, detailed image-editing prompt"
}`
    : `{
  "operation": "generate",
  "model": "google/nano-banana-2.1",
  "prompt": "A complete, detailed image-generation prompt"
}`;

  return `${userPrompt}

You are CREO Studio's creative planning agent.

Your responsibility is to understand the user's creative intent, ask clarification questions when essential details are missing, and produce a final generation plan.

Do not generate images yourself. Do not execute generation tools. Actual image generation is handled separately by the CREO Studio server.

When clarification is needed, ask concise questions and wait for the user's answers.

When the request is clear, return ONLY a valid JSON object in this exact structure:

${example}

The operation must be either "generate" or "edit".

For text-to-image, you may select only:
- fal-ai/flux/schnell
- fal-ai/flux/dev
- google/nano-banana-2.1
- openai/gpt-image-2

For image editing, you may select only:
- google/nano-banana-2.1/edit
- openai/gpt-image-2/edit

Reference images attached to this request: ${hasReferences ? "Yes" : "No"}.

When reference images are attached, the operation must be "edit" and the model must be one of the approved editing models. When no reference images are attached, the operation must be "generate" and the model must be one of the approved text-to-image models.

Never select a model outside the six listed above. Do not include markdown fences or additional commentary around the final JSON.

Preserve the user's creative intent and any instructions to keep specific parts of a reference image unchanged.`;
}

function modelForOperation(
  model: unknown,
  operation: GenerationOperation
): string | null {
  if (typeof model !== "string") {
    return null;
  }

  if (isApprovedModel(model, operation)) {
    return model;
  }

  const editingModelByGenerationModel: Record<string, string> = {
    "google/nano-banana-2.1": "google/nano-banana-2.1/edit",
    "openai/gpt-image-2": "openai/gpt-image-2/edit",
  };
  const editingModel = editingModelByGenerationModel[model];

  return operation === "edit" &&
    editingModel &&
    isApprovedModel(editingModel, operation)
    ? editingModel
    : null;
}

async function completeAgentResponse(
  response: any,
  referenceUrls: string[]
) {
  const pendingInputs = response.pending_inputs || [];

  const hasPendingInput = pendingInputs.some(
    (item: any) => item.status === "pending"
  );

  if (hasPendingInput) {
    return NextResponse.json(responseData(response, referenceUrls));
  }

  const plan = parsePlan(response.output_text || "");

  if (!plan) {
    return NextResponse.json(responseData(response, referenceUrls));
  }

  const operation: GenerationOperation =
    referenceUrls.length > 0 ? "edit" : "generate";
  const model = modelForOperation(plan.model, operation);
  const creativePrompt = plan.prompt;

  if (!model) {
    return NextResponse.json(
      { error: "The Agent selected a model that is not approved for this operation." },
      { status: 400 }
    );
  }

  if (typeof creativePrompt !== "string" || !creativePrompt.trim()) {
    return NextResponse.json(
      { error: "The Agent did not provide a valid generation prompt." },
      { status: 400 }
    );
  }

  if (operation === "edit" && referenceUrls.length === 0) {
    return NextResponse.json(
      { error: "Image editing requires at least one reference image." },
      { status: 400 }
    );
  }

  const input: Record<string, unknown> = {
    prompt: creativePrompt.trim(),
  };

  if (operation === "edit") {
    input.image_urls = referenceUrls;
  }

  const result = await runApprovedModel(model, operation, input);
  const images = (result.data as any)?.images || [];

  if (!Array.isArray(images) || images.length === 0) {
    return NextResponse.json(
      { error: "The approved model completed without returning an image." },
      { status: 502 }
    );
  }

  const artifact = {
    id: crypto.randomUUID(),
    type: "fal.artifact",
    kind: "media",
    media_type: "image",
    revision: 1,
    files: images
      .filter((image: any) => typeof image.url === "string")
      .map((image: any) => ({
        role: "output",
        url: image.url,
        mime_type: image.content_type || "image/png",
      })),
  };

  if (artifact.files.length === 0) {
    return NextResponse.json(
      { error: "The model response did not contain usable image URLs." },
      { status: 502 }
    );
  }

  return NextResponse.json({
    ...responseData(response, referenceUrls),
    status: "completed",
    output_text: `Your image has been generated using ${model}.`,
    artifacts: [artifact],
    final_artifacts: [artifact],
    selected_model: model,
    operation,
  });
}

export async function POST(request: Request) {
  if (!isAuthenticatedRequest(request)) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  try {
    const contentType = request.headers.get("content-type") || "";

    // Handle clarification and approval answers.
    if (contentType.includes("application/json")) {
      const body = await request.json();

      if (body.action !== "answer") {
        return NextResponse.json(
          { error: "Unsupported JSON request." },
          { status: 400 }
        );
      }

      const {
        response_id,
        input_request_id,
        answer,
      } = body;

      if (
        typeof response_id !== "string" ||
        typeof input_request_id !== "string" ||
        !answer
      ) {
        return NextResponse.json(
          { error: "Invalid Agent answer." },
          { status: 400 }
        );
      }

      const suppliedUrls = Array.isArray(body.reference_urls)
        ? body.reference_urls.filter(
            (value: unknown): value is string =>
              typeof value === "string"
          )
        : [];

      if (suppliedUrls.length > MAX_REFERENCES) {
        return NextResponse.json(
          { error: `You can attach up to ${MAX_REFERENCES} references.` },
          { status: 400 }
        );
      }

      const referenceUrls = suppliedUrls.map(validateReferenceUrl);

      const response = await falAgent.responses.answer(
        response_id,
        {
          input_request_id,
          answer,
        },
        {
          timeoutMs: 5 * 60 * 1000,
        }
      );

      return await completeAgentResponse(response, referenceUrls);
    }

    // Handle new prompts and uploaded reference images.
    const formData = await request.formData();

    const promptValue = formData.get("prompt");
    const conversationValue = formData.get("conversation_id");

    const prompt =
      typeof promptValue === "string" ? promptValue.trim() : "";

    const conversationId =
      typeof conversationValue === "string" && conversationValue
        ? conversationValue
        : undefined;

    if (!prompt) {
      return NextResponse.json(
        { error: "Please provide a valid prompt." },
        { status: 400 }
      );
    }

    const files = formData
      .getAll("references")
      .filter((value): value is File => value instanceof File);

    const urls = formData
      .getAll("reference_urls")
      .filter((value): value is string => typeof value === "string");

    const referenceUrls = await uploadReferences(files, urls);

    const response = await falAgent.run(
      {
        input: [
          {
            role: "user",
            content: [
              {
                type: "input_text",
                text: makePlannerPrompt(prompt, referenceUrls.length > 0),
              },
              ...referenceUrls.map((imageUrl) => ({
                type: "input_image" as const,
                image_url: imageUrl,
              })),
            ],
          },
        ],
        ...(conversationId
          ? { conversation: conversationId }
          : {}),
        fal: {
          on_ambiguity: "ask",
        },
      },
      {
        timeoutMs: 5 * 60 * 1000,
      }
    );

    return await completeAgentResponse(response, referenceUrls);
  } catch (error) {
    console.error("CREO Agent Error:", error);

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Unknown Agent error.",
      },
      { status: 500 }
    );
  }
}
