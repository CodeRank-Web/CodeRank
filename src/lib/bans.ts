import { createAdminClient } from "@/lib/supabase/admin";

export interface UserBanRecord {
  id: string;
  user_id: string;
  banned_by: string | null;
  reason: string;
  expires_at: string | null;
  created_at: string;
  lifted_at: string | null;
  lifted_by: string | null;
}

export function isBanActive(ban: Pick<UserBanRecord, "lifted_at" | "expires_at">): boolean {
  if (ban.lifted_at) return false;
  if (!ban.expires_at) return true;
  return new Date(ban.expires_at).getTime() > Date.now();
}

export async function getActiveBan(userId: string): Promise<UserBanRecord | null> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("user_bans")
    .select("id, user_id, banned_by, reason, expires_at, created_at, lifted_at, lifted_by")
    .eq("user_id", userId)
    .is("lifted_at", null)
    .order("created_at", { ascending: false })
    .limit(5);

  if (error || !data) return null;

  for (const row of data as UserBanRecord[]) {
    if (isBanActive(row)) {
      return row;
    }
  }
  return null;
}
