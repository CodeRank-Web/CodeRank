import { NextResponse } from "next/server";
import { isAdminRole, requireApprovedUser } from "@/lib/auth";
import { getQuestionDifficultyPoints } from "@/lib/questionPoints";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface NormalizedTestCase {
  input: string;
  expectedOutput: string;
  isHidden?: boolean;
}

function parseTestCases(raw: unknown): NormalizedTestCase[] {
  let list: unknown = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];

  const result: NormalizedTestCase[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const input = String(
      obj["stdin"] ??
        obj.stdin ??
        obj.input ??
        obj.input_data ??
        obj.input_text ??
        obj.test_input ??
        ""
    );
    const expectedOutput = String(
      obj["expected_stdout"] ??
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

    // Skip blank placeholder rows so sample_input / sample_output fallback works cleanly
    if (!input.trim() && !expectedOutput.trim()) continue;

    result.push({ input, expectedOutput, isHidden });
  }
  return result;
}

export async function GET() {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;

  const isAdmin = isAdminRole(auth.profile.role);
  const programId = auth.profile.program_id || null;
  const admin = createAdminClient();

  const { data: rawQuestions, error: qErr } = await admin
    .from("questions")
    .select("*, test_cases(*)")
    .order("created_at", { ascending: false })
    .limit(200);

  if (qErr) {
    return NextResponse.json(
      { error: `Could not load question bank: ${qErr.message}` },
      { status: 500 }
    );
  }

  const scopedRows = ((rawQuestions ?? []) as Array<Record<string, unknown>>).filter((q) => {
    if (isAdmin) return true;
    const qProg = q.program_id ? String(q.program_id) : null;
    if (!qProg) return true;
    return programId !== null && qProg === programId;
  });

  const solutionMap = new Map<
    string,
    {
      solved: boolean;
      language: string;
      code: string;
      passed_tests: number;
      total_tests: number;
      awarded_points: number;
    }
  >();

  const { data: solutions } = await admin
    .from("question_solutions")
    .select("question_id, solved, language, code, passed_tests, total_tests, awarded_points")
    .eq("candidate_id", auth.profile.id);

  if (Array.isArray(solutions)) {
    for (const s of solutions as Array<{
      question_id: string;
      solved: boolean;
      language: string;
      code: string;
      passed_tests: number;
      total_tests: number;
      awarded_points?: number;
    }>) {
      solutionMap.set(s.question_id, {
        ...s,
        awarded_points: Number(s.awarded_points ?? 0) || 0,
      });
    }
  }

  let totalQuestionPoints = 0;

  const questions = scopedRows.map((q) => {
    const id = String(q.id);
    const difficulty = String(q.difficulty ?? q.level ?? "Medium");
    const points = getQuestionDifficultyPoints(difficulty);
    const allCases = parseTestCases(q.test_cases ?? q.testCases ?? q.tests);
    const visibleCases = allCases.filter((c) => !c.isHidden);
    const sampleInput = String(q.sample_input ?? q.sampleInput ?? "");
    const sampleOutput = String(q.sample_output ?? q.sampleOutput ?? "");

    if (visibleCases.length === 0 && (sampleInput || sampleOutput)) {
      visibleCases.push({ input: sampleInput, expectedOutput: sampleOutput });
    }

    const saved = solutionMap.get(id);
    const solved = Boolean(saved?.solved);
    const awardedPoints = solved ? Math.max(saved?.awarded_points ?? 0, points) : 0;
    totalQuestionPoints += awardedPoints;

    return {
      id,
      title: String(q.title ?? q.name ?? "Untitled Question"),
      description: String(
        q.description ?? q.prompt ?? q.statement ?? q.body ?? "No description provided."
      ),
      difficulty,
      language: String(q.language ?? q.default_language ?? "javascript"),
      points,
      awardedPoints,
      starterCode: String(q.starter_code ?? q.starterCode ?? q.template_code ?? ""),
      constraints: String(q.constraints ?? ""),
      sampleCases: visibleCases,
      totalTestCases: allCases.length || visibleCases.length,
      solved,
      savedCode: saved?.code ?? "",
      savedLanguage: saved?.language ?? "",
      passedTests: saved?.passed_tests ?? 0,
    };
  });

  return NextResponse.json({ questions, totalQuestionPoints });
}
