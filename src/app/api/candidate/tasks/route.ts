import { NextResponse } from "next/server";
import { requireApprovedUser } from "@/lib/auth";
import { calculateTaskPoints } from "@/lib/tasks";
import { createAdminClient } from "@/lib/supabase/admin";
import { syncCandidateProfilePoints } from "@/lib/points";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_ZIP_BYTES = 25 * 1024 * 1024; // 25 MB

interface RawAssignment {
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
  submission_file_size: number | null;
  submission_uploaded_at: string | null;
}

interface RawTask {
  id: string;
  title: string;
  description: string;
  points: number;
  starts_at: string;
  due_at: string;
  requires_zip: boolean;
  expected_zip_name: string | null;
}

export async function GET() {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;

  const admin = createAdminClient();
  const { data: assignments, error: aErr } = await admin
    .from("task_assignments")
    .select(
      "id, task_id, program_id, candidate_id, status, allocated_at, started_at, completed_at, delay_minutes, penalty_points, awarded_points, submission_file_name, submission_file_size, submission_uploaded_at"
    )
    .eq("candidate_id", auth.profile.id)
    .neq("status", "cancelled")
    .order("allocated_at", { ascending: false });

  if (aErr) {
    return NextResponse.json(
      { error: `Could not load assigned tasks: ${aErr.message}` },
      { status: 500 }
    );
  }

  const assignList = (assignments ?? []) as RawAssignment[];
  if (assignList.length === 0) {
    return NextResponse.json({ tasks: [], totalPoints: 0 });
  }

  const taskIds = Array.from(new Set(assignList.map((a) => a.task_id)));
  const { data: tasks, error: tErr } = await admin
    .from("program_tasks")
    .select("id, title, description, points, starts_at, due_at, requires_zip, expected_zip_name")
    .in("id", taskIds);

  if (tErr) {
    return NextResponse.json({ error: tErr.message }, { status: 500 });
  }

  const taskMap = new Map(((tasks ?? []) as RawTask[]).map((t) => [t.id, t]));
  const now = new Date();
  let totalPoints = 0;

  const items = assignList
    .map((a) => {
      const t = taskMap.get(a.task_id);
      if (!t) return null;

      if (a.status === "completed") {
        totalPoints += a.awarded_points;
      }

      const live =
        a.status === "completed"
          ? {
              delayMinutes: a.delay_minutes,
              penaltyPoints: a.penalty_points,
              awardedPoints: a.awarded_points,
            }
          : calculateTaskPoints(t.points, t.due_at, now);

      const nowMs = now.getTime();
      const startMs = new Date(t.starts_at).getTime();
      const dueMs = new Date(t.due_at).getTime();

      return {
        assignmentId: a.id,
        taskId: t.id,
        title: t.title,
        description: t.description,
        points: t.points,
        startsAt: t.starts_at,
        dueAt: t.due_at,
        requiresZip: Boolean(t.requires_zip),
        expectedZipName: t.expected_zip_name,
        allocatedAt: a.allocated_at,
        startedAt: a.started_at,
        completedAt: a.completed_at,
        status: a.status,
        delayMinutes: live.delayMinutes,
        penaltyPoints: live.penaltyPoints,
        currentPoints: live.awardedPoints,
        awardedPoints: a.awarded_points,
        submissionFileName: a.submission_file_name,
        submissionUploadedAt: a.submission_uploaded_at,
        isNotStartedYet: nowMs < startMs,
        isOverdue: a.status !== "completed" && nowMs > dueMs,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return NextResponse.json({ tasks: items, totalPoints });
}

export async function POST(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;

  const contentType = request.headers.get("content-type") || "";
  let assignmentId = "";
  let action: "start" | "complete" | "" = "";
  let uploadedFile: File | null = null;

  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    assignmentId = String(form.get("assignmentId") || "").trim();
    action = String(form.get("action") || "complete").trim() as "start" | "complete";
    const maybeFile = form.get("file");
    if (maybeFile instanceof File && maybeFile.size > 0) {
      uploadedFile = maybeFile;
    }
  } else {
    let body: { assignmentId?: string; action?: "start" | "complete" } = {};
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
    }
    assignmentId = body.assignmentId?.trim() || "";
    action = body.action || "";
  }

  if (!assignmentId || (action !== "start" && action !== "complete")) {
    return NextResponse.json({ error: "assignmentId and valid action are required." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: assignment, error: fetchErr } = await admin
    .from("task_assignments")
    .select("id, task_id, program_id, candidate_id, status, started_at")
    .eq("id", assignmentId)
    .eq("candidate_id", auth.profile.id)
    .maybeSingle();

  if (fetchErr || !assignment) {
    return NextResponse.json({ error: "Task assignment not found." }, { status: 404 });
  }
  if (assignment.status === "cancelled") {
    return NextResponse.json({ error: "This task assignment was cancelled." }, { status: 400 });
  }
  if (assignment.status === "completed") {
    return NextResponse.json({ error: "This task is already completed." }, { status: 400 });
  }

  const { data: task } = await admin
    .from("program_tasks")
    .select("id, points, starts_at, due_at, requires_zip, expected_zip_name")
    .eq("id", assignment.task_id)
    .maybeSingle();

  if (!task) {
    return NextResponse.json({ error: "Associated task not found." }, { status: 404 });
  }

  const now = new Date();
  if (now.getTime() < new Date(task.starts_at).getTime()) {
    return NextResponse.json(
      { error: `This task opens at ${new Date(task.starts_at).toLocaleString()}.` },
      { status: 400 }
    );
  }

  if (action === "start") {
    const { error } = await admin
      .from("task_assignments")
      .update({
        status: "in_progress",
        started_at: assignment.started_at || now.toISOString(),
      })
      .eq("id", assignment.id);

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ status: "in_progress" });
  }

  // Handle .zip requirement enforcement on completion
  let submissionFileName: string | null = null;
  let submissionFilePath: string | null = null;
  let submissionFileSize: number | null = null;
  let submissionUploadedAt: string | null = null;

  if (task.requires_zip) {
    if (!uploadedFile) {
      return NextResponse.json(
        {
          error: task.expected_zip_name
            ? `You must upload "${task.expected_zip_name}" to complete this task.`
            : "You must upload a .zip file to complete this task.",
        },
        { status: 400 }
      );
    }

    const originalName = uploadedFile.name.trim();
    if (!originalName.toLowerCase().endsWith(".zip")) {
      return NextResponse.json(
        { error: "Only .zip files are accepted for task submission." },
        { status: 400 }
      );
    }

    if (
      task.expected_zip_name &&
      originalName.toLowerCase() !== task.expected_zip_name.toLowerCase()
    ) {
      return NextResponse.json(
        {
          error: `Please upload the exact required file name: "${task.expected_zip_name}".`,
        },
        { status: 400 }
      );
    }

    if (uploadedFile.size > MAX_ZIP_BYTES) {
      return NextResponse.json(
        { error: "ZIP file exceeds the 25 MB limit." },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await uploadedFile.arrayBuffer());
        const isValidZipHeader =
          buffer.length >= 4 &&
          buffer[0] === 0x50 &&
          buffer[1] === 0x4b &&
          ((buffer[2] === 0x03 && buffer[3] === 0x04) ||
            (buffer[2] === 0x05 && buffer[3] === 0x06));
        if (!isValidZipHeader) {
          return NextResponse.json(
            { error: "Invalid .zip archive: file signature mismatch." },
            { status: 400 }
          );
        }
    // Check ZIP magic bytes: starts with "PK" (0x50 0x4B)
    if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
      return NextResponse.json(
        { error: "Uploaded file is not a valid ZIP archive." },
        { status: 400 }
      );
    }

    // Ensure bucket exists (best-effort)
    await admin.storage.createBucket("task-submissions", { public: false }).catch(() => {});

    const safeFileName = originalName.replace(/[^a-zA-Z0-9._-]/g, "_");
    const storagePath = `${assignment.program_id}/${assignment.task_id}/${auth.profile.id}/${Date.now()}-${safeFileName}`;

    const { error: uploadErr } = await admin.storage
      .from("task-submissions")
      .upload(storagePath, buffer, {
        contentType: "application/zip",
        upsert: true,
      });

    if (uploadErr) {
      return NextResponse.json(
        { error: `Failed to store .zip file: ${uploadErr.message}` },
        { status: 500 }
      );
    }

    submissionFileName = originalName;
    submissionFilePath = storagePath;
    submissionFileSize = buffer.length;
    submissionUploadedAt = now.toISOString();
  }

  const calc = calculateTaskPoints(task.points, task.due_at, now);

  const { error } = await admin
    .from("task_assignments")
    .update({
      status: "completed",
      started_at: assignment.started_at || now.toISOString(),
      completed_at: now.toISOString(),
      delay_minutes: calc.delayMinutes,
      penalty_points: calc.penaltyPoints,
      awarded_points: calc.awardedPoints,
      submission_file_name: submissionFileName,
      submission_file_path: submissionFilePath,
      submission_file_size: submissionFileSize,
      submission_uploaded_at: submissionUploadedAt,
    })
    .eq("id", assignment.id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await syncCandidateProfilePoints(auth.profile.id).catch(() => {});
  return NextResponse.json({
    status: "completed",
    delayMinutes: calc.delayMinutes,
    penaltyPoints: calc.penaltyPoints,
    awardedPoints: calc.awardedPoints,
    submissionFileName,
  });
}
