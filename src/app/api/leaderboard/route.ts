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
    .select("id, full_name, email, role, program_id, rank_title, points, completed_assessments")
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

  const [{ data, error }, { data: programs }] = await Promise.all([
    query,
    admin.from("programs").select("id, name, slug"),
  ]);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const progMap = new Map(
    (programs ?? []).map((p) => [p.id, { id: p.id, name: p.name, slug: p.slug }])
  );

  const enriched = (data ?? []).map((row) => ({
    ...row,
    programs: row.program_id ? progMap.get(row.program_id) ?? null : null,
  }));

  return NextResponse.json({ leaderboard: enriched });
}
