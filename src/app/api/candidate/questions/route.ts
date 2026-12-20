import { NextResponse } from "next/server";
import { isAdminRole, requireApprovedUser } from "@/lib/auth";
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
    const input = String(obj.input ?? obj.stdin ?? "");
    const expectedOutput = String(
      obj.expected_output ?? obj.expectedOutput ?? obj.output ?? obj.expected ?? ""
    );
    const isHidden = Boolean(obj.is_hidden ?? obj.isHidden ?? obj.hidden ?? false);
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
    .select("*")
    .order("created_at", { ascending: false })
    .limit(200);

  if (qErr) {
    return NextResponse.json(
      { error: `Could not load question bank: ${qErr.message}` },
      { status: 500 }
    );
  }

  // Filter to candidate's assigned program (or global questions with null program_id)
  const scopedRows = ((rawQuestions ?? []) as Array<Record<string, unknown>>).filter((q) => {
    if (isAdmin) return true;
    const qProg = q.program_id ? String(q.program_id) : null;
    if (!qProg) return true;
    return programId !== null && qProg === programId;
  });

  // Load candidate's saved solutions (best-effort if table exists)
  const solutionMap = new Map<
    string,
    { solved: boolean; language: string; code: string; passed_tests: number; total_tests: number }
  >();

  const { data: solutions } = await admin
    .from("question_solutions")
    .select("question_id, solved, language, code, passed_tests, total_tests")
    .eq("candidate_id", auth.profile.id);

  if (Array.isArray(solutions)) {
    for (const s of solutions as Array<{
      question_id: string;
      solved: boolean;
      language: string;
      code: string;
      passed_tests: number;
      total_tests: number;
    }>) {
      solutionMap.set(s.question_id, s);
    }
  }

  const questions = scopedRows.map((q) => {
    const id = String(q.id);
    const allCases = parseTestCases(q.test_cases ?? q.testCases ?? q.tests);
    const visibleCases = allCases.filter((c) => !c.isHidden);
    const sampleInput = String(q.sample_input ?? q.sampleInput ?? "");
    const sampleOutput = String(q.sample_output ?? q.sampleOutput ?? "");

    if (visibleCases.length === 0 && (sampleInput || sampleOutput)) {
      visibleCases.push({ input: sampleInput, expectedOutput: sampleOutput });
    }

    const saved = solutionMap.get(id);

    return {
      id,
      title: String(q.title ?? q.name ?? "Untitled Question"),
      description: String(
        q.description ?? q.prompt ?? q.statement ?? q.body ?? "No description provided."
      ),
      difficulty: String(q.difficulty ?? q.level ?? "Medium"),
      language: String(q.language ?? q.default_language ?? "javascript"),
      points: Number(q.points ?? q.max_score ?? q.score ?? 10) || 10,
      starterCode: String(q.starter_code ?? q.starterCode ?? q.template_code ?? ""),
      constraints: String(q.constraints ?? ""),
      sampleCases: visibleCases,
      totalTestCases: allCases.length || visibleCases.length,
      solved: Boolean(saved?.solved),
      savedCode: saved?.code ?? "",
      savedLanguage: saved?.language ?? "",
      passedTests: saved?.passed_tests ?? 0,
    };
  });

  return NextResponse.json({ questions });
}
