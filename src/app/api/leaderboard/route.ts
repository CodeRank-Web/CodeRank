import { NextResponse } from "next/server";
import { isAdminRole, requireApprovedUser } from "@/lib/auth";
import { computeUnifiedLeaderboard } from "@/lib/points";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;

  const isAdmin = isAdminRole(auth.profile.role);
  const requestedProgramId = new URL(request.url).searchParams.get("programId")?.trim() || "";
  const targetProgramId = isAdmin ? requestedProgramId : auth.profile.program_id || "";

  if (!isAdmin && !targetProgramId) {
    return NextResponse.json({ leaderboard: [] });
  }

  const { ranked } = await computeUnifiedLeaderboard(targetProgramId);

  const leaderboard = ranked.map((r) => ({
    id: r.candidateId,
    full_name: r.fullName,
    email: r.email,
    role: "candidate",
    program_id: r.programId,
    rank_title: r.rankTitle,
    points: r.totalPoints,
    task_points: r.taskPoints,
    question_points: r.questionPoints,
    solved_questions: r.solvedQuestions,
    completed_tasks: r.completedCount,
    completed_assessments: r.completedCount + r.solvedQuestions,
  }));

  return NextResponse.json({ leaderboard });
}
