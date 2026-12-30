
import { NextResponse } from "next/server";
import { runApprovedModel } from "@/lib/run-approved-model";
import {
  isApprovedModel,
  type GenerationOperation,
} from "@/lib/approved-models";
import { isAuthenticatedRequest } from "@/lib/auth";

const MAX_REFERENCES = 5;
const MAX_FILE_SIZE = 10 * 1024 * 1024;

export async function POST(request: Request) {
  if (!isAuthenticatedRequest(request)) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  try {
    const formData = await request.formData();

    const prompt = String(formData.get("prompt") || "").trim();
    const model = String(formData.get("model") || "");
    const operation = String(formData.get("operation") || "");

    if (!prompt) {
      return NextResponse.json(
        { error: "A prompt is required." },
        { status: 400 }
      );
    }

    if (operation !== "generate" && operation !== "edit") {
      return NextResponse.json(
        { error: "Invalid operation." },
        { status: 400 }
      );
    }

    const task = operation as GenerationOperation;

    if (!isApprovedModel(model, task)) {
      return NextResponse.json(
        { error: "This model is not approved for this operation." },
        { status: 400 }
      );
    }

    const files = formData
      .getAll("references")
      .filter((item): item is File => item instanceof File);

    const urls = formData
      .getAll("reference_urls")
      .filter((item): item is string => typeof item === "string");

    if (files.length + urls.length > MAX_REFERENCES) {
      return NextResponse.json(
        { error: `Maximum ${MAX_REFERENCES} reference images allowed.` },
        { status: 400 }
      );
    }

    if (operation === "edit" && files.length + urls.length === 0) {
      return NextResponse.json(
        { error: "Image editing requires at least one reference image." },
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
          { status: 400 }
        );
      }

      imageUrls.push(await (await import("@/lib/fal")).falClient.storage.upload(file));
    }

    for (const value of urls) {
      try {
        const parsed = new URL(value);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
          throw new Error("Invalid protocol");
        }
        imageUrls.push(parsed.toString());
      } catch {
        return NextResponse.json(
          { error: "A reference image URL is invalid." },
          { status: 400 }
        );
      }
    }

    const input: Record<string, unknown> = { prompt };

    if (operation === "edit") {
      input.image_urls = imageUrls;
    }

    const result = await runApprovedModel(model, task, input);
    const images = result.data?.images || [];

    return NextResponse.json({
      status: "completed",
      operation,
      model,
      images,
    });
  } catch (error) {
    console.error("Controlled generation error:", error);

    return NextResponse.json(
      { error: "Image generation failed. Please try again." },
      { status: 500 }
    );
  }
}
