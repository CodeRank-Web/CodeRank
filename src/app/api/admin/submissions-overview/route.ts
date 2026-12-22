import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeUnifiedLeaderboard } from "@/lib/points";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ProgramRow {
  id: string;
  name: string;
}

interface TaskRow {
  id: string;
  program_id: string;
  title: string;
  points: number;
  due_at: string;
  requires_zip?: boolean | null;
  expected_zip_name?: string | null;
}

interface AssignmentRow {
  id: string;
  task_id: string;
  program_id: string;
  candidate_id: string;
  status: string;
  allocated_at: string;
  completed_at: string | null;
  delay_minutes: number;
  penalty_points: number;
  awarded_points: number;
  submission_file_name?: string | null;
  submission_file_path?: string | null;
  submission_file_size?: number | null;
  submission_uploaded_at?: string | null;
}

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const programIdFilter = searchParams.get("programId")?.trim() || "";

  const admin = createAdminClient();

  let tasksQuery = admin
    .from("program_tasks")
    .select("id, program_id, title, points, due_at, requires_zip, expected_zip_name");

  let assignmentsQuery = admin
    .from("task_assignments")
    .select(
      "id, task_id, program_id, candidate_id, status, allocated_at, completed_at, delay_minutes, penalty_points, awarded_points, submission_file_name, submission_file_path, submission_file_size, submission_uploaded_at"
    )
    .neq("status", "cancelled")
    .order("allocated_at", { ascending: false })
    .limit(600);

  if (programIdFilter) {
    tasksQuery = tasksQuery.eq("program_id", programIdFilter);
    assignmentsQuery = assignmentsQuery.eq("program_id", programIdFilter);
  }

  const [
    leaderboard,
    { data: programs, error: progErr },
    { data: tasks, error: taskErr },
    { data: assignments, error: assignErr },
  ] = await Promise.all([
    computeUnifiedLeaderboard(programIdFilter || null),
    admin.from("programs").select("id, name").order("name", { ascending: true }),
    tasksQuery,
    assignmentsQuery,
  ]);

  if (progErr) {
    return NextResponse.json(
      { error: progErr.message || "Failed to load programs." },
      { status: 500 }
    );
  }
  if (taskErr || assignErr) {
    return NextResponse.json(
      {
        error: `Could not load task submissions: ${
          taskErr?.message || assignErr?.message
        }. Make sure Module 6 SQL migrations have been run.`,
      },
      { status: 500 }
    );
  }

  const programList = (programs ?? []) as ProgramRow[];
  const taskList = (tasks ?? []) as TaskRow[];
  const assignmentList = (assignments ?? []) as AssignmentRow[];

  const programMap = new Map(programList.map((p) => [p.id, p.name]));
  const taskMap = new Map(taskList.map((t) => [t.id, t]));
  const zipCountByCandidate = new Map<string, number>();

  const submissions: Array<{
    assignmentId: string;
    candidateId: string;
    candidateName: string;
    candidateEmail: string;
    programId: string;
    programName: string;
    taskId: string;
    taskTitle: string;
    taskPoints: number;
    requiresZip: boolean;
    dueAt: string;
    status: string;
    completedAt: string | null;
    delayMinutes: number;
    penaltyPoints: number;
    awardedPoints: number;
    fileName: string | null;
    filePath: string | null;
    fileSize: number | null;
    uploadedAt: string | null;
  }> = [];

  for (const a of assignmentList) {
    if (a.submission_file_path) {
      zipCountByCandidate.set(
        a.candidate_id,
        (zipCountByCandidate.get(a.candidate_id) ?? 0) + 1
      );
    }

    const task = taskMap.get(a.task_id);
    if (!task) continue;
    const cand = leaderboard.pointsByUserId.get(a.candidate_id);

    submissions.push({
      assignmentId: a.id,
      candidateId: a.candidate_id,
      candidateName: cand?.fullName || cand?.email || a.candidate_id,
      candidateEmail: cand?.email || "",
      programId: a.program_id,
      programName: programMap.get(a.program_id) || "Unknown program",
      taskId: task.id,
      taskTitle: task.title,
      taskPoints: task.points,
      requiresZip: Boolean(task.requires_zip),
      dueAt: task.due_at,
      status: a.status,
      completedAt: a.completed_at,
      delayMinutes: a.delay_minutes || 0,
      penaltyPoints: a.penalty_points || 0,
      awardedPoints: a.awarded_points || 0,
      fileName: a.submission_file_name || null,
      filePath: a.submission_file_path || null,
      fileSize: a.submission_file_size || null,
      uploadedAt: a.submission_uploaded_at || null,
    });
  }

  const candidates = leaderboard.ranked
    .map((c) => ({
      candidateId: c.candidateId,
      fullName: c.fullName,
      email: c.email,
      programId: c.programId || "",
      programName: c.programName,
      taskPoints: c.taskPoints,
      questionPoints: c.questionPoints,
      totalPoints: c.totalPoints,
      totalPenalty: c.totalPenalty,
      completedTasks: c.completedCount,
      assignedTasks: c.assignedCount,
      solvedQuestions: c.solvedQuestions,
      zipCount: zipCountByCandidate.get(c.candidateId) ?? 0,
    }))
    .sort((a, b) => {
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      if (b.zipCount !== a.zipCount) return b.zipCount - a.zipCount;
      return a.fullName.localeCompare(b.fullName);
    })
    .map((item, idx) => ({
      rank: idx + 1,
      ...item,
    }));

  // Sort submissions: uploaded .zip files first (newest first), then completed, then rest
  submissions.sort((a, b) => {
    const aHas = a.filePath ? 1 : 0;
    const bHas = b.filePath ? 1 : 0;
    if (bHas !== aHas) return bHas - aHas;
    const aTime = new Date(a.uploadedAt || a.completedAt || a.dueAt).getTime();
    const bTime = new Date(b.uploadedAt || b.completedAt || b.dueAt).getTime();
    return bTime - aTime;
  });

  const totalZipSubmissions = submissions.filter((s) => Boolean(s.filePath)).length;
  const totalPointsAwarded = candidates.reduce((acc, c) => acc + c.totalPoints, 0);

  return NextResponse.json({
    programs: programList,
    candidates,
    submissions,
    summary: {
      totalCandidates: candidates.length,
      totalZipSubmissions,
      totalPointsAwarded,
    },
  });
}
