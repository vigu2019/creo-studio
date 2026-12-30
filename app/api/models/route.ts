
import { NextResponse } from "next/server";
import {
  APPROVED_MODELS,
} from "@/lib/approved-models";
import { isAuthenticatedRequest } from "@/lib/auth";

export async function GET(request: Request) {
  if (!isAuthenticatedRequest(request)) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  return NextResponse.json({
    textToImage: APPROVED_MODELS.textToImage,
    imageEditing: APPROVED_MODELS.imageEditing,
  });
}
