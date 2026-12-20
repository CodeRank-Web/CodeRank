import { NextResponse } from "next/server";
import { isAdminRole, requireApprovedUser } from "@/lib/auth";
import { calculateTaskPoints } from "@/lib/tasks";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ProgramRow {
  id: string;
  name: string;
}

interface CandidateRow {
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
  description: string;
  points: number;
  starts_at: string;
  due_at: string;
  assign_scope: "all" | "selected";
  requires_zip: boolean;
  expected_zip_name: string | null;
  created_by: string | null;
  created_at: string;
}

interface AssignmentRow {
  id: string;
  task_id: string;
  program_id: string;
  candidate_id: string;
  status: "scheduled" | "in_progress" | "completed" | "cancelled";
  allocated_at: string;
  started_at: string | null;
  completed_at: string | null;
  delay_minutes: number;
  penalty_points: number;
  awarded_points: number;
  submission_file_name: string | null;
  submission_file_path: string | null;
  submission_file_size: number | null;
  submission_uploaded_at: string | null;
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

  let tasksQuery = admin
    .from("program_tasks")
    .select(
      "id, program_id, title, description, points, starts_at, due_at, assign_scope, requires_zip, expected_zip_name, created_by, created_at"
    )
    .order("created_at", { ascending: false })
    .limit(200);

  let assignmentsQuery = admin
    .from("task_assignments")
    .select(
      "id, task_id, program_id, candidate_id, status, allocated_at, started_at, completed_at, delay_minutes, penalty_points, awarded_points, submission_file_name, submission_file_path, submission_file_size, submission_uploaded_at"
    )
    .order("allocated_at", { ascending: false })
    .limit(1000);

  if (programIdFilter) {
    tasksQuery = tasksQuery.eq("program_id", programIdFilter);
    assignmentsQuery = assignmentsQuery.eq("program_id", programIdFilter);
  }

  const [
    { data: programs, error: progErr },
    { data: profiles, error: profErr },
    { data: tasks, error: taskErr },
    { data: assignments, error: assignErr },
  ] = await Promise.all([
    admin.from("programs").select("id, name").order("name", { ascending: true }),
    admin
      .from("profiles")
      .select("id, full_name, email, role, program_id")
      .order("full_name", { ascending: true }),
    tasksQuery,
    assignmentsQuery,
  ]);

  if (progErr || profErr) {
    return NextResponse.json(
      { error: progErr?.message || profErr?.message || "Failed to load programs/profiles." },
      { status: 500 }
    );
  }
  if (taskErr || assignErr) {
    return NextResponse.json(
      {
        error: `Could not load task tables: ${
          taskErr?.message || assignErr?.message
        }. Run supabase_module6_zip_update.sql in Supabase SQL Editor first.`,
      },
      { status: 500 }
    );
  }

  const programList = (programs ?? []) as ProgramRow[];
  const profileList = (profiles ?? []) as CandidateRow[];
  const taskList = (tasks ?? []) as TaskRow[];
  const assignmentList = (assignments ?? []) as AssignmentRow[];

  const programMap = new Map(programList.map((p) => [p.id, p.name]));
  const profileMap = new Map(profileList.map((p) => [p.id, p]));
  const taskMap = new Map(taskList.map((t) => [t.id, t]));

  const assignmentsByTask = new Map<
    string,
    Array<
      AssignmentRow & {
        candidateName: string;
        candidateEmail: string;
        livePenaltyPoints: number;
        livePotentialPoints: number;
        isOverdue: boolean;
      }
    >
  >();
  const now = new Date();

  for (const task of taskList) {
    assignmentsByTask.set(task.id, []);
  }

  for (const a of assignmentList) {
    const task = taskMap.get(a.task_id);
    if (!task) continue;
    const cand = profileMap.get(a.candidate_id);
    const live =
      a.status === "completed"
        ? {
            delayMinutes: a.delay_minutes,
            penaltyPoints: a.penalty_points,
            awardedPoints: a.awarded_points,
          }
        : calculateTaskPoints(task.points, task.due_at, now);

    const list = assignmentsByTask.get(a.task_id) ?? [];
    list.push({
      ...a,
      candidateName: cand?.full_name || cand?.email || a.candidate_id,
      candidateEmail: cand?.email || "",
      livePenaltyPoints: live.penaltyPoints,
      livePotentialPoints: live.awardedPoints,
      isOverdue:
        a.status !== "completed" &&
        a.status !== "cancelled" &&
        now.getTime() > new Date(task.due_at).getTime(),
    });
    assignmentsByTask.set(a.task_id, list);
  }

  const candidates = profileList.filter((p) => p.role === "candidate" || !p.role);

  const enrichedTasks = taskList.map((t) => ({
    ...t,
    programName: programMap.get(t.program_id) || "Unknown program",
    assignments: assignmentsByTask.get(t.id) ?? [],
  }));

  return NextResponse.json({
    programs: programList,
    candidates,
    tasks: enrichedTasks,
  });
}

