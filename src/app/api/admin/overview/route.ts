import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeUnifiedLeaderboard } from "@/lib/points";

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const programId = new URL(request.url).searchParams.get("programId");
  const admin = createAdminClient();

  let tasksQuery = admin.from("program_tasks").select("*").order("created_at", { ascending: false });
  let questionsQuery = admin.from("questions").select("id, program_id");
  let assignmentsQuery = admin
    .from("task_assignments")
    .select("id, task_id, status, program_id")
    .neq("status", "cancelled");
  let codeLogsQuery = admin.from("question_submission_logs").select("id, program_id");

  if (programId) {
    tasksQuery = tasksQuery.eq("program_id", programId);
    questionsQuery = questionsQuery.eq("program_id", programId);
    assignmentsQuery = assignmentsQuery.eq("program_id", programId);
    codeLogsQuery = codeLogsQuery.eq("program_id", programId);
  }

  const [
    { data: programs },
    { data: profiles },
    { data: tasks },
    { data: questions },
    { data: assignments },
    { data: codeLogs },
    { ranked, pointsByUserId },
  ] = await Promise.all([
    admin.from("programs").select("*").order("created_at", { ascending: true }),
    admin.from("profiles").select("*").order("created_at", { ascending: false }),
    tasksQuery,
    questionsQuery,
    assignmentsQuery,
    codeLogsQuery,
    computeUnifiedLeaderboard(programId),
  ]);

  const progMap = new Map(
    (programs ?? []).map((p) => [p.id, { id: p.id, name: p.name, slug: p.slug }])
  );

  const allProfiles = (profiles ?? []).map((p) => {
    const live = pointsByUserId.get(p.id);
    return {
      ...p,
      points: live ? live.totalPoints : p.points ?? 0,
      rank_title: live ? live.rankTitle : p.rank_title,
      programs: p.program_id ? progMap.get(p.program_id) ?? null : null,
    };
  });

  const scopedApprovedCandidates = allProfiles.filter(
    (p) =>
      p.status === "approved" &&
      p.role === "candidate" &&
      (!programId || p.program_id === programId)
  );

  const pendingCount = allProfiles.filter((p) => p.status === "pending").length;

  const taskAssignedMap = new Map<string, number>();
  const taskCompletedMap = new Map<string, number>();
  for (const a of (assignments ?? []) as Array<{ task_id: string; status: string }>) {
    taskAssignedMap.set(a.task_id, (taskAssignedMap.get(a.task_id) ?? 0) + 1);
    if (a.status === "completed") {
      taskCompletedMap.set(a.task_id, (taskCompletedMap.get(a.task_id) ?? 0) + 1);
    }
  }

  const recentTasks = ((tasks ?? []) as Array<{
    id: string;
    title: string;
    points?: number;
    max_points?: number;
    due_at?: string | null;
    deadline?: string | null;
    program_id?: string | null;
  }>)
    .slice(0, 6)
    .map((t) => ({
      id: t.id,
      title: t.title,
      points: Number(t.points ?? t.max_points ?? 0),
      due_at: t.due_at ?? t.deadline ?? null,
      assigned_count: taskAssignedMap.get(t.id) ?? 0,
      completed_count: taskCompletedMap.get(t.id) ?? 0,
    }));

  const completedTasksTotal = ((assignments ?? []) as Array<{ status: string }>).filter(
    (a) => a.status === "completed"
  ).length;

  const totalSubmissions = (codeLogs?.length ?? 0) + completedTasksTotal;

  const recentCandidates = programId
    ? allProfiles
        .filter((p) => p.status === "pending" || p.program_id === programId || p.role !== "candidate")
        .slice(0, 5)
    : allProfiles.slice(0, 5);

  const topLeaders = ranked.slice(0, 5).map((r) => ({
    id: r.candidateId,
    full_name: r.fullName,
    email: r.email,
    rank_title: r.rankTitle,
    points: r.totalPoints,
    task_points: r.taskPoints,
    question_points: r.questionPoints,
    solved_questions: r.solvedQuestions,
    completed_tasks: r.completedCount,
  }));

  return NextResponse.json({
    programs: programs ?? [],
    stats: {
      totalCandidates: programId
        ? scopedApprovedCandidates.length
        : allProfiles.filter((p) => p.status === "approved").length,
      pendingApprovals: pendingCount,
      totalQuestions: questions?.length ?? 0,
      activeTasks: tasks?.length ?? 0,
      totalSubmissions,
    },
    recentCandidates,
    recentTasks,
    topLeaders,
  });
}
