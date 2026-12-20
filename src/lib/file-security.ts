import crypto from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import type { FileSecurityScan } from "@/lib/types";

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB logical cap

const ALLOWED_EXTENSIONS = new Set([
  ".pdf",
  ".docx",
  ".csv",
  ".txt",
  ".md",
  ".png",
  ".jpg",
  ".jpeg",
]);

const ALLOWED_MIME_MAP: Record<string, string[]> = {
  ".pdf": ["application/pdf"],
  ".docx": [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/zip",
    "application/octet-stream",
  ],
  ".csv": ["text/csv", "application/vnd.ms-excel", "text/plain", "application/csv"],
  ".txt": ["text/plain"],
  ".md": ["text/markdown", "text/plain"],
  ".png": ["image/png"],
  ".jpg": ["image/jpeg"],
  ".jpeg": ["image/jpeg"],
};

export interface ValidationResult {
  ok: boolean;
  error?: string;
  ext: string;
  mime: string;
}

export interface FileScanOutcome {
  allowed: boolean;
  blockedReason?: string;
  cached: boolean;
  vtConfigured: boolean;
  rateLimited?: boolean;
  hashOnly?: boolean;
  note?: string;
  scan: FileSecurityScan;
}

function getExtension(fileName: string): string {
  const idx = fileName.lastIndexOf(".");
  if (idx === -1) return "";
  return fileName.slice(idx).toLowerCase();
}

function startsWithBytes(buf: Buffer, sig: number[]): boolean {
  if (buf.length < sig.length) return false;
  for (let i = 0; i < sig.length; i++) {
    if (buf[i] !== sig[i]) return false;
  }
  return true;
}

function hasExecutableSignature(buf: Buffer): boolean {
  if (startsWithBytes(buf, [0x4d, 0x5a])) return true; // MZ / PE
  if (startsWithBytes(buf, [0x7f, 0x45, 0x4c, 0x46])) return true; // ELF
  if (startsWithBytes(buf, [0xcf, 0xfa, 0xed, 0xfe])) return true; // Mach-O 64 LE
  if (startsWithBytes(buf, [0xfe, 0xed, 0xfa, 0xcf])) return true; // Mach-O 64 BE
  if (startsWithBytes(buf, [0xca, 0xfe, 0xba, 0xbe])) return true; // Mach-O / Java class
  return false;
}

