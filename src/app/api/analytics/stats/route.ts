import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { readStats } from "@/lib/analytics-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Fail closed: without ANALYTICS_PASSWORD every request is rejected.
function expectedPassword(): string | null {
  const value = process.env.ANALYTICS_PASSWORD?.trim();
  return value ? value : null;
}

function unauthorized() {
  return NextResponse.json({ error: "unauthorized" }, { status: 401 });
}

// Constant-time comparison: both values are hashed first so lengths always match.
function safeEqual(a: string, b: string): boolean {
  const hashA = createHash("sha256").update(a).digest();
  const hashB = createHash("sha256").update(b).digest();
  return timingSafeEqual(hashA, hashB);
}

async function authorize(request: Request): Promise<boolean> {
  const expected = expectedPassword();
  if (!expected) {
    console.error(
      "analytics: ANALYTICS_PASSWORD is not set - the stats endpoint is disabled",
    );
    return false;
  }
  const header = request.headers.get("x-analytics-password")?.trim();
  if (header && safeEqual(header, expected)) return true;
  if (request.method === "POST") {
    try {
      const body = (await request.clone().json()) as { password?: unknown };
      const submitted =
        typeof body?.password === "string" ? body.password.trim() : "";
      if (submitted && safeEqual(submitted, expected)) return true;
    } catch {
      // fall through
    }
  }
  return false;
}

export async function GET(request: Request) {
  if (!(await authorize(request))) return unauthorized();
  const data = await readStats();
  return NextResponse.json(data);
}

export async function POST(request: Request) {
  if (!(await authorize(request))) return unauthorized();
  const data = await readStats();
  return NextResponse.json(data);
}
