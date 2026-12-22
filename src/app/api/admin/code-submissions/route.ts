import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface LogRow {
  id: string;
  question_id: string;
  candidate_id: string;
  program_id: string | null;
  language: string;
  code?: string | null;
  stdout?: string | null;
  stderr?: string | null;
  passed_tests: number;
  total_tests: number;
  is_correct: boolean;
  verdict: string;
  ai_analysis?: string | null;
  awarded_points: number;
  created_at: string;
}

interface ProfileRow {
  id: string;
  full_name: string | null;
  email: string | null;
  program_id: string | null;
}

interface QuestionRow {
  id: string;
  title?: string | null;
  name?: string | null;
  difficulty?: string | null;
}

interface ProgramRow {
  id: string;
  name: string;
}

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const detailId = searchParams.get("id")?.trim() || "";
  const admin = createAdminClient();

  // On-demand single submission body fetch when admin clicks "View Code"
  if (detailId) {
    const { data: detail, error: detailErr } = await admin
      .from("question_submission_logs")
      .select("id, code, stdout, stderr, ai_analysis")
      .eq("id", detailId)
      .maybeSingle();

    if (detailErr) {
      return NextResponse.json({ error: detailErr.message }, { status: 500 });
    }
    if (!detail) {
      return NextResponse.json({ error: "Submission not found." }, { status: 404 });
    }
    return NextResponse.json({
      detail: {
        id: detail.id,
        code: detail.code || "",
        stdout: detail.stdout || "",
        stderr: detail.stderr || "",
        summary: detail.ai_analysis || "",
      },
    });
  }

  const programIdFilter = searchParams.get("programId")?.trim() || "";
  const page = Math.max(1, Number.parseInt(searchParams.get("page") || "1", 10) || 1);
  const limit = Math.min(200, Math.max(10, Number.parseInt(searchParams.get("limit") || "50", 10) || 50));
  const from = (page - 1) * limit;
  const to = from + limit; // Fetch 1 extra row to compute hasMore without slow COUNT(*)

  let logsQuery = admin
    .from("question_submission_logs")
    .select(
      "id, question_id, candidate_id, program_id, language, passed_tests, total_tests, is_correct, verdict, awarded_points, created_at"
    )
    .order("created_at", { ascending: false })
    .range(from, to);

  if (programIdFilter) {
    logsQuery = logsQuery.eq("program_id", programIdFilter);
  }

  const [{ data: rawLogs, error: logsErr }, { data: programs }] = await Promise.all([
    logsQuery,
    admin.from("programs").select("id, name").order("name", { ascending: true }),
  ]);

  if (logsErr) {
    return NextResponse.json(
      { error: `Could not load code submissions: ${logsErr.message}` },
      { status: 500 }
    );
  }

  const allFetched = (rawLogs ?? []) as LogRow[];
  const hasMore = allFetched.length > limit;
  const logs = hasMore ? allFetched.slice(0, limit) : allFetched;

  const candidateIds = Array.from(new Set(logs.map((r) => r.candidate_id).filter(Boolean)));
  const questionIds = Array.from(new Set(logs.map((r) => r.question_id).filter(Boolean)));

  const [{ data: profiles }, { data: questions }] = await Promise.all([
    candidateIds.length > 0
      ? admin.from("profiles").select("id, full_name, email, program_id").in("id", candidateIds)
      : Promise.resolve({ data: [] as ProfileRow[] }),
    questionIds.length > 0
      ? admin.from("questions").select("id, title, difficulty").in("id", questionIds)
      : Promise.resolve({ data: [] as QuestionRow[] }),
  ]);

  const profileMap = new Map(((profiles ?? []) as ProfileRow[]).map((p) => [p.id, p]));
  const questionMap = new Map(((questions ?? []) as QuestionRow[]).map((q) => [q.id, q]));
  const programMap = new Map(((programs ?? []) as ProgramRow[]).map((p) => [p.id, p.name]));

  const items = logs.map((row) => {
    const cand = profileMap.get(row.candidate_id);
    const q = questionMap.get(row.question_id);
    const effProgramId = row.program_id || cand?.program_id || "";
    return {
      id: row.id,
      questionId: row.question_id,
      questionTitle: q?.title || q?.name || "Question",
      questionDifficulty: q?.difficulty || "Medium",
      candidateId: row.candidate_id,
      candidateName: cand?.full_name || cand?.email || row.candidate_id,
      candidateEmail: cand?.email || "",
      programId: effProgramId,
      programName: effProgramId ? programMap.get(effProgramId) || "—" : "Global",
      language: row.language,
      code: row.code || "",
      stdout: row.stdout || "",
      stderr: row.stderr || "",
      passedTests: row.passed_tests,
      totalTests: row.total_tests,
      isCorrect: row.is_correct,
      verdict: row.verdict,
      summary: row.ai_analysis || "",
      detailsLoaded: false,
      awardedPoints: row.awarded_points,
      createdAt: row.created_at,
    };
  });

  return NextResponse.json({
    pagination: {
      page,
      limit,
      total: from + logs.length,
      hasMore,
    },
    programs: (programs ?? []) as ProgramRow[],
    submissions: items,
  });
}
