import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeUnifiedLeaderboard } from "@/lib/points";

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const programId = new URL(request.url).searchParams.get("programId");
  const admin = createAdminClient();
  const [{ data, error }, { data: programs }, { pointsByUserId }] = await Promise.all([
    admin
      .from("profiles")
      .select("id, full_name, email, avatar_url, role, status, program_id, rank_title, points, created_at, updated_at")
      .order("created_at", { ascending: false }),
    admin.from("programs").select("id, name, slug"),
    computeUnifiedLeaderboard(programId),
  ]);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const progMap = new Map(
    (programs ?? []).map((p) => [p.id, { id: p.id, name: p.name, slug: p.slug }])
  );

  const rows = (data ?? []).map((p) => {
    const live = pointsByUserId.get(p.id);
    return {
      ...p,
      points: live ? live.totalPoints : p.points ?? 0,
      rank_title: live ? live.rankTitle : p.rank_title,
      programs: p.program_id ? progMap.get(p.program_id) ?? null : null,
    };
  });

  const filtered = programId
    ? rows.filter(
        (p) =>
          p.role === "admin" ||
          p.role === "superadmin" ||
          p.status === "pending" ||
          p.program_id === programId
      )
    : rows;

  return NextResponse.json({ candidates: filtered });
}
