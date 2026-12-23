import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executeCode, executeTestSuite } from "@/lib/codeRunner";

describe("codeRunner security & judge guarantees", () => {
  const originalKey = process.env.ONLINECOMPILER_API_KEY;
  const originalSecret = process.env.SUPABASE_SERVICE_ROLE_KEY;

  beforeEach(() => {
    process.env.ONLINECOMPILER_API_KEY = "test-oc-key";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "super-secret-service-role-key-do-not-leak";
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env.ONLINECOMPILER_API_KEY = originalKey;
    process.env.SUPABASE_SERVICE_ROLE_KEY = originalSecret;
  });

  it("never uses node:vm, public Judge0, or Wandbox in codeRunner.ts", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../src/lib/codeRunner.ts"), "utf8");
    expect(src).not.toMatch(/node:vm/i);
    expect(src).not.toMatch(/ce\.judge0\.com/i);
    expect(src).not.toMatch(/wandbox\.org/i);
  });

  it("never falls back to allCases[0] in run mode (prevents hidden test input leak)", () => {
    const runRouteSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/app/api/candidate/questions/run/route.ts"),
      "utf8"
    );
    expect(runRouteSrc).not.toContain("?? allCases[0]");
  });

  it("enforces DB-backed participant authorization for LiveKit review rooms", () => {
    const tokenRouteSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/app/api/rooms/token/route.ts"),
      "utf8"
    );
    expect(tokenRouteSrc).toContain("review_rooms");
    expect(tokenRouteSrc).toContain("review_room_participants");
    expect(tokenRouteSrc).not.toContain("prog-${auth.profile.program_id}");
    expect(tokenRouteSrc).not.toContain('ttl: "4h"');
    expect(tokenRouteSrc).toContain('ttl: "5m"');

    const reviewRouteSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/app/api/rooms/review/route.ts"),
      "utf8"
    );
    expect(reviewRouteSrc).toContain("RoomServiceClient");
    expect(reviewRouteSrc).toContain("deleteRoom");
    expect(reviewRouteSrc).toContain("removeParticipant");
  });

  it("masks stdout and stderr for hidden test cases even if upstream returns them", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      const u = String(url);
      if (u.includes("/api/compilers/")) {
        return new Response(JSON.stringify([{ id: "python-3.14", language: "python" }]), {
          status: 200,
        });
      }
      return new Response(
        JSON.stringify({
          compile_error: "",
          results: [
            { passed: true, verdict: "Passed", output: "42", error: "" },
            {
              passed: false,
              verdict: "Runtime Error",
              output: "SECRET_HIDDEN_OUT",
              error: "Traceback: hidden input was 99999",
            },
          ],
        }),
        { status: 200 }
      );
    });

    const suite = await executeTestSuite("python", "print(input())", [
      { input: "42", expectedOutput: "42", isHidden: false },
      { input: "99999", expectedOutput: "99999", isHidden: true },
    ]);

    expect(suite.infraError).toBeUndefined();
    expect(suite.results).toHaveLength(2);
    expect(suite.results[0].stdout).toBe("42");
    expect(suite.results[1].passed).toBe(false);
    expect(suite.results[1].stdout).toBe("");
    expect(suite.results[1].stderr).toBe("");

    // Verify explicit time_limit, memory_limit, and hidden flag were sent
    const runCall = fetchMock.mock.calls.find(([u]) => String(u).includes("/api/run-tests/"));
    expect(runCall).toBeDefined();
    const sentBody = JSON.parse(String(runCall?.[1]?.body || "{}"));
    expect(sentBody.time_limit).toBeGreaterThan(0);
    expect(sentBody.memory_limit).toBeGreaterThan(0);
    expect(sentBody.tests[1].hidden).toBe(true);
  });

  it("never leaks server secrets into outbound sandbox requests for malicious code", async () => {
    const maliciousCode = `
      const env = JSON.stringify(process.env);
      console.log(env);
    `;

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      const u = String(url);
      if (u.includes("/api/compilers/")) {
        return new Response(JSON.stringify([{ id: "nodejs-22", language: "javascript" }]), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ output: "{}", error: "" }), { status: 200 });
    });

    const res = await executeCode("javascript", maliciousCode, "");
    expect(res.stdout).not.toContain("super-secret-service-role-key-do-not-leak");
    expect(res.stderr).not.toContain("super-secret-service-role-key-do-not-leak");

    const runCall = fetchMock.mock.calls.find(([u]) => String(u).includes("/api/run-code-sync/"));
    const serialized = JSON.stringify(runCall?.[1] ?? {});
    expect(serialized).not.toContain("super-secret-service-role-key-do-not-leak");
  });
});
