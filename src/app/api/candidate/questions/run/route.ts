import { NextResponse } from "next/server";
import vm from "node:vm";
import { isAdminRole, requireApprovedUser } from "@/lib/auth";
import { getQuestionDifficultyPoints } from "@/lib/questionPoints";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface TestCase {
  input: string;
  expectedOutput: string;
  isHidden?: boolean;
}

interface ExecResult {
  stdout: string;
  stderr: string;
  timedOut?: boolean;
}

const WANDBOX_COMPILERS: Record<string, string> = {
  python: "cpython-3.12.7",
  cpp: "gcc-13.2.0",
  c: "gcc-13.2.0-c",
  java: "openjdk-jdk-22+36",
};

function parseTestCases(raw: unknown): TestCase[] {
  let list: unknown = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];

  const result: TestCase[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    result.push({
      input: String(obj.input ?? obj.stdin ?? ""),
      expectedOutput: String(
        obj.expected_output ?? obj.expectedOutput ?? obj.output ?? obj.expected ?? ""
      ),
      isHidden: Boolean(obj.is_hidden ?? obj.isHidden ?? obj.hidden ?? false),
    });
  }
  return result;
}

function runJavaScriptInSandbox(code: string, stdin: string): ExecResult {
  const logs: string[] = [];
  const errors: string[] = [];
  const lines = stdin.replace(/\r\n/g, "\n").split("\n");
  let lineIdx = 0;

  const sandbox = {
    console: {
      log: (...args: unknown[]) =>
        logs.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ")),
      error: (...args: unknown[]) =>
        errors.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ")),
    },
    INPUT: stdin,
    readline: () => (lineIdx < lines.length ? lines[lineIdx++] : ""),
    print: (...args: unknown[]) => logs.push(args.map(String).join(" ")),
  };

  try {
    const context = vm.createContext(sandbox);
    const wrapped = `(function() {\n${code}\n})();`;
    vm.runInContext(wrapped, context, { timeout: 2500 });
    return {
      stdout: logs.join("\n").trim(),
      stderr: errors.join("\n").trim(),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      stdout: logs.join("\n").trim(),
      stderr: msg,
      timedOut: msg.toLowerCase().includes("timed out"),
    };
  }
}

