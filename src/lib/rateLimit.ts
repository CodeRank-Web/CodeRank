import { createAdminClient } from "@/lib/supabase/admin";

interface BucketEntry {
  timestamps: number[];
}

const buckets = new Map<string, BucketEntry>();
let lastPrune = Date.now();

function pruneOldEntries(now: number) {
  if (now - lastPrune < 60_000) return;
  lastPrune = now;
  for (const [key, entry] of buckets.entries()) {
    const recent = entry.timestamps.filter((t) => now - t < 120_000);
    if (recent.length === 0) {
      buckets.delete(key);
    } else {
      entry.timestamps = recent;
    }
  }
}

function checkRateLimitInMemory(
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  pruneOldEntries(now);

  const entry = buckets.get(key) ?? { timestamps: [] };
  entry.timestamps = entry.timestamps.filter((t) => now - t < windowMs);

  if (entry.timestamps.length >= maxRequests) {
    const oldest = entry.timestamps[0];
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    buckets.set(key, entry);
    return { allowed: false, retryAfterSec };
  }

  entry.timestamps.push(now);
  buckets.set(key, entry);
  return { allowed: true, retryAfterSec: 0 };
}

/**
 * Shared Postgres-backed rate limiter across Vercel serverless instances.
 * Falls back to in-memory limiting only if the Postgres RPC is not yet deployed.
 */
export async function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("check_rate_limit", {
      p_key: key,
      p_max_requests: maxRequests,
      p_window_ms: windowMs,
    });

    if (!error && data && typeof data === "object") {
      const rec = data as { allowed?: boolean; retry_after_sec?: number };
      return {
        allowed: Boolean(rec.allowed),
        retryAfterSec: Number(rec.retry_after_sec ?? 0) || 0,
      };
    }
  } catch {
    // Fall back to in-memory limiter if RPC is unavailable
  }

  return checkRateLimitInMemory(key, maxRequests, windowMs);
}

export function sanitizePlainText(input: string, maxLen: number): string {
  // Strip NUL and non-printable ASCII control chars except newline and tab
  return input
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .trim()
    .slice(0, maxLen);
}
