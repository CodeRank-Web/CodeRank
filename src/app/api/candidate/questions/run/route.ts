import { NextResponse } from "next/server";
import vm from "node:vm";
import { isAdminRole, requireApprovedUser } from "@/lib/auth";
import { getQuestionDifficultyPoints } from "@/lib/questionPoints";
import { evaluateSubmissionWithAI } from "@/lib/aiEvaluator";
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

  const allCases = parseTestCases(qObj.test_cases ?? qObj.testCases ?? qObj.tests);
  const sampleInput = String(qObj.sample_input ?? qObj.sampleInput ?? "");
  const sampleOutput = String(qObj.sample_output ?? qObj.sampleOutput ?? "");
  if (allCases.length === 0 && (sampleInput || sampleOutput)) {
    allCases.push({ input: sampleInput, expectedOutput: sampleOutput, isHidden: false });
  }

  // MODE 1: Quick "Run Code" — only returns the program's output (no verdict/explanation)
  if (mode === "run") {
    const stdinToUse =
      typeof body.customInput === "string" && body.customInput.length > 0
        ? body.customInput
        : allCases[0]?.input ?? "";

    const exec = await executeCode(language, code, stdinToUse);
    return NextResponse.json({
      mode: "run",
      stdout: exec.stdout,
      stderr: exec.stderr,
    });
  }

  // MODE 2: LeetCode-style "Submit Solution" — Execute + AI Scan (Question & Answer)
  let passedCount = 0;
  const totalTests = allCases.length;
  const capturedOutputs: string[] = [];
  const capturedErrors: string[] = [];

  if (totalTests === 0) {
    const exec = await executeCode(language, code, "");
    if (exec.stdout) capturedOutputs.push(exec.stdout);
    if (exec.stderr) capturedErrors.push(exec.stderr);
  } else {
    for (let i = 0; i < allCases.length; i += 1) {
      const tc = allCases[i];
      const exec = await executeCode(language, code, tc.input);
      const passed = !exec.stderr && normalizeOut(exec.stdout) === normalizeOut(tc.expectedOutput);
      if (passed) passedCount += 1;

      if (!tc.isHidden) {
        if (allCases.filter((c) => !c.isHidden).length > 1) {
          capturedOutputs.push(`[Case ${i + 1}] ${exec.stdout || "(no output)"}`);
        } else {
          capturedOutputs.push(exec.stdout || "");
        }
      }
      if (exec.stderr) {
        capturedErrors.push(exec.stderr);
      }
    }
    // If all test cases were hidden, still show output from first run
    if (capturedOutputs.length === 0) {
      const firstExec = await executeCode(language, code, allCases[0].input);
      capturedOutputs.push(firstExec.stdout || "");
      if (firstExec.stderr && capturedErrors.length === 0) {
        capturedErrors.push(firstExec.stderr);
      }
    }
  }

  const combinedStdout = capturedOutputs.join("\n").trim();
  const combinedStderr = Array.from(new Set(capturedErrors)).join("\n").trim();

  // AI scans Question + Code + Output
  const aiResult = await evaluateSubmissionWithAI({
    questionId,
    questionTitle: String(qObj.title ?? qObj.name ?? "Untitled Question"),
    questionDescription: String(
      qObj.description ?? qObj.prompt ?? qObj.statement ?? qObj.body ?? ""
    ),
    constraints: String(qObj.constraints ?? ""),
    sampleCases: allCases
      .filter((c) => !c.isHidden)
      .map((c) => ({ input: c.input, expectedOutput: c.expectedOutput })),
    language,
    code,
    programStdout: combinedStdout,
    programStderr: combinedStderr,
    passedTests: passedCount,
    totalTests,
  });

  const difficultyPoints = getQuestionDifficultyPoints(qObj.difficulty ?? qObj.level);

  const { data: existing } = await admin
    .from("question_solutions")
    .select("solved, awarded_points")
    .eq("question_id", questionId)
    .eq("candidate_id", auth.profile.id)
    .maybeSingle();

  const previouslySolved = Boolean(existing?.solved);
  const previousPoints = Number(existing?.awarded_points ?? 0) || 0;

  const solvedNow = aiResult.isCorrect;
  const finalSolved = previouslySolved || solvedNow;
  const finalPoints = finalSolved ? Math.max(previousPoints, difficultyPoints) : 0;
  const newlyEarnedPoints = solvedNow && !previouslySolved ? difficultyPoints : 0;

  // Save latest state on question_solutions (preserves earned points on leaderboard)
  await admin.from("question_solutions").upsert(
    {
      question_id: questionId,
      candidate_id: auth.profile.id,
      language,
      code,
      passed_tests: passedCount,
      total_tests: totalTests,
      solved: finalSolved,
      awarded_points: finalPoints,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "question_id,candidate_id" }
  );

  // Record permanent log entry for Admin Submissions window
  await admin
    .from("question_submission_logs")
    .insert({
      question_id: questionId,
      candidate_id: auth.profile.id,
      program_id: auth.profile.program_id || qProg || null,
      language,
      code,
      code_hash: aiResult.codeHash,
      stdout: combinedStdout,
      stderr: combinedStderr,
      passed_tests: passedCount,
      total_tests: totalTests,
      is_correct: solvedNow,
      verdict: aiResult.verdict,
      ai_provider: aiResult.provider,
      ai_quality_score: aiResult.qualityScore,
      ai_analysis: aiResult.adminAnalysis,
      ai_cached: aiResult.cached,
      awarded_points: solvedNow ? difficultyPoints : 0,
    })
    .then(() => {})
    .catch(() => {});

  // STRICT CANDIDATE RESPONSE: Only Correct/Incorrect + their code's output.
  // NO AI explanation, NO hints, NO adminAnalysis leaked to candidate.
  return NextResponse.json({
    mode: "submit",
    correct: solvedNow,
    verdict: aiResult.verdict,
    stdout: combinedStdout,
    stderr: combinedStderr,
    awardedPoints: finalPoints,
    newlyEarnedPoints,
  });
}
