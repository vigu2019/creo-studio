import { NextResponse } from "next/server";
import { getAuthSessionId } from "@/lib/auth";

export function GET(request: Request) {
  const sessionId = getAuthSessionId(request);
  if (!sessionId) {
    return NextResponse.json(
      { error: "Authentication required." },
      {
        status: 401,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  return NextResponse.json(
    { sessionId },
    { headers: { "Cache-Control": "no-store" } }
  );
}
