import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const programId = new URL(request.url).searchParams.get("programId");
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("candidate_windows")
    .select("*, profiles(id, full_name, email, program_id), assessments(id, name, duration_minutes, status, program_id)")
    .order("starts_at", { ascending: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const rows = data ?? [];
  const filtered = programId
    ? rows.filter((w) => {
        const a = w.assessments as { program_id?: string } | null;
        return a?.program_id === programId;
      })
    : rows;

  return NextResponse.json({ windows: filtered });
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

  const [{ data: cand }, { data: assess }] = await Promise.all([
    admin.from("profiles").select("id, role, program_id").eq("id", body.user_id).maybeSingle(),
    admin.from("assessments").select("id, program_id").eq("id", body.assessment_id).maybeSingle(),
  ]);

  if (!cand || !assess) {
    return NextResponse.json({ error: "Candidate or assessment not found." }, { status: 404 });
  }

  if (cand.role === "candidate" && cand.program_id !== assess.program_id) {
    return NextResponse.json(
      { error: "Cannot assign an assessment from a different program to this candidate." },
      { status: 400 }
    );
  }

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
