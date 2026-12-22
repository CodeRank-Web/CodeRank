import { syncCandidateProfilePoints } from "@/lib/points";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { isAdminRole, requireApprovedUser } from "@/lib/auth";
import { getQuestionDifficultyPoints } from "@/lib/questionPoints";
import { executeCode } from "@/lib/codeRunner";
import { normalizeLanguageId } from "@/lib/languages";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface TestCase {
  input: string;
  expectedOutput: string;
  isHidden?: boolean;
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
  return text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trim();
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
    return NextResponse.json(
      { error: "Code exceeds the 64 KB size limit." },
      { status: 400 }
    );
  }
  if (typeof body.customInput === "string" && body.customInput.length > 16384) {
    return NextResponse.json(
      { error: "Custom input exceeds the 16 KB size limit." },
      { status: 400 }
    );
  }

  // Per-user cooldown rate limit (4s for run, 8s for submit)
  const cooldownMs = mode === "submit" ? 8000 : 4000;
  const rl = checkRateLimit(`code-exec:${auth.profile.id}:${mode}`, 1, cooldownMs);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Please wait ${rl.retryAfterSec}s before running again.` },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const admin = createAdminClient();

  // Parallelize cooldown check, question fetch, and existing solution lookup (saves 2 DB round-trips)
  const [recentSubRes, questionRes, existingSolRes] = await Promise.all([
    mode === "submit"
      ? admin
          .from("question_submission_logs")
          .select("created_at")
          .eq("candidate_id", auth.profile.id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    admin
      .from("questions")
      .select("*, test_cases(*)")
      .eq("id", questionId)
      .maybeSingle(),
    mode === "submit"
      ? admin
          .from("question_solutions")
          .select("solved, awarded_points")
          .eq("question_id", questionId)
          .eq("candidate_id", auth.profile.id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  if (mode === "submit" && recentSubRes.data?.created_at) {
    const elapsedMs = Date.now() - new Date(recentSubRes.data.created_at).getTime();
    if (elapsedMs >= 0 && elapsedMs < 6000) {
      const waitSec = Math.max(1, Math.ceil((6000 - elapsedMs) / 1000));
      return NextResponse.json(
        { error: `Submission cooldown active. Try again in ${waitSec}s.` },
        { status: 429, headers: { "Retry-After": String(waitSec) } }
      );
    }
  }

  const { data: question, error: qErr } = questionRes;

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

  // MODE 1: Quick "Run Code" — executes with custom input or first visible sample case
  if (mode === "run") {
    const firstVisible = allCases.find((c) => !c.isHidden) ?? allCases[0];
    const stdinToUse =
      typeof body.customInput === "string" && body.customInput.length > 0
        ? body.customInput
        : firstVisible?.input ?? "";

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

  // MODE 2: Pure Input/Output Test-Case Judge (Visible + Hidden, NO AI)
  if (allCases.length === 0) {
    return NextResponse.json(
      { error: "This question has no test cases configured yet." },
      { status: 400 }
    );
  }

  let passedCount = 0;
  let visiblePassed = 0;
  let hiddenPassed = 0;
  const visibleCasesCount = allCases.filter((c) => !c.isHidden).length;
  const hiddenCasesCount = allCases.length - visibleCasesCount;
  const totalTests = allCases.length;

  const capturedOutputs: string[] = [];
  const capturedErrors: string[] = [];

  // Run up to 10 test cases in parallel per batch
  const CONCURRENCY = 10;
  const execResults: Array<Awaited<ReturnType<typeof executeCode>>> = new Array(allCases.length);

  for (let start = 0; start < allCases.length; start += CONCURRENCY) {
    const batch = allCases.slice(start, start + CONCURRENCY);
    const batchResults = await Promise.all(
      batch.map((tc) => executeCode(language, code, tc.input))
    );
    for (let j = 0; j < batchResults.length; j += 1) {
      execResults[start + j] = batchResults[j];
    }

    // Fail fast if every case in the batch failed with the same compile/syntax error
    const firstErr = batchResults[0]?.stderr?.trim();
    if (
      firstErr &&
      !batchResults[0].infraError &&
      batchResults.every((r) => !r.infraError && !r.stdout && r.stderr.trim() === firstErr)
    ) {
      for (let rest = start + batchResults.length; rest < allCases.length; rest += 1) {
        execResults[rest] = batchResults[0];
      }
      break;
    }
  }

  let visibleIndex = 0;
  for (let i = 0; i < allCases.length; i += 1) {
    const tc = allCases[i];
    const exec = execResults[i];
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
    if (passed) {
      passedCount += 1;
      if (tc.isHidden) hiddenPassed += 1;
      else visiblePassed += 1;
    }

    // Only expose stdout for visible cases (never leak hidden inputs/outputs)
    if (!tc.isHidden) {
      visibleIndex += 1;
      if (visibleCasesCount > 1) {
        capturedOutputs.push(`[Case ${visibleIndex}] ${exec.stdout || "(no output)"}`);
      } else {
        capturedOutputs.push(exec.stdout || "");
      }
    }

    if (exec.stderr) {
      capturedErrors.push(exec.stderr);
    }
  }

  const combinedStdout = capturedOutputs.join("\n").trim();
  const combinedStderr = Array.from(new Set(capturedErrors)).join("\n").trim();

  const solvedNow = passedCount === totalTests && !combinedStderr;
  const verdict: "Correct" | "Incorrect" = solvedNow ? "Correct" : "Incorrect";

  const difficultyPoints = getQuestionDifficultyPoints(qObj.difficulty ?? qObj.level);

  const existing = existingSolRes.data as { solved?: boolean; awarded_points?: number } | null;
  const previouslySolved = Boolean(existing?.solved);
  const previousPoints = Number(existing?.awarded_points ?? 0) || 0;

  const finalSolved = previouslySolved || solvedNow;
  const finalPoints = finalSolved ? Math.max(previousPoints, difficultyPoints) : 0;
  const newlyEarnedPoints = solvedNow && !previouslySolved ? difficultyPoints : 0;
  const isPracticeReSolve = previouslySolved;

  const codeHash = crypto
    .createHash("sha256")
    .update(`${questionId}::${language}::${code.trim()}`)
    .digest("hex");

  const practiceNote = isPracticeReSolve ? " [Practice re-solve · 0 pts]" : "";
  const summaryText = `Test runner: passed ${passedCount}/${totalTests} cases (Visible: ${visiblePassed}/${visibleCasesCount}, Hidden: ${hiddenPassed}/${hiddenCasesCount}).${practiceNote}`;

  // Protect previously accepted solution if a practice attempt fails; run DB writes in parallel
  const shouldUpsertSolution = !previouslySolved || solvedNow;
  const dbWrites: Array<PromiseLike<unknown>> = [
    admin
      .from("question_submission_logs")
      .insert({
        question_id: questionId,
        candidate_id: auth.profile.id,
        program_id: auth.profile.program_id || qProg || null,
        language,
        code,
        code_hash: codeHash,
        stdout: combinedStdout,
        stderr: combinedStderr,
        passed_tests: passedCount,
        total_tests: totalTests,
        is_correct: solvedNow,
        verdict,
        ai_provider: "test-runner",
        ai_quality_score: null,
        ai_analysis: summaryText,
        ai_cached: false,
        awarded_points: newlyEarnedPoints,
      })
      .then(() => {}, () => {}),
  ];

  if (shouldUpsertSolution) {
    dbWrites.push(
      admin.from("question_solutions").upsert(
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
      )
    );
  }

  await Promise.all(dbWrites);

  // Only recompute & invalidate profile/leaderboard points when new points were actually earned
  if (newlyEarnedPoints > 0) {
    await syncCandidateProfilePoints(auth.profile.id).catch(() => {});
  }

  return NextResponse.json({
    mode: "submit",
    correct: solvedNow,
    verdict,
    passedTests: passedCount,
    totalTests,
    stdout: combinedStdout,
    stderr: combinedStderr,
    awardedPoints: finalPoints,
    newlyEarnedPoints,
    practiceMode: isPracticeReSolve,
  });
}
