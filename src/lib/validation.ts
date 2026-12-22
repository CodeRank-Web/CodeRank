import { NextResponse } from "next/server";
import { z } from "zod";

export const questionRunSchema = z.object({
  questionId: z
    .string({
      required_error: "questionId is required.",
      invalid_type_error: "questionId is required.",
    })
    .trim()
    .min(1, "questionId is required."),
  language: z
    .string()
    .nullish()
    .transform((v) => v || "javascript"),
  code: z
    .string({
      required_error: "Write some code before running.",
      invalid_type_error: "Write some code before running.",
    })
    .refine((val) => val.trim().length > 0, "Write some code before running.")
    .refine((val) => val.length <= 65536, "Code exceeds the 64 KB size limit."),
  mode: z.enum(["run", "submit"]).optional().default("run"),
  customInput: z
    .string()
    .max(16384, "Custom input exceeds the 16 KB size limit.")
    .nullish(),
});

/**
 * Checks whether a buffer starts with a valid ZIP local file header (PK\x03\x04)
 * or empty archive EOCD record (PK\x05\x06).
 */
export function isValidZipBuffer(buffer: Uint8Array): boolean {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    ((buffer[2] === 0x03 && buffer[3] === 0x04) ||
      (buffer[2] === 0x05 && buffer[3] === 0x06))
  );
}

/**
 * Safely parses JSON and validates it against a Zod schema.
 * Returns HTTP 400 with the first validation issue on failure.
 */
export async function parseJsonBody<T extends z.ZodTypeAny>(
  request: Request,
  schema: T
): Promise<{ data: z.infer<T>; error?: never } | { data?: never; error: NextResponse }> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return {
      error: NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 }),
    };
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message || "Invalid request payload.";
    return {
      error: NextResponse.json({ error: message }, { status: 400 }),
    };
  }

  return { data: parsed.data };
}
