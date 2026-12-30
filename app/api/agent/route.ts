import { NextResponse } from "next/server";
import { falAgent, falClient } from "@/lib/fal";
import {
  isApprovedModel,
  type GenerationOperation,
} from "@/lib/approved-models";
import { isAuthenticatedRequest } from "@/lib/auth";
import {
  ensurePlannerSkill,
  PLANNER_SKILL_NAME,
} from "@/lib/agent-instructions";

const MAX_REFERENCES = 5;
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_PROMPT_LENGTH = 2_000;

type AgentResponse = Awaited<ReturnType<typeof falAgent.run>>;
type AgentAnswer = Parameters<typeof falAgent.responses.answer>[1]["answer"];
type PlannerPlan = {
  operation: GenerationOperation;
  model: string;
  prompt: string;
};

class AgentInputError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 413 = 400
  ) {
    super(message);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAgentAnswer(value: unknown): value is AgentAnswer {
  if (!isRecord(value)) return false;

  if (value.kind === "approval") {
    return value.decision === "approve" || value.decision === "reject";
  }

  return (
    value.kind === "answers" &&
    Array.isArray(value.answers) &&
    value.answers.every(
      (item) =>
        isRecord(item) &&
        typeof item.question_id === "string" &&
        Array.isArray(item.selected_option_ids) &&
        item.selected_option_ids.every(
          (optionId) => typeof optionId === "string"
        ) &&
        (item.text === undefined || typeof item.text === "string")
    )
  );
}

function parsePlan(output: string): PlannerPlan | null {
  const cleaned = output
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();

  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) return null;

  try {
    const parsed: unknown = JSON.parse(cleaned.slice(start, end + 1));
    if (
      !isRecord(parsed) ||
      (parsed.operation !== "generate" && parsed.operation !== "edit") ||
      typeof parsed.model !== "string" ||
      typeof parsed.prompt !== "string" ||
      !parsed.prompt.trim()
    ) {
      return null;
    }

    return {
      operation: parsed.operation,
      model: parsed.model,
      prompt: parsed.prompt.trim(),
    };
  } catch {
    return null;
  }
}

function validateReferenceUrl(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new AgentInputError("A reference image URL is invalid.");
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new AgentInputError("A reference image URL is invalid.");
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new AgentInputError("Reference URLs must use HTTP or HTTPS.");
  }

  return url.toString();
}

function validateReferenceCount(fileCount: number, urlCount: number) {
  if (fileCount + urlCount > MAX_REFERENCES) {
    throw new AgentInputError(
      `You can attach up to ${MAX_REFERENCES} references.`
    );
  }
}

async function uploadReferences(files: File[], values: unknown[]) {
  validateReferenceCount(files.length, values.length);
  const validatedUrls = values.map(validateReferenceUrl);

  for (const file of files) {
    if (!file.type.startsWith("image/")) {
      throw new AgentInputError("Only image references are supported.");
    }

    if (file.size > MAX_FILE_SIZE) {
      throw new AgentInputError("Each image must be 10 MB or smaller.", 413);
    }
  }

  const referenceUrls: string[] = [];
  for (const file of files) {
    referenceUrls.push(await falClient.storage.upload(file));
  }
  referenceUrls.push(...validatedUrls);

  return referenceUrls;
}