export function validateFilePreUpload(
  fileName: string,
  mimeType: string,
  buffer: Buffer,
  declaredSize?: number
): ValidationResult {
  const ext = getExtension(fileName);
  const mime = (mimeType || "application/octet-stream").toLowerCase();
  const effectiveSize = typeof declaredSize === "number" ? declaredSize : buffer.length;

  if (!ext || !ALLOWED_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      ext,
      mime,
      error: `Blocked file type "${ext || "unknown"}". Allowed formats: PDF, DOCX, CSV, TXT, MD, PNG, JPG.`,
    };
  }

  if (effectiveSize === 0 || buffer.length === 0) {
    return { ok: false, ext, mime, error: "File is empty." };
  }

  if (effectiveSize > MAX_UPLOAD_BYTES) {
    return { ok: false, ext, mime, error: "File exceeds the 20 MB security limit." };
  }

  if (hasExecutableSignature(buffer)) {
    return {
      ok: false,
      ext,
      mime,
      error: "Blocked: Executable binary header detected inside uploaded file.",
    };
  }

  if (ext === ".pdf" && !startsWithBytes(buffer, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    return {
      ok: false,
      ext,
      mime,
      error: "File signature mismatch: File does not start with a valid %PDF- header.",
    };
  }

  if (ext === ".docx" && !startsWithBytes(buffer, [0x50, 0x4b, 0x03, 0x04])) {
    return {
      ok: false,
      ext,
      mime,
      error: "File signature mismatch: DOCX file is corrupted or spoofed.",
    };
  }

  if (
    ext === ".png" &&
    !startsWithBytes(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  ) {
    return {
      ok: false,
      ext,
      mime,
      error: "File signature mismatch: Invalid PNG magic bytes.",
    };
  }

  if ((ext === ".jpg" || ext === ".jpeg") && !startsWithBytes(buffer, [0xff, 0xd8, 0xff])) {
    return {
      ok: false,
      ext,
      mime,
      error: "File signature mismatch: Invalid JPEG magic bytes.",
    };
  }

  if (ext === ".csv" || ext === ".txt" || ext === ".md") {
    const sampleLen = Math.min(buffer.length, 8192);
    for (let i = 0; i < sampleLen; i++) {
      if (buffer[i] === 0x00) {
        return {
          ok: false,
          ext,
          mime,
          error: "File signature mismatch: Binary data detected inside text/CSV file.",
        };
      }
    }
  }

  const allowedMimes = ALLOWED_MIME_MAP[ext] ?? [];
  if (mime && mime !== "application/octet-stream" && !allowedMimes.includes(mime)) {
    return {
      ok: false,
      ext,
      mime,
      error: `MIME type "${mime}" does not match extension "${ext}".`,
    };
  }

  return { ok: true, ext, mime };
}

export function computeSha256(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

interface ParsedVtStats {
  verdict: "clean" | "suspicious" | "malicious" | "queued";
  maliciousCount: number;
  suspiciousCount: number;
  totalEngines: number;
  mcafeeResult: string | null;
}

function extractMcAfeeResult(
  results: Record<string, { category?: string; result?: string | null; engine_name?: string }> | undefined
): string | null {
  if (!results) return null;
  const preferredKeys = ["McAfee", "McAfee-GW-Edition", "Trellix (ENS)", "Trellix (HX)"];
  for (const key of preferredKeys) {
    const entry = results[key];
    if (entry) {
      return entry.result ? `${key}: ${entry.result}` : `${key}: ${entry.category || "undetected"}`;
    }
  }
  for (const [k, entry] of Object.entries(results)) {
    const lower = k.toLowerCase();
    if (lower.includes("mcafee") || lower.includes("trellix")) {
      return entry.result ? `${k}: ${entry.result}` : `${k}: ${entry.category || "undetected"}`;
    }
  }
  return null;
}

function parseVtAttributes(attrs: Record<string, unknown> | undefined): ParsedVtStats {
  const stats = (attrs?.last_analysis_stats ?? attrs?.stats) as
    | Record<string, number>
    | undefined;
  const results = (attrs?.last_analysis_results ?? attrs?.results) as
    | Record<string, { category?: string; result?: string | null; engine_name?: string }>
    | undefined;

  const maliciousCount = Number(stats?.malicious ?? 0);
  const suspiciousCount = Number(stats?.suspicious ?? 0);
  const harmlessCount = Number(stats?.harmless ?? 0);
  const undetectedCount = Number(stats?.undetected ?? 0);
  const totalEngines = maliciousCount + suspiciousCount + harmlessCount + undetectedCount;

  let verdict: "clean" | "suspicious" | "malicious" | "queued" = "clean";
  if (maliciousCount > 0) verdict = "malicious";
  else if (suspiciousCount > 0) verdict = "suspicious";
  else if (totalEngines === 0 && attrs?.status && attrs.status !== "completed") verdict = "queued";

  return {
    verdict,
    maliciousCount,
    suspiciousCount,
    totalEngines,
    mcafeeResult: extractMcAfeeResult(results),
  };
}

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function queryVirusTotalByHash(
  sha256: string,
  apiKey: string
): Promise<{ found: boolean; rateLimited?: boolean; parsed?: ParsedVtStats }> {
  const res = await fetch(`https://www.virustotal.com/api/v3/files/${sha256}`, {
    headers: { "x-apikey": apiKey },
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (res.status === 404) return { found: false };
  if (res.status === 429) return { found: false, rateLimited: true };
  if (!res.ok) return { found: false };
  const json = (await res.json()) as { data?: { attributes?: Record<string, unknown> } };
  return { found: true, parsed: parseVtAttributes(json.data?.attributes) };
}

async function uploadToVirusTotal(
  buffer: Buffer,
  fileName: string,
  mimeType: string,
  apiKey: string
): Promise<{ analysisId: string | null; rateLimited?: boolean; parsed?: ParsedVtStats }> {
  const form = new FormData();
  const blob = new Blob([new Uint8Array(buffer)], { type: mimeType || "application/octet-stream" });
  form.append("file", blob, fileName);

  const uploadRes = await fetch("https://www.virustotal.com/api/v3/files", {
    method: "POST",
    headers: { "x-apikey": apiKey },
    body: form,
    signal: AbortSignal.timeout(15000),
  });

  if (uploadRes.status === 429) return { analysisId: null, rateLimited: true };
  if (!uploadRes.ok) return { analysisId: null };

  const uploadJson = (await uploadRes.json()) as { data?: { id?: string } };
  const analysisId = uploadJson.data?.id ?? null;
  if (!analysisId) return { analysisId: null };

  // Single short poll so we return well inside serverless timeout limits
  await sleep(1500);
  try {
    const pollRes = await fetch(`https://www.virustotal.com/api/v3/analyses/${analysisId}`, {
      headers: { "x-apikey": apiKey },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (pollRes.ok) {
      const pollJson = (await pollRes.json()) as { data?: { attributes?: Record<string, unknown> } };
      const attrs = pollJson.data?.attributes;
      if (attrs?.status === "completed") {
        return { analysisId, parsed: parseVtAttributes(attrs) };
      }
    }
  } catch {
    // Fall through to queued state; user can click Re-check
  }

  return { analysisId };
}

export async function scanFileBuffer(params: {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  uploadedBy: string;
}): Promise<FileScanOutcome> {
  const { buffer, fileName, mimeType, uploadedBy } = params;
  const sha256 = computeSha256(buffer);
  const vtPermalink = `https://www.virustotal.com/gui/file/${sha256}`;
  const apiKey = process.env.VIRUSTOTAL_API_KEY?.trim() || "";
  const vtConfigured = Boolean(apiKey);
  const admin = createAdminClient();

  const { data: existing } = await admin
    .from("file_security_scans")
    .select("*")
    .eq("sha256", sha256)
    .maybeSingle();

  if (existing && ["clean", "malicious", "suspicious"].includes(existing.verdict)) {
    const scan = existing as FileSecurityScan;
    if (scan.verdict === "malicious" || scan.verdict === "suspicious") {
      return {
        allowed: false,
        blockedReason: `Blocked (cached scan): ${scan.malicious_count} malicious, ${scan.suspicious_count} suspicious out of ${scan.total_engines} engines${scan.mcafee_result ? ` (${scan.mcafee_result})` : ""}.`,
        cached: true,
        vtConfigured,
        scan,
      };
    }
    return { allowed: true, cached: true, vtConfigured, scan };
  }

  let verdict: FileSecurityScan["verdict"] = vtConfigured ? "queued" : "unscanned";
  let maliciousCount = 0;
  let suspiciousCount = 0;
  let totalEngines = 0;
  let mcafeeResult: string | null = null;
  let vtAnalysisId: string | null = null;
  let rateLimited = false;

  if (vtConfigured) {
    try {
      const hashCheck = await queryVirusTotalByHash(sha256, apiKey);
      if (hashCheck.rateLimited) {
        rateLimited = true;
        verdict = "unscanned";
      } else if (hashCheck.found && hashCheck.parsed) {
        verdict = hashCheck.parsed.verdict;
        maliciousCount = hashCheck.parsed.maliciousCount;
        suspiciousCount = hashCheck.parsed.suspiciousCount;
        totalEngines = hashCheck.parsed.totalEngines;
        mcafeeResult = hashCheck.parsed.mcafeeResult;
      } else {
        const uploaded = await uploadToVirusTotal(buffer, fileName, mimeType, apiKey);
        vtAnalysisId = uploaded.analysisId;
        if (uploaded.rateLimited) {
          rateLimited = true;
          verdict = "unscanned";
        } else if (uploaded.parsed) {
          verdict = uploaded.parsed.verdict;
          maliciousCount = uploaded.parsed.maliciousCount;
          suspiciousCount = uploaded.parsed.suspiciousCount;
          totalEngines = uploaded.parsed.totalEngines;
          mcafeeResult = uploaded.parsed.mcafeeResult;
        } else {
          verdict = "queued";
        }
      }
    } catch (err) {
      console.error("[file-security] VirusTotal request failed:", err);
      verdict = "unscanned";
    }
  }

  const recordPayload = {
    sha256,
    file_name: fileName,
    mime_type: mimeType || "application/octet-stream",
    file_size: buffer.length,
    verdict,
    malicious_count: maliciousCount,
    suspicious_count: suspiciousCount,
    total_engines: totalEngines,
    mcafee_result: mcafeeResult,
    vt_analysis_id: vtAnalysisId,
    vt_permalink: vtPermalink,
    uploaded_by: uploadedBy,
    scanned_at: new Date().toISOString(),
  };

  const { data: saved } = await admin
    .from("file_security_scans")
    .upsert(recordPayload, { onConflict: "sha256" })
    .select("*")
    .single();

  const scan = (saved as FileSecurityScan) || ({
    id: sha256,
    storage_path: null,
    created_at: new Date().toISOString(),
    ...recordPayload,
  } as FileSecurityScan);

  if (verdict === "malicious" || verdict === "suspicious") {
    return {
      allowed: false,
      blockedReason: `Blocked by security scanner: ${maliciousCount} malicious, ${suspiciousCount} suspicious detections across ${totalEngines} engines${mcafeeResult ? ` (${mcafeeResult})` : ""}.`,
      cached: false,
      vtConfigured,
      rateLimited,
      scan,
    };
  }

  return {
    allowed: true,
    cached: false,
    vtConfigured,
    rateLimited,
    scan,
  };
}

/**
 * Large-file (>4 MB) SHA-256 + magic-byte scan that bypasses Vercel's 4.5 MB serverless body limit.
 */
export async function scanFileByHashOnly(params: {
  sha256: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  uploadedBy: string;
}): Promise<FileScanOutcome> {
  const { sha256, fileName, fileSize, mimeType, uploadedBy } = params;
  const normalizedHash = sha256.trim().toLowerCase();
  const vtPermalink = `https://www.virustotal.com/gui/file/${normalizedHash}`;
  const apiKey = process.env.VIRUSTOTAL_API_KEY?.trim() || "";
  const vtConfigured = Boolean(apiKey);
  const admin = createAdminClient();

  const { data: existing } = await admin
    .from("file_security_scans")
    .select("*")
    .eq("sha256", normalizedHash)
    .maybeSingle();

  if (existing && ["clean", "malicious", "suspicious"].includes(existing.verdict)) {
    const scan = existing as FileSecurityScan;
    if (scan.verdict === "malicious" || scan.verdict === "suspicious") {
      return {
        allowed: false,
        blockedReason: `Blocked (cached scan): ${scan.malicious_count} malicious, ${scan.suspicious_count} suspicious out of ${scan.total_engines} engines${scan.mcafee_result ? ` (${scan.mcafee_result})` : ""}.`,
        cached: true,
        vtConfigured,
        hashOnly: true,
        scan,
      };
    }
    return { allowed: true, cached: true, vtConfigured, hashOnly: true, scan };
  }

  let verdict: FileSecurityScan["verdict"] = "unscanned";
  let maliciousCount = 0;
  let suspiciousCount = 0;
  let totalEngines = 0;
  let mcafeeResult: string | null = null;
  let rateLimited = false;
  let note: string | undefined;

  if (vtConfigured) {
    try {
      const hashCheck = await queryVirusTotalByHash(normalizedHash, apiKey);
      if (hashCheck.rateLimited) {
        rateLimited = true;
        note = "VirusTotal free-tier rate limit reached (4 req/min). Try again shortly.";
      } else if (hashCheck.found && hashCheck.parsed) {
        verdict = hashCheck.parsed.verdict;
        maliciousCount = hashCheck.parsed.maliciousCount;
        suspiciousCount = hashCheck.parsed.suspiciousCount;
        totalEngines = hashCheck.parsed.totalEngines;
        mcafeeResult = hashCheck.parsed.mcafeeResult;
      } else {
        verdict = "unscanned";
        note =
          "Magic-byte & executable checks passed; hash not yet indexed in VirusTotal (files >4 MB use hash-only checks on Vercel Hobby).";
      }
    } catch (err) {
      console.error("[file-security] VirusTotal hash check failed:", err);
      note = "VirusTotal lookup timed out; magic-byte checks passed.";
    }
  }

  const recordPayload = {
    sha256: normalizedHash,
    file_name: fileName,
    mime_type: mimeType || "application/octet-stream",
    file_size: fileSize,
    verdict,
    malicious_count: maliciousCount,
    suspicious_count: suspiciousCount,
    total_engines: totalEngines,
    mcafee_result: mcafeeResult,
    vt_analysis_id: null,
    vt_permalink: vtPermalink,
    uploaded_by: uploadedBy,
    scanned_at: new Date().toISOString(),
  };

  const { data: saved } = await admin
    .from("file_security_scans")
    .upsert(recordPayload, { onConflict: "sha256" })
    .select("*")
    .single();

  const scan = (saved as FileSecurityScan) || ({
    id: normalizedHash,
    storage_path: null,
    created_at: new Date().toISOString(),
    ...recordPayload,
  } as FileSecurityScan);

  if (verdict === "malicious" || verdict === "suspicious") {
    return {
      allowed: false,
      blockedReason: `Blocked by VirusTotal hash lookup: ${maliciousCount} malicious, ${suspiciousCount} suspicious across ${totalEngines} engines${mcafeeResult ? ` (${mcafeeResult})` : ""}.`,
      cached: false,
      vtConfigured,
      rateLimited,
      hashOnly: true,
      scan,
    };
  }

  return {
    allowed: true,
    cached: false,
    vtConfigured,
    rateLimited,
    hashOnly: true,
    note,
    scan,
  };
}

export async function refreshScanById(scanId: string): Promise<{
  scan?: FileSecurityScan;
  error?: string;
}> {
  const apiKey = process.env.VIRUSTOTAL_API_KEY?.trim() || "";
  if (!apiKey) {
    return { error: "VIRUSTOTAL_API_KEY is not configured in environment variables." };
  }

  const admin = createAdminClient();
  const { data: existing, error: fetchErr } = await admin
    .from("file_security_scans")
    .select("*")
    .eq("id", scanId)
    .single();

  if (fetchErr || !existing) {
    return { error: "Scan record not found." };
  }

  let parsed: ParsedVtStats | undefined;

  if (existing.vt_analysis_id) {
    const res = await fetch(
      `https://www.virustotal.com/api/v3/analyses/${existing.vt_analysis_id}`,
      {
        headers: { "x-apikey": apiKey },
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      }
    );
    if (res.status === 429) {
      return { error: "VirusTotal free-tier rate limit reached (4 req/min). Try again in a minute." };
    }
    if (res.ok) {
      const json = (await res.json()) as { data?: { attributes?: Record<string, unknown> } };
      if (json.data?.attributes?.status === "completed") {
        parsed = parseVtAttributes(json.data.attributes);
      }
    }
  }

  if (!parsed) {
    const hashCheck = await queryVirusTotalByHash(existing.sha256, apiKey);
    if (hashCheck.rateLimited) {
      return { error: "VirusTotal free-tier rate limit reached (4 req/min). Try again in a minute." };
    }
    if (hashCheck.found && hashCheck.parsed) {
      parsed = hashCheck.parsed;
    }
  }

  if (!parsed) {
    return { scan: existing as FileSecurityScan };
  }

  if ((parsed.verdict === "malicious" || parsed.verdict === "suspicious") && existing.storage_path) {
    await admin.storage.from("question-files").remove([existing.storage_path]);
  }

  const { data: updated, error: updErr } = await admin
    .from("file_security_scans")
    .update({
      verdict: parsed.verdict,
      malicious_count: parsed.maliciousCount,
      suspicious_count: parsed.suspiciousCount,
      total_engines: parsed.totalEngines,
      mcafee_result: parsed.mcafeeResult,
      scanned_at: new Date().toISOString(),
    })
    .eq("id", scanId)
    .select("*")
    .single();

  if (updErr || !updated) {
    return { error: updErr?.message || "Failed to update scan record." };
  }

  return { scan: updated as FileSecurityScan };
}
