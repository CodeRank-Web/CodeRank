import { describe, expect, it } from "vitest";
import {
  adminBanCreateSchema,
  adminCandidatePatchSchema,
  adminProgramCreateSchema,
  candidateTaskActionSchema,
  isValidZipBuffer,
  parseJsonBody,
  questionRunSchema,
  roomTokenSchema,
} from "@/lib/validation";

describe("isValidZipBuffer", () => {
  it("accepts standard local file header and empty archive EOCD signatures", () => {
    expect(isValidZipBuffer(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBe(true);
    expect(isValidZipBuffer(new Uint8Array([0x50, 0x4b, 0x05, 0x06]))).toBe(true);
  });

  it("rejects short buffers, spoofed text, and partial PK headers", () => {
    expect(isValidZipBuffer(new Uint8Array([0x50, 0x4b]))).toBe(false);
    expect(isValidZipBuffer(new Uint8Array([0x50, 0x4b, 0x01, 0x02]))).toBe(false);
    expect(isValidZipBuffer(Buffer.from("not a zip archive"))).toBe(false);
  });
});

describe("parseJsonBody & questionRunSchema", () => {
  it("validates well-formed payloads and applies defaults", async () => {
    const req = new Request("http://localhost/api/candidate/questions/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ questionId: "  q-123  ", code: "print(1)" }),
    });
    const res = await parseJsonBody(req, questionRunSchema);
    expect(res.error).toBeUndefined();
    expect(res.data).toEqual({
      questionId: "q-123",
      language: "javascript",
      code: "print(1)",
      mode: "run",
    });
  });

  it("rejects malformed JSON, missing code, invalid mode, and oversized input with 400", async () => {
    const badJson = new Request("http://localhost", { method: "POST", body: "{bad" });
    expect((await parseJsonBody(badJson, questionRunSchema)).error?.status).toBe(400);

    const blankCode = new Request("http://localhost", {
      method: "POST",
      body: JSON.stringify({ questionId: "q1", code: "   " }),
    });
    const blankRes = await parseJsonBody(blankCode, questionRunSchema);
    expect(blankRes.error?.status).toBe(400);
    expect((await blankRes.error?.json()).error).toBe("Write some code before running.");

    const badMode = new Request("http://localhost", {
      method: "POST",
      body: JSON.stringify({ questionId: "q1", code: "x=1", mode: "admin" }),
    });
    expect((await parseJsonBody(badMode, questionRunSchema)).error?.status).toBe(400);

    const hugeInput = new Request("http://localhost", {
      method: "POST",
      body: JSON.stringify({ questionId: "q1", code: "x=1", customInput: "a".repeat(16385) }),
    });
    expect((await parseJsonBody(hugeInput, questionRunSchema)).error?.status).toBe(400);
  });
});

describe("admin & room Zod schemas", () => {
  it("validates ban creation and candidate patch payloads", () => {
    expect(adminBanCreateSchema.safeParse({ userId: "  u1  " }).success).toBe(true);
    expect(adminBanCreateSchema.safeParse({ userId: "" }).success).toBe(false);
    expect(adminCandidatePatchSchema.safeParse({ role: "superadmin" }).success).toBe(false);
    expect(adminCandidatePatchSchema.safeParse({ status: "approved" }).success).toBe(true);
  });

  it("validates program creation, task actions, and room token options", () => {
    expect(adminProgramCreateSchema.safeParse({ name: "  Cohort A  " }).success).toBe(true);
    expect(adminProgramCreateSchema.safeParse({ name: "   " }).success).toBe(false);
    expect(candidateTaskActionSchema.safeParse({ assignmentId: "a1", action: "start" }).success).toBe(true);
    expect(candidateTaskActionSchema.safeParse({ assignmentId: "a1", action: "delete" }).success).toBe(false);
    expect(roomTokenSchema.safeParse({ roomKind: "review", roomSlug: "abc" }).success).toBe(true);
    expect(roomTokenSchema.safeParse({ roomKind: "invalid" }).success).toBe(false);
  });
});
