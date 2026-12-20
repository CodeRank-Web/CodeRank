import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET() {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("candidate_windows")
    .select("*, profiles(id, full_name, email), assessments(id, name, duration_minutes, status)")
    .order("starts_at", { ascending: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ windows: data ?? [] });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const body = (await request.json()) as {
    user_id?: string;
    assessment_id?: string;
    starts_at?: string;
    ends_at?: string;
  };

  if (!body.user_id || !body.assessment_id || !body.starts_at || !body.ends_at) {
    return NextResponse.json({ error: "All fields are required." }, { status: 400 });
  }

  const start = new Date(body.starts_at);
  const end = new Date(body.ends_at);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    return NextResponse.json({ error: "End time must be later than start time." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("candidate_windows")
    .upsert(
      {
        user_id: body.user_id,
        assessment_id: body.assessment_id,
        starts_at: start.toISOString(),
        ends_at: end.toISOString(),
        status: "Scheduled",
      },
      { onConflict: "user_id,assessment_id" }
    )
    .select("*")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ window: data }, { status: 201 });
}