export async function POST(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;
  if (!isAdminRole(auth.profile.role)) {
    return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  }

  let body: {
    programId?: string;
    title?: string;
    description?: string;
    points?: number;
    startsAt?: string;
    dueAt?: string;
    assignScope?: "all" | "selected";
    candidateIds?: string[];
    requiresZip?: boolean;
    expectedZipName?: string;
  } = {};

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const programId = body.programId?.trim() || "";
  const title = (body.title || "").trim();
  const description = (body.description || "").trim();
  const points = Number(body.points);
  const assignScope = body.assignScope === "selected" ? "selected" : "all";
  const requiresZip = Boolean(body.requiresZip);

  let expectedZipName: string | null = null;
  if (requiresZip && body.expectedZipName?.trim()) {
    const raw = body.expectedZipName.trim().replace(/[/\\]/g, "");
    expectedZipName = raw.toLowerCase().endsWith(".zip") ? raw : `${raw}.zip`;
  }

  if (!programId) {
    return NextResponse.json({ error: "Please select a program." }, { status: 400 });
  }
  if (!title) {
    return NextResponse.json({ error: "Task title is required." }, { status: 400 });
  }
  if (!Number.isFinite(points) || points < 0) {
    return NextResponse.json({ error: "Points must be 0 or greater." }, { status: 400 });
  }

  const startsDate = body.startsAt ? new Date(body.startsAt) : new Date();
  const dueDate = body.dueAt ? new Date(body.dueAt) : null;

  if (Number.isNaN(startsDate.getTime()) || !dueDate || Number.isNaN(dueDate.getTime())) {
    return NextResponse.json({ error: "Valid start and deadline times are required." }, { status: 400 });
  }
  if (dueDate.getTime() <= startsDate.getTime()) {
    return NextResponse.json({ error: "Deadline must be after the start time." }, { status: 400 });
  }

  const admin = createAdminClient();

  let targetCandidateIds: string[] = [];
  if (assignScope === "all") {
    const { data: progCandidates, error: candErr } = await admin
      .from("profiles")
      .select("id")
      .eq("program_id", programId)
      .eq("role", "candidate");

    if (candErr) {
      return NextResponse.json({ error: candErr.message }, { status: 500 });
    }
    targetCandidateIds = (progCandidates ?? []).map((c: { id: string }) => c.id);
    if (targetCandidateIds.length === 0) {
      return NextResponse.json(
        { error: "No candidates are currently assigned to this program." },
        { status: 400 }
      );
    }
  } else {
    targetCandidateIds = Array.from(
      new Set((body.candidateIds ?? []).map((id) => id.trim()).filter(Boolean))
    );
    if (targetCandidateIds.length === 0) {
      return NextResponse.json(
        { error: "Select at least one candidate for this task." },
        { status: 400 }
      );
    }
  }

  const { data: createdTask, error: insertErr } = await admin
    .from("program_tasks")
    .insert({
      program_id: programId,
      title,
      description,
      points: Math.floor(points),
      starts_at: startsDate.toISOString(),
      due_at: dueDate.toISOString(),
      assign_scope: assignScope,
      requires_zip: requiresZip,
      expected_zip_name: expectedZipName,
      created_by: auth.profile.id,
    })
    .select(
      "id, program_id, title, description, points, starts_at, due_at, assign_scope, requires_zip, expected_zip_name, created_at"
    )
    .single();

  if (insertErr || !createdTask) {
    return NextResponse.json(
      { error: insertErr?.message || "Failed to create task." },
      { status: 500 }
    );
  }

  const nowIso = new Date().toISOString();
  const rows = targetCandidateIds.map((candidateId) => ({
    task_id: createdTask.id,
    program_id: programId,
    candidate_id: candidateId,
    status: "scheduled",
    allocated_at: nowIso,
  }));

  const { error: assignErr } = await admin.from("task_assignments").insert(rows);
  if (assignErr) {
    await admin.from("program_tasks").delete().eq("id", createdTask.id);
    return NextResponse.json({ error: assignErr.message }, { status: 500 });
  }

  return NextResponse.json({
    task: createdTask,
    assignedCount: rows.length,
  });
}

export async function PATCH(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;
  if (!isAdminRole(auth.profile.role)) {
    return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  }

  let body: {
    action?: "extend_due" | "cancel_assignment" | "restore_assignment";
    taskId?: string;
    extendMinutes?: number;
    assignmentId?: string;
  } = {};

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const admin = createAdminClient();

  if (body.action === "extend_due" && body.taskId) {
    const mins = Math.max(1, Math.min(1440, Number(body.extendMinutes) || 15));
    const { data: task } = await admin
      .from("program_tasks")
      .select("id, due_at")
      .eq("id", body.taskId)
      .maybeSingle();

    if (!task) {
      return NextResponse.json({ error: "Task not found." }, { status: 404 });
    }
    const newDue = new Date(new Date(task.due_at).getTime() + mins * 60000).toISOString();
    const { error } = await admin
      .from("program_tasks")
      .update({ due_at: newDue })
      .eq("id", task.id);

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ updated: true, dueAt: newDue });
  }

  if (
    (body.action === "cancel_assignment" || body.action === "restore_assignment") &&
    body.assignmentId
  ) {
    const nextStatus = body.action === "cancel_assignment" ? "cancelled" : "scheduled";
    const { error } = await admin
      .from("task_assignments")
      .update({ status: nextStatus })
      .eq("id", body.assignmentId);

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ updated: true, status: nextStatus });
  }

  return NextResponse.json({ error: "Unsupported patch action." }, { status: 400 });
}

export async function DELETE(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;
  if (!isAdminRole(auth.profile.role)) {
    return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const taskId = searchParams.get("taskId")?.trim() || "";
  if (!taskId) {
    return NextResponse.json({ error: "taskId query parameter is required." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { error } = await admin.from("program_tasks").delete().eq("id", taskId);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true, taskId });
}
