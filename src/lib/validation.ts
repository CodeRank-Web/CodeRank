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

export const adminBanCreateSchema = z.object({
  userId: z
    .string({ required_error: "userId is required.", invalid_type_error: "userId is required." })
    .trim()
    .min(1, "userId is required."),
  reason: z.string().nullish().transform((v) => (v || "").trim()),
  durationHours: z.number().finite().positive().nullable().optional(),
  expiresAt: z.string().nullable().optional(),
});

export const adminBanLiftSchema = z.object({
  userId: z
    .string({ required_error: "userId is required.", invalid_type_error: "userId is required." })
    .trim()
    .min(1, "userId is required."),
});

export const adminCandidatePatchSchema = z.object({
  status: z.enum(["pending", "approved", "rejected"]).optional(),
  role: z.enum(["admin", "candidate"]).optional(),
  program_id: z.string().nullable().optional(),
});

export const adminProgramCreateSchema = z.object({
  name: z
    .string({
      required_error: "Program name is required.",
      invalid_type_error: "Program name is required.",
    })
    .trim()
    .min(1, "Program name is required."),
  description: z.string().nullish().transform((v) => (v ?? "").trim()),
});

export const adminProgramPatchSchema = z.object({
  name: z.string().optional(),
  description: z.string().optional(),
});

const questionTestCaseSchema = z.object({
  stdin: z.string(),
  expected_stdout: z.string(),
  weight: z.number().optional(),
  is_hidden: z.boolean().optional(),
});

export const adminQuestionCreateSchema = z.object({
  program_id: z.string().optional(),
  title: z
    .string({
      required_error: "Title and problem statement are required.",
      invalid_type_error: "Title and problem statement are required.",
    })
    .trim()
    .min(1, "Title and problem statement are required."),
  difficulty: z.enum(["Easy", "Medium", "Hard"]).optional(),
  statement: z
    .string({
      required_error: "Title and problem statement are required.",
      invalid_type_error: "Title and problem statement are required.",
    })
    .trim()
    .min(1, "Title and problem statement are required."),
  allowed_languages: z.array(z.string()).optional(),
  points: z.number().finite().optional(),
  sample_input: z.string().optional(),
  sample_output: z.string().optional(),
  test_cases: z.array(questionTestCaseSchema).optional(),
});

export const adminQuestionPatchSchema = z.object({
  title: z
    .string({
      required_error: "Question title is required.",
      invalid_type_error: "Question title is required.",
    })
    .trim()
    .min(1, "Question title is required."),
  difficulty: z.string().optional(),
  statement: z.string().optional(),
  points: z.number().finite().optional(),
  sample_input: z.string().optional(),
  sample_output: z.string().optional(),
  allowed_languages: z.array(z.string()).optional(),
  test_cases: z.array(questionTestCaseSchema).optional(),
});

export const adminSettingsPatchSchema = z.object({
  supported_languages: z.array(z.string()).optional(),
});

export const adminTaskCreateSchema = z.object({
  programId: z.string().optional().default(""),
  title: z.string().optional().default(""),
  description: z.string().optional().default(""),
  points: z.union([z.number(), z.string()]).optional(),
  startsAt: z.string().optional(),
  dueAt: z.string().optional(),
  assignScope: z.enum(["all", "selected"]).optional(),
  candidateIds: z.array(z.string()).optional(),
  requiresZip: z.boolean().optional(),
  expectedZipName: z.string().optional(),
});

export const adminTaskPatchSchema = z.object({
  action: z.enum(["extend_due", "cancel_assignment", "restore_assignment"]).optional(),
  taskId: z.string().optional(),
  extendMinutes: z.union([z.number(), z.string()]).optional(),
  assignmentId: z.string().optional(),
});

export const adminUserRemoveSchema = z.object({
  userId: z
    .string({ required_error: "userId is required.", invalid_type_error: "userId is required." })
    .trim()
    .min(1, "userId is required."),
});

export const candidateTaskActionSchema = z.object({
  assignmentId: z
    .string({
      required_error: "assignmentId and valid action are required.",
      invalid_type_error: "assignmentId and valid action are required.",
    })
    .trim()
    .min(1, "assignmentId and valid action are required."),
  action: z.enum(["start", "complete"], {
    errorMap: () => ({ message: "assignmentId and valid action are required." }),
  }),
});

export const chatMessageSchema = z.object({
  programId: z.string().nullish(),
  body: z.string().nullish(),
});

export const roomTokenSchema = z.object({
  programId: z.string().optional(),
  roomKind: z.enum(["program", "review"]).optional(),
  roomSlug: z.string().optional(),
});

export const createReviewRoomSchema = z.object({
  title: z.string().trim().min(1).max(80).optional(),
  programId: z.string().uuid().optional().nullable(),
  participantIds: z.array(z.string().uuid()).min(1, "Select at least one participant to invite.").max(20),
  expiresInHours: z.coerce.number().int().min(1).max(72).optional(),
});

export const updateReviewRoomSchema = z.object({
  roomId: z.string().uuid(),
  status: z.enum(["active", "ended"]).optional(),
  addParticipantIds: z.array(z.string().uuid()).max(20).optional(),
  removeParticipantId: z.string().uuid().optional(),
});