function modelForOperation(
  model: string,
  operation: GenerationOperation
): string | null {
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

function hasAgentExecutionOutput(response: AgentResponse) {
  return (
    response.fal.final_artifact_ids.length > 0 ||
    response.output.some(
      (item) => item.type === "fal.operation" || item.type === "fal.artifact"
    )
  );
}

function responseData(
  response: AgentResponse,
  referenceUrls: string[],
  plan?: PlannerPlan
) {
  return {
    id: response.id,
    status: plan ? "planned" : response.status,
    output_text: response.output_text,
    pending_inputs: response.pending_inputs,
    conversation_id: response.fal.conversation_id,
    phase: response.fal.phase,
    reference_urls: referenceUrls,
    ...(plan ? { plan } : {}),
  };
}

function redactError(error: unknown) {
  const message =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : "Unknown non-Error failure.";
  const secrets = [
    process.env.FAL_KEY,
    process.env.CREO_LOGIN_ID,
    process.env.CREO_LOGIN_PASSWORD,
    process.env.SESSION_SECRET,
  ].filter((value): value is string => Boolean(value));

  return secrets.reduce(
    (redacted, secret) => redacted.split(secret).join("[REDACTED]"),
    message
  );
}

async function completeAgentResponse(
  response: AgentResponse,
  referenceUrls: string[],
  approvalRejected = false
) {
  if (response.pending_inputs.some((item) => item.status === "pending")) {
    return NextResponse.json(responseData(response, referenceUrls));
  }

  if (hasAgentExecutionOutput(response)) {
    console.error("CREO planner response contained an Agent operation or artifact.", {
      responseId: response.id,
    });
    return NextResponse.json(
      {
        error:
          "The Agent returned an uncontrolled operation or image. Please retry the request.",
      },
      { status: 502 }
    );
  }

  if (response.status !== "completed") {
    console.error("CREO planner response did not complete.", {
      responseId: response.id,
      status: response.status,
    });
    return NextResponse.json(
      { error: "The Agent could not produce a valid plan. Please try again." },
      { status: 502 }
    );
  }

  const plan = parsePlan(response.output_text);
  if (!plan) {
    if (approvalRejected && response.status === "completed") {
      return NextResponse.json({
        ...responseData(response, referenceUrls),
        status: "rejected",
        output_text:
          response.output_text || "Approval declined. No image was generated.",
      });
    }

    console.error("CREO planner response did not contain a valid plan.", {
      responseId: response.id,
    });
    return NextResponse.json(
      { error: "The Agent could not produce a valid plan. Please try again." },
      { status: 502 }
    );
  }

  if (plan.prompt.length > MAX_PROMPT_LENGTH) {
    console.error("CREO planner prompt exceeded the supported length.", {
      responseId: response.id,
    });
    return NextResponse.json(
      { error: "The Agent returned an invalid image plan. Please try again." },
      { status: 502 }
    );
  }

  if (plan.operation === "edit" && referenceUrls.length === 0) {
    return NextResponse.json(
      { error: "Image editing requires at least one valid reference image." },
      { status: 400 }
    );
  }

  const operation: GenerationOperation =
    referenceUrls.length > 0 ? "edit" : "generate";
  const model = modelForOperation(plan.model, operation);
  if (!model) {
    console.error("CREO planner selected a model outside the operation allowlist.", {
      responseId: response.id,
      operation,
    });
    return NextResponse.json(
      {
        error:
          "The Agent selected a model that is not approved for this operation. Please retry.",
      },
      { status: 502 }
    );
  }

  return NextResponse.json(
    responseData(response, referenceUrls, {
      operation,
      model,
      prompt: plan.prompt,
    })
  );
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

    if (contentType.includes("application/json")) {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        throw new AgentInputError("Invalid Agent answer.");
      }

      if (!isRecord(body) || body.action !== "answer") {
        throw new AgentInputError("Unsupported JSON request.");
      }

      const { response_id: responseId, input_request_id: inputRequestId } =
        body;
      if (
        typeof responseId !== "string" ||
        !responseId.trim() ||
        typeof inputRequestId !== "string" ||
        !inputRequestId.trim() ||
        !isAgentAnswer(body.answer)
      ) {
        throw new AgentInputError("Invalid Agent answer.");
      }

      const values =
        body.reference_urls === undefined
          ? []
          : Array.isArray(body.reference_urls)
            ? body.reference_urls
            : null;
      if (!values) {
        throw new AgentInputError("Reference image URLs must be a list.");
      }

      const referenceUrls = await uploadReferences([], values);
      const response = await falAgent.responses.answer(
        responseId,
        {
          input_request_id: inputRequestId,
          answer: body.answer,
        },
        { timeoutMs: 5 * 60 * 1000 }
      );

      const approvalRejected =
        body.answer.kind === "approval" &&
        body.answer.decision === "reject";
      return await completeAgentResponse(
        response,
        referenceUrls,
        approvalRejected
      );
    }

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      throw new AgentInputError("Invalid Agent request.");
    }
    const promptValue = formData.get("prompt");
    const conversationValue = formData.get("conversation_id");
    if (typeof promptValue !== "string" || !promptValue.trim()) {
      throw new AgentInputError("Please provide a valid prompt.");
    }

    const prompt = promptValue.trim();
    if (prompt.length > MAX_PROMPT_LENGTH) {
      throw new AgentInputError(
        `Prompts must be ${MAX_PROMPT_LENGTH} characters or fewer.`
      );
    }

    const conversationId =
      typeof conversationValue === "string" && conversationValue.trim()
        ? conversationValue.trim()
        : undefined;
    const fileEntries = formData.getAll("references");
    if (!fileEntries.every((value) => value instanceof File)) {
      throw new AgentInputError("Only image files are supported.");
    }

    const urlEntries = formData.getAll("reference_urls");
    if (!urlEntries.every((value) => typeof value === "string")) {
      throw new AgentInputError("A reference image URL is invalid.");
    }

    const files = fileEntries.filter(
      (value): value is File => value instanceof File
    );
    const referenceUrls = await uploadReferences(files, urlEntries);
    await ensurePlannerSkill();

    const response = await falAgent.run(
      {
        input: [
          {
            role: "user",
            content: [
              { type: "input_text", text: prompt },
              ...referenceUrls.map((imageUrl) => ({
                type: "input_image" as const,
                image_url: imageUrl,
              })),
            ],
          },
        ],
        ...(conversationId ? { conversation: conversationId } : {}),
        fal: {
          on_ambiguity: "ask",
          skills: [PLANNER_SKILL_NAME],
        },
      },
      { timeoutMs: 5 * 60 * 1000 }
    );

    return await completeAgentResponse(response, referenceUrls);
  } catch (error) {
    if (error instanceof AgentInputError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }

    console.error("CREO Agent Error:", redactError(error));
    return NextResponse.json(
      { error: "CREO could not process your request. Please try again." },
      { status: 500 }
    );
  }
}