async function runViaWandbox(language: string, code: string, stdin: string): Promise<ExecResult> {
  const compiler = WANDBOX_COMPILERS[language];
  if (!compiler) {
    return { stdout: "", stderr: `Unsupported language: ${language}` };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch("https://wandbox.org/api/compile.json", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        compiler,
        code,
        stdin,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      return { stdout: "", stderr: `Execution service returned HTTP ${res.status}` };
    }

    const data = (await res.json()) as {
      program_output?: string;
      program_error?: string;
      compiler_error?: string;
    };

    const stderr = [data.compiler_error, data.program_error].filter(Boolean).join("\n").trim();
    return {
      stdout: (data.program_output || "").trim(),
      stderr,
    };
  } catch (err) {
    return {
      stdout: "",
      stderr: err instanceof Error ? err.message : "Execution timed out or failed.",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function executeCode(language: string, code: string, stdin: string): Promise<ExecResult> {
  const lang = language.toLowerCase();
  if (lang === "javascript" || lang === "js") {
    return runJavaScriptInSandbox(code, stdin);
  }
  return runViaWandbox(lang, code, stdin);
}

function normalizeOut(text: string): string {
  return text.replace(/\r\n/g, "\n").trim();
}

export async function POST(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;

  let body: {
    questionId?: string;
    language?: string;
    code?: string;
    mode?: "run" | "submit";
    customInput?: string;
  } = {};

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const questionId = body.questionId?.trim() || "";
  const language = (body.language || "javascript").trim().toLowerCase();
  const code = body.code || "";
  const mode = body.mode === "submit" ? "submit" : "run";

  if (!questionId) {
    return NextResponse.json({ error: "questionId is required." }, { status: 400 });
  }
  if (!code.trim()) {
    return NextResponse.json({ error: "Write some code before running." }, { status: 400 });
  }
  if (code.length > 65536) {
    return NextResponse.json({ error: "Code exceeds 64 KB size limit." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: question, error: qErr } = await admin
    .from("questions")
    .select("*")
    .eq("id", questionId)
    .maybeSingle();

  if (qErr || !question) {
    return NextResponse.json({ error: "Question not found." }, { status: 404 });
  }

  const qObj = question as Record<string, unknown>;
  const isAdmin = isAdminRole(auth.profile.role);
  const qProg = qObj.program_id ? String(qObj.program_id) : null;
  if (!isAdmin && qProg && qProg !== auth.profile.program_id) {
    return NextResponse.json(
      { error: "This question does not belong to your assigned program." },
      { status: 403 }
    );
  }

  const difficultyPoints = getQuestionDifficultyPoints(qObj.difficulty ?? qObj.level);

  // Custom input quick run
  if (mode === "run" && typeof body.customInput === "string" && body.customInput.length > 0) {
    const exec = await executeCode(language, code, body.customInput);
    return NextResponse.json({
      mode: "custom",
      stdout: exec.stdout,
      stderr: exec.stderr,
      passedTests: 0,
      totalTests: 0,
      solved: false,
      awardedPoints: 0,
      newlyEarnedPoints: 0,
      results: [],
    });
  }

  const allCases = parseTestCases(qObj.test_cases ?? qObj.testCases ?? qObj.tests);
  const sampleInput = String(qObj.sample_input ?? qObj.sampleInput ?? "");
  const sampleOutput = String(qObj.sample_output ?? qObj.sampleOutput ?? "");

  if (allCases.length === 0 && (sampleInput || sampleOutput)) {
    allCases.push({ input: sampleInput, expectedOutput: sampleOutput, isHidden: false });
  }

  // Load existing solution so we never revoke already-earned points
  const { data: existing } = await admin
    .from("question_solutions")
    .select("solved, awarded_points")
    .eq("question_id", questionId)
    .eq("candidate_id", auth.profile.id)
    .maybeSingle();

  const previouslySolved = Boolean(existing?.solved);
  const previousPoints = Number(existing?.awarded_points ?? 0) || 0;

  if (allCases.length === 0) {
    const exec = await executeCode(language, code, "");
    const solvedNow = mode === "submit" && !exec.stderr;
    const finalSolved = previouslySolved || solvedNow;
    const finalPoints = finalSolved ? Math.max(previousPoints, difficultyPoints) : 0;
    const newlyEarnedPoints = solvedNow && !previouslySolved ? difficultyPoints : 0;

    if (mode === "submit") {
      await admin.from("question_solutions").upsert(
        {
          question_id: questionId,
          candidate_id: auth.profile.id,
          language,
          code,
          passed_tests: solvedNow ? 1 : 0,
          total_tests: 1,
          solved: finalSolved,
          awarded_points: finalPoints,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "question_id,candidate_id" }
      );
    }

    return NextResponse.json({
      mode,
      stdout: exec.stdout,
      stderr: exec.stderr,
      passedTests: solvedNow ? 1 : 0,
      totalTests: 0,
      solved: solvedNow,
      awardedPoints: finalPoints,
      newlyEarnedPoints,
      results: [],
    });
  }

  const casesToRun =
    mode === "submit" ? allCases : allCases.filter((c) => !c.isHidden).slice(0, 5);
  const effectiveCases = casesToRun.length > 0 ? casesToRun : allCases.slice(0, 3);

  const results: Array<{
    index: number;
    passed: boolean;
    hidden: boolean;
    input: string;
    expectedOutput: string;
    actualOutput: string;
    stderr: string;
  }> = [];

  let passedCount = 0;

  for (let i = 0; i < effectiveCases.length; i += 1) {
    const tc = effectiveCases[i];
    const exec = await executeCode(language, code, tc.input);
    const passed = !exec.stderr && normalizeOut(exec.stdout) === normalizeOut(tc.expectedOutput);
    if (passed) passedCount += 1;

    results.push({
      index: i + 1,
      passed,
      hidden: Boolean(tc.isHidden),
      input: tc.isHidden ? "(Hidden test case)" : tc.input,
      expectedOutput: tc.isHidden ? "(Hidden)" : tc.expectedOutput,
      actualOutput: tc.isHidden ? (passed ? "Passed" : "Wrong Answer") : exec.stdout,
      stderr: exec.stderr,
    });
  }

  const solvedNow = mode === "submit" && passedCount === effectiveCases.length;
  const finalSolved = previouslySolved || solvedNow;
  const finalPoints = finalSolved ? Math.max(previousPoints, difficultyPoints) : 0;
  const newlyEarnedPoints = solvedNow && !previouslySolved ? difficultyPoints : 0;

  if (mode === "submit") {
    await admin.from("question_solutions").upsert(
      {
        question_id: questionId,
        candidate_id: auth.profile.id,
        language,
        code,
        passed_tests: passedCount,
        total_tests: effectiveCases.length,
        solved: finalSolved,
        awarded_points: finalPoints,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "question_id,candidate_id" }
    );
  }

  return NextResponse.json({
    mode,
    passedTests: passedCount,
    totalTests: effectiveCases.length,
    solved: solvedNow,
    awardedPoints: finalPoints,
    newlyEarnedPoints,
    results,
  });
}
