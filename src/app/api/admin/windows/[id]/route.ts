import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const body = (await request.json()) as {
    starts_at?: string;
    ends_at?: string;
    status?: "Scheduled" | "In Progress" | "Submitted" | "Expired";
  };

  const patch: Record<string, string> = {};
  if (body.starts_at && body.ends_at) {
    const start = new Date(body.starts_at);
    const end = new Date(body.ends_at);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      return NextResponse.json({ error: "End time must be later than start time." }, { status: 400 });
    }
    patch.starts_at = start.toISOString();
    patch.ends_at = end.toISOString();
  }
  if (body.status) {
    patch.status = body.status;
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("candidate_windows")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ window: data });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const admin = createAdminClient();
  const { error } = await admin.from("candidate_windows").delete().eq("id", id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
