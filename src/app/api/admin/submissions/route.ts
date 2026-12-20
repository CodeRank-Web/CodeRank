import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const programId = new URL(request.url).searchParams.get("programId");
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("submissions")
    .select("*, profiles(full_name, email, program_id), questions(title, points), assessments(name, program_id)")
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const rows = data ?? [];
  const filtered = programId
    ? rows.filter((s) => {
        const a = s.assessments as { program_id?: string } | null;
        return a?.program_id === programId;
      })
    : rows;

  return NextResponse.json({ submissions: filtered });
}
