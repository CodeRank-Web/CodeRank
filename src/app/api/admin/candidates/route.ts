import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const programId = new URL(request.url).searchParams.get("programId");
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("profiles")
    .select("*, programs(id, name, slug)")
    .order("created_at", { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const rows = data ?? [];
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
