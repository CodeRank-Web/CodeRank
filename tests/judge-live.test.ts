import { describe, expect, it } from "vitest";
import { executeTestSuite } from "@/lib/codeRunner";

const runLive =
  process.env.RUN_LIVE_JUDGE === "1" && Boolean(process.env.ONLINECOMPILER_API_KEY?.trim());

describe.skipIf(!runLive)("live OnlineCompiler.io judge integration", () => {
  const cases = [
    { input: "2 3\n", expectedOutput: "5", isHidden: false },
    { input: "100 250\n", expectedOutput: "350", isHidden: true },
  ];

  it("passes both visible and hidden test cases for a correct Python solution", async () => {
    const code = "a, b = map(int, input().split())\nprint(a + b)\n";
    const suite = await executeTestSuite("python", code, cases);

    expect(suite.infraError).toBeUndefined();
    expect(suite.compileError).toBeFalsy();
    expect(suite.results).toHaveLength(2);
    expect(suite.results[0].passed).toBe(true);
    expect(suite.results[1].passed).toBe(true);
    expect(suite.results[1].stdout).toBe("");
    expect(suite.results[1].stderr).toBe("");
  }, 30_000);

  it("fails both cases for a wrong Python answer and masks hidden output", async () => {
    const code = "a, b = map(int, input().split())\nprint(a - b)\n";
    const suite = await executeTestSuite("python", code, cases);

    expect(suite.infraError).toBeUndefined();
    expect(suite.results).toHaveLength(2);
    expect(suite.results[0].passed).toBe(false);
    expect(suite.results[0].stdout.trim()).toBe("-1");
    expect(suite.results[1].passed).toBe(false);
    expect(suite.results[1].stdout).toBe("");
    expect(suite.results[1].stderr).toBe("");
  }, 30_000);

  it("captures runtime error on visible case while masking hidden stderr", async () => {
    const code = "a, b = map(int, input().split())\nprint(a // 0)\n";
    const suite = await executeTestSuite("python", code, cases);

    expect(suite.infraError).toBeUndefined();
    expect(suite.results).toHaveLength(2);
    expect(suite.results[0].passed).toBe(false);
    expect(suite.results[1].passed).toBe(false);
    expect(suite.results[1].stdout).toBe("");
    expect(suite.results[1].stderr).toBe("");
  }, 30_000);

  it("reports a compile error for invalid C++ code", async () => {
    const badCpp = "#include <iostream>\nint main() { std::cout << broken_symbol; }\n";
    const suite = await executeTestSuite("cpp", badCpp, cases);

    expect(suite.infraError).toBeUndefined();
    expect(Boolean(suite.compileError) || suite.results.every((r) => !r.passed)).toBe(true);
  }, 30_000);
});
