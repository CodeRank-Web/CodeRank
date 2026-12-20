import { NextResponse } from "next/server";
import { requireApprovedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;

  const storagePath = new URL(request.url).searchParams.get("path")?.trim();
  if (!storagePath || storagePath.includes("..") || storagePath.includes("/")) {
    return NextResponse.json({ error: "Invalid file path." }, { status: 400 });
  }

  const admin = createAdminClient();

  // Enforce security gate before serving any stored file
  const { data: scan } = await admin
    .from("file_security_scans")
    .select("verdict, malicious_count, suspicious_count, file_name, mime_type")
    .eq("storage_path", storagePath)
    .maybeSingle();

  if (scan && (scan.verdict === "malicious" || scan.verdict === "suspicious")) {
    return NextResponse.json(
      {
        error: `Download blocked: File flagged as ${scan.verdict} (${scan.malicious_count} malicious, ${scan.suspicious_count} suspicious).`,
      },
      { status: 403 }
    );
  }

  const { data: blob, error } = await admin.storage
    .from("question-files")
    .download(storagePath);

  if (error || !blob) {
    return NextResponse.json({ error: "File not found in storage." }, { status: 404 });
  }

  const arrayBuf = await blob.arrayBuffer();
  const safeDownloadName = (scan?.file_name || storagePath).replace(/[^a-zA-Z0-9._-]/g, "_");

  return new NextResponse(arrayBuf, {
    status: 200,
    headers: {
      "Content-Type": scan?.mime_type || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${safeDownloadName}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
