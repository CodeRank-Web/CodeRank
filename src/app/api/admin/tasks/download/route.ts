import { NextResponse } from "next/server";
import { isAdminRole, requireApprovedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;
  if (!isAdminRole(auth.profile.role)) {
    return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const assignmentId = searchParams.get("assignmentId")?.trim() || "";
  if (!assignmentId) {
    return NextResponse.json({ error: "assignmentId is required." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: assignment } = await admin
    .from("task_assignments")
    .select("submission_file_name, submission_file_path")
    .eq("id", assignmentId)
    .maybeSingle();

  if (!assignment?.submission_file_path) {
    return NextResponse.json({ error: "No .zip submission found for this assignment." }, { status: 404 });
  }

  const { data: fileBlob, error } = await admin.storage
    .from("task-submissions")
    .download(assignment.submission_file_path);

  if (error || !fileBlob) {
    return NextResponse.json(
      { error: error?.message || "Failed to download .zip from storage." },
      { status: 500 }
    );
  }

  const buffer = Buffer.from(await fileBlob.arrayBuffer());
  const fileName = (assignment.submission_file_name || "submission.zip").replace(/["\r\n]/g, "");

  return new NextResponse(buffer, {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Content-Length": String(buffer.length),
    },
  });
}
