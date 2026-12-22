import { adminProgramPatchSchema, parseJsonBody } from "@/lib/validation";
import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSuperAdmin();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const parsed = await parseJsonBody(request, adminProgramPatchSchema);
  if (parsed.error) return parsed.error;
  const body = parsed.data;
  const patch: Record<string, string> = {};
  if (body.name?.trim()) patch.name = body.name.trim();
  if (typeof body.description === "string") patch.description = body.description.trim();

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("programs")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ program: data });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSuperAdmin();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const admin = createAdminClient();

  const { count } = await admin.from("programs").select("id", { count: "exact", head: true });
  if ((count ?? 0) <= 1) {
    return NextResponse.json(
      { error: "Cannot delete the last remaining program." },
      { status: 400 }
    );
  }

  const { error } = await admin.from("programs").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
