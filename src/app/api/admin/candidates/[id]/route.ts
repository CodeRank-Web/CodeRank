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
    status?: "pending" | "approved" | "rejected";
    role?: "admin" | "candidate";
  };

  const patch: Record<string, string> = { updated_at: new Date().toISOString() };
  if (body.status && ["pending", "approved", "rejected"].includes(body.status)) {
    patch.status = body.status;
  }
  if (body.role && ["admin", "candidate"].includes(body.role)) {
    // Prevent admin from demoting themselves accidentally
    if (id === auth.profile.id && body.role !== "admin") {
      return NextResponse.json({ error: "Cannot demote your own admin account." }, { status: 400 });
    }
    patch.role = body.role;
    if (body.role === "admin") {
      patch.status = "approved";
      patch.rank_title = "Administrator";
    }
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("profiles")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ candidate: data });
}
