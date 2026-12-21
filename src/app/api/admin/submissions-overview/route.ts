import { NextResponse } from "next/server";
import { isAdminRole, requireApprovedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ProgramRow {
  id: string;
  name: string;
}

interface ProfileRow {
  id: string;
  full_name: string | null;
  email: string | null;
  role: string | null;
  program_id: string | null;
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

interface SolutionRow {
  candidate_id: string;
  question_id: string;
  solved: boolean;
  awarded_points?: number | null;
}

interface QuestionMetaRow {
  id: string;
  difficulty?: string | null;
}

function getDifficultyPoints(difficulty: unknown): number {
  const norm = String(difficulty ?? "medium").trim().toLowerCase();
  if (norm === "easy") return 5;
  if (norm === "hard") return 15;
  return 10;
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

  let profilesQuery = admin
    .from("profiles")
    .select("id, full_name, email, role, program_id")
    .eq("role", "candidate")
    .order("full_name", { ascending: true });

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
    .limit(2000);

  if (programIdFilter) {
    profilesQuery = profilesQuery.eq("program_id", programIdFilter);
    tasksQuery = tasksQuery.eq("program_id", programIdFilter);
    assignmentsQuery = assignmentsQuery.eq("program_id", programIdFilter);
  }

  const [
    { data: programs, error: progErr },
    { data: profiles, error: profErr },
    { data: tasks, error: taskErr },
    { data: assignments, error: assignErr },
    { data: solutions },
    { data: questions },
  ] = await Promise.all([
    admin.from("programs").select("id, name").order("name", { ascending: true }),
    profilesQuery,
    tasksQuery,
    assignmentsQuery,
    admin
      .from("question_solutions")
      .select("candidate_id, question_id, solved, awarded_points")
      .eq("solved", true),
    admin.from("questions").select("id, difficulty"),
  ]);

  if (progErr || profErr) {
    return NextResponse.json(
      { error: progErr?.message || profErr?.message || "Failed to load programs/candidates." },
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
  const profileList = (profiles ?? []) as ProfileRow[];
  const taskList = (tasks ?? []) as TaskRow[];
  const assignmentList = (assignments ?? []) as AssignmentRow[];

  const programMap = new Map(programList.map((p) => [p.id, p.name]));
  const profileMap = new Map(profileList.map((p) => [p.id, p]));
  const taskMap = new Map(taskList.map((t) => [t.id, t]));
  const questionDiffMap = new Map(
    ((questions ?? []) as QuestionMetaRow[]).map((q) => [q.id, q.difficulty ?? "medium"])
  );

  const candidateStats = new Map<
    string,
    {
      taskPoints: number;
      questionPoints: number;
      solvedQuestions: number;
      completedTasks: number;
      assignedTasks: number;
      totalPenalty: number;
      zipCount: number;
    }
  >();

  for (const p of profileList) {
    candidateStats.set(p.id, {
      taskPoints: 0,
      questionPoints: 0,
      solvedQuestions: 0,
      completedTasks: 0,
      assignedTasks: 0,
      totalPenalty: 0,
      zipCount: 0,
    });
  }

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
    const stat = candidateStats.get(a.candidate_id);
    const cand = profileMap.get(a.candidate_id);
    const task = taskMap.get(a.task_id);

    if (stat) {
      stat.assignedTasks += 1;
      if (a.status === "completed") {
        stat.completedTasks += 1;
        stat.taskPoints += a.awarded_points || 0;
        stat.totalPenalty += a.penalty_points || 0;
      }
      if (a.submission_file_path) {
        stat.zipCount += 1;
      }
    }

    if (task) {
      submissions.push({
        assignmentId: a.id,
        candidateId: a.candidate_id,
        candidateName: cand?.full_name || cand?.email || a.candidate_id,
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
  }

  for (const sol of (solutions ?? []) as SolutionRow[]) {
    const stat = candidateStats.get(sol.candidate_id);
    if (!stat || !sol.solved) continue;
    const fallbackPts = getDifficultyPoints(questionDiffMap.get(sol.question_id));
    const pts = Number(sol.awarded_points ?? 0) > 0 ? Number(sol.awarded_points) : fallbackPts;
    stat.solvedQuestions += 1;
    stat.questionPoints += pts;
  }

  const candidates = profileList
    .map((p) => {
      const s = candidateStats.get(p.id) ?? {
        taskPoints: 0,
        questionPoints: 0,
        solvedQuestions: 0,
        completedTasks: 0,
        assignedTasks: 0,
        totalPenalty: 0,
        zipCount: 0,
      };
      return {
        candidateId: p.id,
        fullName: p.full_name || p.email || "Candidate",
        email: p.email || "",
        programId: p.program_id || "",
        programName: p.program_id ? programMap.get(p.program_id) || "—" : "Unassigned",
        taskPoints: s.taskPoints,
        questionPoints: s.questionPoints,
        totalPoints: s.taskPoints + s.questionPoints,
        totalPenalty: s.totalPenalty,
        completedTasks: s.completedTasks,
        assignedTasks: s.assignedTasks,
        solvedQuestions: s.solvedQuestions,
        zipCount: s.zipCount,
      };
    })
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
