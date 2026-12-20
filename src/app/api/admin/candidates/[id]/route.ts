import { NextResponse } from "next/server";
import { isSuperAdminRole, requireAdmin } from "@/lib/auth";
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
    program_id?: string | null;
  };

  const admin = createAdminClient();
  const { data: target, error: targetErr } = await admin
    .from("profiles")
    .select("*")
    .eq("id", id)
    .single();

  if (targetErr || !target) {
    return NextResponse.json({ error: "User not found." }, { status: 404 });
  }

  const isSuper = isSuperAdminRole(auth.profile.role);

  if (target.role === "superadmin" && id !== auth.profile.id) {
    return NextResponse.json({ error: "Cannot modify a superadmin account." }, { status: 403 });
  }

  const patch: Record<string, string | null> = { updated_at: new Date().toISOString() };
  let nextRole: string = target.role;
  let nextStatus: string = target.status;

  if (body.role && ["admin", "candidate"].includes(body.role)) {
    if (!isSuper) {
      return NextResponse.json(
        { error: "Only superadmin can promote or demote users." },
        { status: 403 }
      );
    }
    if (id === auth.profile.id) {
      return NextResponse.json(
        { error: "Cannot change your own role." },
        { status: 400 }
      );
    }
    nextRole = body.role;
    patch.role = body.role;

    if (body.role === "admin") {
      nextStatus = "approved";
      patch.status = "approved";
      patch.program_id = null;
      patch.rank_title = "Administrator";
    } else {
      if (!body.program_id) {
        return NextResponse.json(
          { error: "Select a program when demoting an admin to candidate." },
          { status: 400 }
        );
      }
      patch.program_id = body.program_id;
      patch.rank_title = "Beginner";
    }
  }

  if (body.status && ["pending", "approved", "rejected"].includes(body.status)) {
    if (body.status === "approved" && !isSuper) {
      return NextResponse.json(
        { error: "Only superadmin can approve candidates and assign programs." },
        { status: 403 }
      );
    }
    nextStatus = body.status;
    patch.status = body.status;
  }

  if (body.program_id !== undefined && nextRole === "candidate") {
    if (!isSuper) {
      return NextResponse.json(
        { error: "Only superadmin can assign or change a candidate's program." },
        { status: 403 }
      );
    }
    patch.program_id = body.program_id || null;
  }

  const effectiveProgramId =
    patch.program_id !== undefined ? patch.program_id : target.program_id;

  if (nextRole === "candidate" && nextStatus === "approved") {
    if (!effectiveProgramId) {
      return NextResponse.json(
        { error: "A program must be assigned immediately when approving a candidate." },
        { status: 400 }
      );
    }
    const { data: prog } = await admin
      .from("programs")
      .select("id")
      .eq("id", effectiveProgramId)
      .maybeSingle();
    if (!prog) {
      return NextResponse.json({ error: "Selected program does not exist." }, { status: 400 });
    }
  }

  const { data, error } = await admin
    .from("profiles")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  let programObj = null;
  if (data?.program_id) {
    const { data: prog } = await admin
      .from("programs")
      .select("id, name, slug")
      .eq("id", data.program_id)
      .maybeSingle();
    programObj = prog ?? null;
  }

  return NextResponse.json({ candidate: { ...data, programs: programObj } });
}
