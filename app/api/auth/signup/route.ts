import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { hashPassword, setSessionCookie } from "@/lib/auth";
import { getDb, users } from "@/lib/db";
import { getDatabaseUrl } from "@/lib/env";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const signupSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(80),
  email: z.string().trim().email("Enter a valid email address").toLowerCase(),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters")
    .max(128),
});

export async function POST(request: Request) {
  const rate = checkRateLimit(`signup:${getClientIp(request)}`, 15, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many sign-up attempts. Please wait a minute." },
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

  const parsed = signupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join("; ") },
      { status: 400 }
    );
  }

  try {
    const db = getDb();
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, parsed.data.email))
      .limit(1);

    if (existing.length > 0) {
      return NextResponse.json(
        { error: "An account with that email already exists." },
        { status: 409 }
      );
    }

    const passwordHash = hashPassword(parsed.data.password);
    const [created] = await db
      .insert(users)
      .values({
        name: parsed.data.name,
        email: parsed.data.email,
        passwordHash,
      })
      .returning({
        id: users.id,
        name: users.name,
        email: users.email,
      });

    await setSessionCookie(created, request);
    return NextResponse.json({ user: created }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to create account.",
      },
      { status: 500 }
    );
  }
}
