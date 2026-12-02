import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { setSessionCookie, verifyPassword } from "@/lib/auth";
import { getDb, users } from "@/lib/db";
import { getDatabaseUrl } from "@/lib/env";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address").toLowerCase(),
  password: z.string().min(1, "Password is required").max(128),
});

export async function POST(request: Request) {
  const rate = checkRateLimit(`login:${getClientIp(request)}`, 25, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many login attempts. Please wait a minute." },
      { status: 429 }
    );
  }

  if (!getDatabaseUrl()) {
    return NextResponse.json(
      { error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join("; ") },
      { status: 400 }
    );
  }

  try {
    const db = getDb();
    const [found] = await db
      .select()
      .from(users)
      .where(eq(users.email, parsed.data.email))
      .limit(1);

    if (!found || !verifyPassword(parsed.data.password, found.passwordHash)) {
      return NextResponse.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

    const user = { id: found.id, name: found.name, email: found.email };
    await setSessionCookie(user, request);
    return NextResponse.json({ user });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Failed to sign in.",
      },
      { status: 500 }
    );
  }
}
