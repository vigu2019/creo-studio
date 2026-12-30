
import { NextResponse } from "next/server";
import { falClient } from "@/lib/fal";
import { isAuthenticatedRequest } from "@/lib/auth";

export const maxDuration = 300;

const MODEL = "fal-ai/flux/schnell";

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
    const references = formData.getAll("references");

    if (!prompt) {
      return NextResponse.json(
        { error: "Please enter a creative prompt." },
        { status: 400 }
      );
    }

    if (prompt.length > 2000) {
      return NextResponse.json(
        { error: "Please keep your prompt under 2,000 characters." },
        { status: 400 }
      );
    }

    // Validate uploaded references.
    for (const reference of references) {
      if (reference instanceof File) {
        if (!reference.type.startsWith("image/")) {
          return NextResponse.json(
            { error: "Only image references are supported." },
            { status: 400 }
          );
        }

        if (reference.size > 10 * 1024 * 1024) {
          return NextResponse.json(
            { error: "Each reference image must be under 10 MB." },
            { status: 400 }
          );
        }
      } else {
        try {
          const url = new URL(String(reference));

          if (!["http:", "https:"].includes(url.protocol)) {
            throw new Error("Invalid URL");
          }
        } catch {
          return NextResponse.json(
            { error: "An image reference URL is invalid." },
            { status: 400 }
          );
        }
      }
    }

    // Reference-based generation/editing is not connected yet.
    if (references.length > 0) {
      return NextResponse.json(
        {
          error:
            "Reference-image editing is coming next. For now, remove reference images and generate using your text prompt.",
        },
        { status: 400 }
      );
    }

    // Generate one image using the approved FLUX Schnell model.
    const result = await falClient.subscribe(MODEL, {
      input: {
        prompt,
        image_size: "landscape_4_3",
        num_images: 1,
      },
    });

    const generatedImage = result.data.images?.[0];

    if (!generatedImage?.url) {
      throw new Error("The image model returned no image.");
    }

    const artifact = {
      id: `creo-${Date.now()}`,
      type: "fal.artifact",
      kind: "media",
      media_type: "image",
      revision: 1,
      files: [
        {
          role: "output",
          url: generatedImage.url,
          mime_type: generatedImage.content_type || "image/png",
        },
      ],
    };

    return NextResponse.json({
      mode: "live",
      status: "completed",
      output_text: "Your image has been successfully generated.",
      artifacts: [artifact],
      final_artifacts: [artifact],
    });
  } catch (error) {
    console.error("CREO image generation error:", error);

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Image generation failed. Please try again.",
      },
      { status: 500 }
    );
  }
}
