import { adminBanCreateSchema, adminBanLiftSchema, parseJsonBody } from "@/lib/validation";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { isBanActive, type UserBanRecord } from "@/lib/bans";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

interface ProfileRow {
  id: string;
  full_name: string | null;
  email: string | null;
  role: string | null;
  program_id: string | null;
}

export async function GET() {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const admin = createAdminClient();
  const [{ data: profiles, error: pErr }, { data: bans, error: bErr }] = await Promise.all([
    admin
      .from("profiles")
      .select("id, full_name, email, role, program_id")
      .order("full_name", { ascending: true }),
    admin
      .from("user_bans")
      .select("id, user_id, banned_by, reason, expires_at, created_at, lifted_at, lifted_by")
      .order("created_at", { ascending: false })
      .limit(200),
  ]);

  if (pErr) {
    return NextResponse.json({ error: pErr.message }, { status: 500 });
  }
  if (bErr) {
    return NextResponse.json(
      { error: `Could not load user_bans table: ${bErr.message}. Run supabase_module4_bans.sql first.` },
      { status: 500 }
    );
  }

  const profileList = (profiles ?? []) as ProfileRow[];
  const banList = (bans ?? []) as UserBanRecord[];
  const profileMap = new Map<string, ProfileRow>();
  for (const p of profileList) {
    profileMap.set(p.id, p);
  }

  const activeBanByUser = new Map<string, UserBanRecord>();
  for (const ban of banList) {
    if (!activeBanByUser.has(ban.user_id) && isBanActive(ban)) {
      activeBanByUser.set(ban.user_id, ban);
    }
  }

  const users = profileList.map((p) => {
    const activeBan = activeBanByUser.get(p.id) ?? null;
    return {
      ...p,
      isBanned: Boolean(activeBan),
      activeBan,
    };
  });

  const history = banList.map((b) => {
    const target = profileMap.get(b.user_id);
    const actor = b.banned_by ? profileMap.get(b.banned_by) : null;
    const lifter = b.lifted_by ? profileMap.get(b.lifted_by) : null;
    return {
      ...b,
      active: isBanActive(b),
      targetName: target?.full_name || target?.email || b.user_id,
      targetEmail: target?.email || "",
      bannedByName: actor?.full_name || actor?.email || "Admin",
      liftedByName: lifter?.full_name || lifter?.email || null,
    };
  });

  return NextResponse.json({
    currentUserId: auth.profile.id,
    currentUserRole: auth.profile.role,
    users,
    history,
  });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const parsed = await parseJsonBody(request, adminBanCreateSchema);
  if (parsed.error) return parsed.error;
  const body = parsed.data;

  const userId = body.userId;
  const reason = body.reason || "Policy violation";
  if (userId === auth.profile.id) {
    return NextResponse.json({ error: "You cannot ban your own account." }, { status: 400 });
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
    return NextResponse.json({ error: "Only a superadmin can ban a superadmin." }, { status: 403 });
  }

  let expiresAtIso: string | null = null;
  if (body.expiresAt) {
    const parsed = new Date(body.expiresAt);
    if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
      return NextResponse.json({ error: "Expiry time must be in the future." }, { status: 400 });
    }
    expiresAtIso = parsed.toISOString();
  } else if (typeof body.durationHours === "number" && body.durationHours > 0) {
    expiresAtIso = new Date(Date.now() + body.durationHours * 3600 * 1000).toISOString();
  }

  // Lift any prior active ban rows first so only one active ban exists
  await admin
    .from("user_bans")
    .update({ lifted_at: new Date().toISOString(), lifted_by: auth.profile.id })
    .eq("user_id", userId)
    .is("lifted_at", null);

  const { data: inserted, error } = await admin
    .from("user_bans")
    .insert({
      user_id: userId,
      banned_by: auth.profile.id,
      reason,
      expires_at: expiresAtIso,
    })
    .select("id, user_id, banned_by, reason, expires_at, created_at, lifted_at, lifted_by")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ban: inserted });
}

export async function PATCH(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const parsed = await parseJsonBody(request, adminBanLiftSchema);
  if (parsed.error) return parsed.error;
  const userId = parsed.data.userId;

  const admin = createAdminClient();
  const { error } = await admin
    .from("user_bans")
    .update({
      lifted_at: new Date().toISOString(),
      lifted_by: auth.profile.id,
    })
    .eq("user_id", userId)
    .is("lifted_at", null);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ unbanned: true, userId });
}
