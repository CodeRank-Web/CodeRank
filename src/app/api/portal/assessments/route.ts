import { NextResponse } from "next/server";
import { requireApprovedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET() {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;

  const admin = createAdminClient();
  const { data: windows, error } = await admin
    .from("candidate_windows")
    .select("*, assessments(id, name, description, duration_minutes, status)")
    .eq("user_id", auth.profile.id)
    .order("starts_at", { ascending: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const now = new Date();
  const normalized = (windows ?? []).map((w) => {
    const ends = new Date(w.ends_at);
    const effectiveStatus =
      w.status === "Submitted"
        ? "Submitted"
        : now > ends
        ? "Expired"
        : w.status;
    return { ...w, status: effectiveStatus };
  });

  return NextResponse.json({
    serverTime: now.toISOString(),
    windows: normalized,
  });
}
