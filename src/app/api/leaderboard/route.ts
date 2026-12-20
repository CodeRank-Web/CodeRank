import { NextResponse } from "next/server";
import { requireApprovedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET() {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("profiles")
    .select("id, full_name, email, role, rank_title, points, completed_assessments")
    .eq("status", "approved")
    .order("points", { ascending: false })
    .order("completed_assessments", { ascending: false })
    .order("full_name", { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Only include candidates on the competitive leaderboard unless there are no candidates yet
  const candidatesOnly = (data ?? []).filter((p) => p.role !== "admin");
  return NextResponse.json({
    leaderboard: candidatesOnly.length > 0 ? candidatesOnly : data ?? [],
  });
}
