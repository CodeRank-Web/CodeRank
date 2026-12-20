import { NextResponse } from "next/server";
import { isAdminRole, requireApprovedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;
  if (!isAdminRole(auth.profile.role)) {
    return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  }

  let body: { userId?: string } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const userId = body.userId?.trim();
  if (!userId) {
    return NextResponse.json({ error: "userId is required." }, { status: 400 });
  }
  if (userId === auth.profile.id) {
    return NextResponse.json({ error: "You cannot remove your own account." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: target } = await admin
    .from("profiles")
    .select("id, role")
    .eq("id", userId)
    .maybeSingle();

  if (!target) {
    return NextResponse.json({ error: "User not found." }, { status: 404 });
  }
  if (target.role === "superadmin" && auth.profile.role !== "superadmin") {
    return NextResponse.json({ error: "Only a superadmin can remove a superadmin." }, { status: 403 });
  }

  const { error: profileErr } = await admin.from("profiles").delete().eq("id", userId);
  if (profileErr) {
    return NextResponse.json({ error: `Failed to delete profile: ${profileErr.message}` }, { status: 500 });
  }

  const { error: authErr } = await admin.auth.admin.deleteUser(userId);
  if (authErr) {
    return NextResponse.json(
      { error: `Profile removed, but auth deletion failed: ${authErr.message}` },
      { status: 500 }
    );
  }

  return NextResponse.json({ removed: true, userId });
}
