import { NextResponse } from "next/server";
import { isAdminRole, requireApprovedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;

  const admin = createAdminClient();
  const requestedProgramId = new URL(request.url).searchParams.get("programId");

  let query = admin
    .from("profiles")
    .select("id, full_name, email, role, program_id, programs(id, name, slug), rank_title, points, completed_assessments")
    .eq("status", "approved")
    .eq("role", "candidate")
    .order("points", { ascending: false })
    .order("completed_assessments", { ascending: false })
    .order("full_name", { ascending: true });

  if (!isAdminRole(auth.profile.role)) {
    if (!auth.profile.program_id) {
      return NextResponse.json({ leaderboard: [] });
    }
    query = query.eq("program_id", auth.profile.program_id);
  } else if (requestedProgramId) {
    query = query.eq("program_id", requestedProgramId);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ leaderboard: data ?? [] });
}
