import { NextResponse } from "next/server";
import { falClient } from "@/lib/fal";
import { runApprovedModel } from "@/lib/run-approved-model";
import {
  isApprovedModel,
  type GenerationOperation,
} from "@/lib/approved-models";
import { isAuthenticatedRequest } from "@/lib/auth";

const MAX_REFERENCES = 5;
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_PROMPT_LENGTH = 2_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: Request) {
  if (!isAuthenticatedRequest(request)) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  try {
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        { error: "Invalid generation request." },
        { status: 400 }
      );
    }
    const promptValue = formData.get("prompt");
    const modelValue = formData.get("model");
    const operationValue = formData.get("operation");

    if (typeof promptValue !== "string" || !promptValue.trim()) {
      return NextResponse.json(
        { error: "A prompt is required." },
        { status: 400 }
      );
    }

    const prompt = promptValue.trim();
    if (prompt.length > MAX_PROMPT_LENGTH) {
      return NextResponse.json(
        { error: `Prompts must be ${MAX_PROMPT_LENGTH} characters or fewer.` },
        { status: 400 }
      );
    }

    if (
      typeof modelValue !== "string" ||
      typeof operationValue !== "string" ||
      (operationValue !== "generate" && operationValue !== "edit")
    ) {
      return NextResponse.json(
        { error: "Invalid operation or model." },
        { status: 400 }
      );
    }

    const operation: GenerationOperation = operationValue;
    const fileEntries = formData.getAll("references");
    const urlEntries = formData.getAll("reference_urls");
    if (!fileEntries.every((value) => value instanceof File)) {
      return NextResponse.json(
        { error: "Only image files are supported." },
        { status: 400 }
      );
    }
    if (!urlEntries.every((value) => typeof value === "string")) {
      return NextResponse.json(
        { error: "A reference image URL is invalid." },
        { status: 400 }
      );
    }

    const files = fileEntries.filter(
      (value): value is File => value instanceof File
    );
    const referenceValues = urlEntries.filter(
      (value): value is string => typeof value === "string"
    );
    const referenceCount = files.length + referenceValues.length;
    if (referenceCount > MAX_REFERENCES) {
      return NextResponse.json(
        { error: `Maximum ${MAX_REFERENCES} reference images allowed.` },
        { status: 400 }
      );
    }

    const expectedOperation = referenceCount > 0 ? "edit" : "generate";
    if (operation !== expectedOperation) {
      return NextResponse.json(
        {
          error:
            "The operation must match whether reference images are included.",
        },
        { status: 400 }
      );
    }

    if (!isApprovedModel(modelValue, operation)) {
      return NextResponse.json(
        { error: "This model is not approved for this operation." },
        { status: 400 }
      );
    }

    const imageUrls: string[] = [];
    for (const file of files) {
      if (!file.type.startsWith("image/")) {
        return NextResponse.json(
          { error: "Only image files are supported." },
          { status: 400 }
        );
      }

      if (file.size > MAX_FILE_SIZE) {
        return NextResponse.json(
          { error: "Each image must be 10 MB or smaller." },
          { status: 413 }
        );
      }
    }

    const validatedUrls: string[] = [];
    for (const value of referenceValues) {
      try {
        const url = new URL(value);
        if (url.protocol !== "http:" && url.protocol !== "https:") {
          throw new Error("Unsupported protocol");
        }
        validatedUrls.push(url.toString());
      } catch {
        return NextResponse.json(
          { error: "A reference image URL is invalid or uses an unsupported protocol." },
          { status: 400 }
        );
      }
    }

    for (const file of files) {
      imageUrls.push(await falClient.storage.upload(file));
    }
    imageUrls.push(...validatedUrls);

    const input: Record<string, unknown> = { prompt };
    if (operation === "edit") {
      if (imageUrls.length === 0) {
        return NextResponse.json(
          { error: "Image editing requires at least one valid reference image." },
          { status: 400 }
        );
      }
      input.image_urls = imageUrls;
    }

    const result = await runApprovedModel(modelValue, operation, input);
    const rawImages: unknown = result.data.images;
    const artifactFiles = Array.isArray(rawImages)
      ? rawImages.flatMap((image: unknown) =>
          isRecord(image) && typeof image.url === "string"
            ? [
                {
                  role: "output",
                  url: image.url,
                  mime_type:
                    typeof image.content_type === "string"
                      ? image.content_type
                      : "image/png",
                ...(typeof image.width === "number" &&
                Number.isInteger(image.width) &&
                image.width > 0
                  ? { width: image.width }
                  : {}),
                ...(typeof image.height === "number" &&
                Number.isInteger(image.height) &&
                image.height > 0
                  ? { height: image.height }
                  : {}),
                },
              ]
            : []
        )
      : [];
    if (artifactFiles.length === 0) {
      return NextResponse.json(
        { error: "The approved model did not return an image." },
        { status: 502 }
      );
    }

    const artifacts = [
      {
        id: crypto.randomUUID(),
        type: "fal.artifact",
        kind: "media",
        media_type: "image",
        revision: 1,
        files: artifactFiles,
      },
    ];

    return NextResponse.json({
      status: "completed",
      operation,
      model: modelValue,
      images: artifactFiles.map((file) => ({
        url: file.url,
        content_type: file.mime_type,
      })),
      output_text:
        operation === "edit"
          ? `Your reference image has been edited with ${modelValue}.`
          : `Your image has been generated with ${modelValue}.`,
      artifacts,
      final_artifacts: artifacts,
    });
  } catch (error) {
    console.error(
      "Controlled generation error:",
      error instanceof Error ? error.name : "Unknown failure."
    );

    return NextResponse.json(
      { error: "Image generation failed. Please try again." },
      { status: 500 }
    );
  }
}
