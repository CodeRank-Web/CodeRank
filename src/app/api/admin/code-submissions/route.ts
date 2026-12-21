import { NextResponse } from "next/server";
import { isAdminRole, requireApprovedUser } from "@/lib/auth";
import { evaluateSubmissionWithAI } from "@/lib/aiEvaluator";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface LogRow {
  id: string;
  question_id: string;
  candidate_id: string;
  program_id: string | null;
  language: string;
  code: string;
  stdout: string;
  stderr: string;
  passed_tests: number;
  total_tests: number;
  is_correct: boolean;
  verdict: string;
  ai_provider: string;
  ai_quality_score: number | null;
  ai_analysis: string;
  ai_cached: boolean;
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
  description?: string | null;
  constraints?: string | null;
}

interface ProgramRow {
  id: string;
  name: string;
}

export async function GET(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;
  if (!isAdminRole(auth.profile.role)) {
    return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const programIdFilter = searchParams.get("programId")?.trim() || "";

  const admin = createAdminClient();

  let logsQuery = admin
    .from("question_submission_logs")
    .select(
      "id, question_id, candidate_id, program_id, language, code, stdout, stderr, passed_tests, total_tests, is_correct, verdict, ai_provider, ai_quality_score, ai_analysis, ai_cached, awarded_points, created_at"
    )
    .order("created_at", { ascending: false })
    .limit(300);

  if (programIdFilter) {
    logsQuery = logsQuery.eq("program_id", programIdFilter);
  }

  const [
    { data: logs, error: logsErr },
    { data: profiles },
    { data: questions },
    { data: programs },
  ] = await Promise.all([
    logsQuery,
    admin.from("profiles").select("id, full_name, email, program_id"),
    admin.from("questions").select("id, title, difficulty"),
    admin.from("programs").select("id, name").order("name", { ascending: true }),
  ]);

  if (logsErr) {
    return NextResponse.json(
      {
        error: `Could not load AI code submissions: ${logsErr.message}. Run supabase_module3_ai_judge.sql in Supabase SQL Editor first.`,
      },
      { status: 500 }
    );
  }

  const profileMap = new Map(
    ((profiles ?? []) as ProfileRow[]).map((p) => [p.id, p])
  );
  const questionMap = new Map(
    ((questions ?? []) as QuestionRow[]).map((q) => [q.id, q])
  );
  const programMap = new Map(
    ((programs ?? []) as ProgramRow[]).map((p) => [p.id, p.name])
  );

  const items = ((logs ?? []) as LogRow[]).map((row) => {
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
      code: row.code,
      stdout: row.stdout,
      stderr: row.stderr,
      passedTests: row.passed_tests,
      totalTests: row.total_tests,
      isCorrect: row.is_correct,
      verdict: row.verdict,
      aiProvider: row.ai_provider,
      aiQualityScore: row.ai_quality_score,
      aiAnalysis: row.ai_analysis,
      aiCached: row.ai_cached,
      awardedPoints: row.awarded_points,
      createdAt: row.created_at,
    };
  });

  return NextResponse.json({
    programs: (programs ?? []) as ProgramRow[],
    submissions: items,
  });
}

export async function POST(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;
  if (!isAdminRole(auth.profile.role)) {
    return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  }

  let body: { submissionId?: string } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const submissionId = body.submissionId?.trim();
  if (!submissionId) {
    return NextResponse.json({ error: "submissionId is required." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: sub } = await admin
    .from("question_submission_logs")
    .select("*")
    .eq("id", submissionId)
    .maybeSingle();

  if (!sub) {
    return NextResponse.json({ error: "Submission not found." }, { status: 404 });
  }

  const { data: q } = await admin
    .from("questions")
    .select("*")
    .eq("id", sub.question_id)
    .maybeSingle();

  const qObj = (q ?? {}) as Record<string, unknown>;

  const aiResult = await evaluateSubmissionWithAI({
    questionId: sub.question_id,
    questionTitle: String(qObj.title ?? qObj.name ?? "Question"),
    questionDescription: String(
      qObj.description ?? qObj.prompt ?? qObj.statement ?? qObj.body ?? ""
    ),
    constraints: String(qObj.constraints ?? ""),
    sampleCases: [],
    language: sub.language,
    code: sub.code,
    programStdout: sub.stdout || "",
    programStderr: sub.stderr || "",
    passedTests: sub.passed_tests || 0,
    totalTests: sub.total_tests || 0,
    bypassCache: true,
  });

  await admin
    .from("question_submission_logs")
    .update({
      is_correct: aiResult.isCorrect,
      verdict: aiResult.verdict,
      ai_provider: aiResult.provider,
      ai_quality_score: aiResult.qualityScore,
      ai_analysis: aiResult.adminAnalysis,
      ai_cached: false,
    })
    .eq("id", submissionId);

  return NextResponse.json({ updated: true, aiResult });
}
