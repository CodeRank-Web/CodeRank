import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  refreshScanById,
  scanFileBuffer,
  scanFileByHashOnly,
  validateFilePreUpload,
} from "@/lib/file-security";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET() {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("file_security_scans")
    .select("*")
    .order("scanned_at", { ascending: false })
    .limit(100);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({
    vtConfigured: Boolean(process.env.VIRUSTOTAL_API_KEY?.trim()),
    scans: data ?? [],
  });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const contentType = request.headers.get("content-type") || "";

  // Mode A: Direct multipart file scan (for files <= 4 MB on Vercel Hobby)
  if (contentType.includes("multipart/form-data")) {
    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No file provided for scanning." }, { status: 400 });
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    const validation = validateFilePreUpload(file.name, file.type, buffer);
    if (!validation.ok) {
      return NextResponse.json({ error: validation.error }, { status: 400 });
    }

    const outcome = await scanFileBuffer({
      buffer,
      fileName: file.name,
      mimeType: validation.mime,
      uploadedBy: auth.profile.id,
    });

    return NextResponse.json(
      {
        allowed: outcome.allowed,
        blockedReason: outcome.blockedReason,
        cached: outcome.cached,
        vtConfigured: outcome.vtConfigured,
        rateLimited: Boolean(outcome.rateLimited),
        note: outcome.note,
        scan: outcome.scan,
      },
      { status: outcome.allowed ? 200 : 422 }
    );
  }

  const body = (await request.json()) as {
    mode?: "hash";
    sha256?: string;
    headerHex?: string;
    fileName?: string;
    fileSize?: number;
    mimeType?: string;
    scanId?: string;
  };

  // Mode B: Large-file client-hashed scan (bypasses Vercel 4.5 MB payload cap)
  if (body.mode === "hash") {
    if (!body.sha256 || !/^[a-f0-9]{64}$/i.test(body.sha256) || !body.fileName) {
      return NextResponse.json({ error: "Valid SHA-256 hash and fileName are required." }, { status: 400 });
    }
    const headerBuf = Buffer.from(body.headerHex || "", "hex");
    const validation = validateFilePreUpload(
      body.fileName,
      body.mimeType || "application/octet-stream",
      headerBuf,
      Number(body.fileSize) || headerBuf.length
    );
    if (!validation.ok) {
      return NextResponse.json({ error: validation.error }, { status: 400 });
    }

    const outcome = await scanFileByHashOnly({
      sha256: body.sha256,
      fileName: body.fileName,
      fileSize: Number(body.fileSize) || 0,
      mimeType: validation.mime,
      uploadedBy: auth.profile.id,
    });

    return NextResponse.json(
      {
        allowed: outcome.allowed,
        blockedReason: outcome.blockedReason,
        cached: outcome.cached,
        vtConfigured: outcome.vtConfigured,
        rateLimited: Boolean(outcome.rateLimited),
        hashOnly: true,
        note: outcome.note,
        scan: outcome.scan,
      },
      { status: outcome.allowed ? 200 : 422 }
    );
  }

  // Mode C: Re-check a queued/unscanned VirusTotal record
  if (!body.scanId) {
    return NextResponse.json({ error: "scanId is required." }, { status: 400 });
  }

  const result = await refreshScanById(body.scanId);
  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  return NextResponse.json({ scan: result.scan });
}
