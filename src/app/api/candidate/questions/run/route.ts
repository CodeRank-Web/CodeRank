import { NextResponse } from "next/server";
import { isAdminRole, requireApprovedUser } from "@/lib/auth";
import { getQuestionDifficultyPoints } from "@/lib/questionPoints";
import { evaluateSubmissionWithAI } from "@/lib/aiEvaluator";
import { executeCode } from "@/lib/codeRunner";
import { normalizeLanguageId } from "@/lib/languages";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface TestCase {
  input: string;
  expectedOutput: string;
  isHidden?: boolean;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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
    const input = String(
      obj.stdin ??
        obj.input ??
        obj.input_data ??
        obj.input_text ??
        obj.test_input ??
        ""
    );
    const expectedOutput = String(
      obj.expected_output ??
        obj.expected_stdout ??
        obj.expectedOutput ??
        obj.expected ??
        obj.stdout ??
        obj.output_data ??
        obj.expected_text ??
        obj.test_output ??
        obj.output ??
        ""
    );
    const isHidden =
      typeof obj.is_hidden === "boolean"
        ? obj.is_hidden
        : typeof obj.isHidden === "boolean"
        ? obj.isHidden
        : typeof obj.hidden === "boolean"
        ? obj.hidden
        : typeof obj.is_sample === "boolean"
        ? !obj.is_sample
        : false;

    if (!input.trim() && !expectedOutput.trim()) continue;
    result.push({ input, expectedOutput, isHidden });
  }
  return result;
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
  const language = normalizeLanguageId(body.language || "javascript");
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
    .select("*, test_cases(*)")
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

  // MODE 1: Quick "Run Code" — only returns the program's output
  if (mode === "run") {
    const stdinToUse =
      typeof body.customInput === "string" && body.customInput.length > 0
        ? body.customInput
        : allCases[0]?.input ?? "";

    const exec = await executeCode(language, code, stdinToUse);
    if (exec.infraError) {
      return NextResponse.json(
        { error: "Execution sandbox was temporarily busy. Please click Run Code again." },
        { status: 503 }
      );
    }
    return NextResponse.json({
      mode: "run",
      stdout: exec.stdout,
      stderr: exec.stderr,
    });
  }

  // MODE 2: LeetCode-style "Submit" — Execute + AI Scan (Question & Answer)
  let passedCount = 0;
  const totalTests = allCases.length;
  const capturedOutputs: string[] = [];
  const capturedErrors: string[] = [];

  if (totalTests === 0) {
    const exec = await executeCode(language, code, "");
    if (exec.infraError) {
      return NextResponse.json(
        {
          error:
            "Execution sandbox was temporarily busy. Your submission was not marked wrong — please click Submit again.",
        },
        { status: 503 }
      );
    }
    if (exec.stdout) capturedOutputs.push(exec.stdout);
    if (exec.stderr) capturedErrors.push(exec.stderr);
  } else {
    const visibleCount = allCases.filter((c) => !c.isHidden).length;
    for (let i = 0; i < allCases.length; i += 1) {
      if (i > 0 && language !== "javascript") {
        await sleep(200);
      }
      const tc = allCases[i];
      const exec = await executeCode(language, code, tc.input);
      if (exec.infraError) {
        return NextResponse.json(
          {
            error:
              "Execution sandbox was temporarily busy. Your submission was not marked wrong — please click Submit again.",
          },
          { status: 503 }
        );
      }

      const passed = !exec.stderr && normalizeOut(exec.stdout) === normalizeOut(tc.expectedOutput);
      if (passed) passedCount += 1;

      if (!tc.isHidden) {
        if (visibleCount > 1) {
          capturedOutputs.push(`[Case ${i + 1}] ${exec.stdout || "(no output)"}`);
        } else {
          capturedOutputs.push(exec.stdout || "");
        }
      }
      if (exec.stderr) {
        capturedErrors.push(exec.stderr);
      }
    }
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
    .then(() => {}, () => {});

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
