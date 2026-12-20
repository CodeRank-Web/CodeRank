import { NextResponse } from "next/server";
import { isAdminRole, requireApprovedUser } from "@/lib/auth";
import { getQuestionDifficultyPoints } from "@/lib/questionPoints";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface CandidateProfile {
  id: string;
  full_name: string | null;
  email: string | null;
  role: string | null;
  program_id: string | null;
}

interface AssignmentPointsRow {
  candidate_id: string;
  status: string;
  awarded_points: number;
  penalty_points: number;
}

interface QuestionSolutionRow {
  candidate_id: string;
  question_id: string;
  solved: boolean;
  awarded_points?: number | null;
}

interface QuestionMetaRow {
  id: string;
  difficulty?: string | null;
}

export async function GET(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;

  const isAdmin = isAdminRole(auth.profile.role);
  const { searchParams } = new URL(request.url);
  const requestedProgramId = searchParams.get("programId")?.trim() || "";

  const targetProgramId = isAdmin
    ? requestedProgramId
    : auth.profile.program_id || "";

  const admin = createAdminClient();

  let profilesQuery = admin
    .from("profiles")
    .select("id, full_name, email, role, program_id")
    .eq("role", "candidate");

  let assignmentsQuery = admin
    .from("task_assignments")
    .select("candidate_id, status, awarded_points, penalty_points")
    .neq("status", "cancelled");

  if (targetProgramId) {
    profilesQuery = profilesQuery.eq("program_id", targetProgramId);
    assignmentsQuery = assignmentsQuery.eq("program_id", targetProgramId);
  }

  const [
    { data: profiles, error: pErr },
    { data: assignments, error: aErr },
    { data: programs },
    { data: solutions },
    { data: questions },
  ] = await Promise.all([
    profilesQuery,
    assignmentsQuery,
    admin.from("programs").select("id, name"),
    admin
      .from("question_solutions")
      .select("candidate_id, question_id, solved, awarded_points")
      .eq("solved", true),
    admin.from("questions").select("id, difficulty"),
  ]);

  if (pErr) {
    return NextResponse.json({ error: pErr.message }, { status: 500 });
  }
  if (aErr) {
    return NextResponse.json(
      { error: `Could not load points leaderboard: ${aErr.message}` },
      { status: 500 }
    );
  }

  const programMap = new Map(
    ((programs ?? []) as Array<{ id: string; name: string }>).map((p) => [p.id, p.name])
  );
  const questionDifficultyMap = new Map(
    ((questions ?? []) as QuestionMetaRow[]).map((q) => [q.id, q.difficulty ?? "medium"])
  );

  const stats = new Map<
    string,
    {
      taskPoints: number;
      questionPoints: number;
      solvedQuestions: number;
      completedCount: number;
      assignedCount: number;
      totalPenalty: number;
    }
  >();

  for (const p of (profiles ?? []) as CandidateProfile[]) {
    stats.set(p.id, {
      taskPoints: 0,
      questionPoints: 0,
      solvedQuestions: 0,
      completedCount: 0,
      assignedCount: 0,
      totalPenalty: 0,
    });
  }

  for (const row of (assignments ?? []) as AssignmentPointsRow[]) {
    const entry = stats.get(row.candidate_id);
    if (!entry) continue;
    entry.assignedCount += 1;
    if (row.status === "completed") {
      entry.completedCount += 1;
      entry.taskPoints += row.awarded_points || 0;
      entry.totalPenalty += row.penalty_points || 0;
    }
  }

  for (const sol of (solutions ?? []) as QuestionSolutionRow[]) {
    const entry = stats.get(sol.candidate_id);
    if (!entry || !sol.solved) continue;
    const fallbackPts = getQuestionDifficultyPoints(questionDifficultyMap.get(sol.question_id));
    const pts = Number(sol.awarded_points ?? 0) > 0 ? Number(sol.awarded_points) : fallbackPts;
    entry.solvedQuestions += 1;
    entry.questionPoints += pts;
  }

  const ranked = ((profiles ?? []) as CandidateProfile[])
    .map((p) => {
      const s = stats.get(p.id) ?? {
        taskPoints: 0,
        questionPoints: 0,
        solvedQuestions: 0,
        completedCount: 0,
        assignedCount: 0,
        totalPenalty: 0,
      };
      const totalPoints = s.taskPoints + s.questionPoints;
      return {
        candidateId: p.id,
        fullName: p.full_name || p.email || "Candidate",
        email: p.email || "",
        programName: p.program_id ? programMap.get(p.program_id) || "—" : "Unassigned",
        taskPoints: s.taskPoints,
        questionPoints: s.questionPoints,
        solvedQuestions: s.solvedQuestions,
        totalPoints,
        completedCount: s.completedCount,
        assignedCount: s.assignedCount,
        totalPenalty: s.totalPenalty,
      };
    })
    .sort((a, b) => {
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      if (b.completedCount + b.solvedQuestions !== a.completedCount + a.solvedQuestions) {
        return b.completedCount + b.solvedQuestions - (a.completedCount + a.solvedQuestions);
      }
      if (a.totalPenalty !== b.totalPenalty) return a.totalPenalty - b.totalPenalty;
      return a.fullName.localeCompare(b.fullName);
    })
    .map((item, idx) => ({
      rank: idx + 1,
      ...item,
    }));

  return NextResponse.json({
    programId: targetProgramId || null,
    leaderboard: ranked,
  });
}
