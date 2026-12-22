import { cache } from "react";
import { getActiveBan } from "@/lib/bans";
import { NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Profile, Program } from "@/lib/types";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

export function isAdminRole(role?: string | null): boolean {
  return role === "admin" || role === "superadmin";
}

export function isSuperAdminRole(role?: string | null): boolean {
  return role === "superadmin";
}

export function isBootstrapAdminEmail(email: string | undefined | null): boolean {
  if (!email) return false;
  const raw = process.env.ADMIN_EMAILS || "";
  const list = raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(email.trim().toLowerCase());
}

const PROFILE_WITH_PROGRAM_SELECT = "*, programs:program_id(id, name, slug)";

function normalizeJoinedProfile(raw: Record<string, unknown>): Profile {
  const joined = raw.programs;
  const programObj = Array.isArray(joined)
    ? ((joined[0] as Pick<Program, "id" | "name" | "slug"> | undefined) ?? null)
    : ((joined as Pick<Program, "id" | "name" | "slug"> | null) ?? null);
  return {
    ...(raw as unknown as Profile),
    programs: programObj,
  };
}

export async function getProfileForUser(
  user: User,
  supabase?: ServerClient
): Promise<Profile | null> {
  const email = (user.email || "").toLowerCase();
  const fullName =
    (user.user_metadata?.full_name as string) ||
    (user.user_metadata?.name as string) ||
    email.split("@")[0] ||
    "Member";
  const bootstrapAdmin = isBootstrapAdminEmail(email);

  try {
    const admin = createAdminClient();
    const { data: profile, error: selectErr } = await admin
      .from("profiles")
      .select(PROFILE_WITH_PROGRAM_SELECT)
      .eq("id", user.id)
      .maybeSingle();

    if (selectErr) {
      console.error("[auth] admin profiles select error:", selectErr.message);
    } else if (profile) {
      const normalized = normalizeJoinedProfile(profile as Record<string, unknown>);
      if (
        isBootstrapAdminEmail(normalized.email) &&
        (!isAdminRole(normalized.role) || normalized.status !== "approved")
      ) {
        const nextRole = isAdminRole(normalized.role) ? normalized.role : "superadmin";
        const { data: updated, error: updErr } = await admin
          .from("profiles")
          .update({
            role: nextRole,
            status: "approved",
            program_id: null,
            rank_title: nextRole === "superadmin" ? "Superadmin" : "Administrator",
          })
          .eq("id", user.id)
          .select(PROFILE_WITH_PROGRAM_SELECT)
          .single();
        if (updErr) console.error("[auth] admin promote error:", updErr.message);
        return updated
          ? normalizeJoinedProfile(updated as Record<string, unknown>)
          : normalized;
      }
      return normalized;
    } else {
      const { data: created, error: upsertErr } = await admin
        .from("profiles")
        .upsert({
          id: user.id,
          email,
          full_name: fullName,
          avatar_url: (user.user_metadata?.avatar_url as string) || null,
          role: bootstrapAdmin ? "superadmin" : "candidate",
          status: bootstrapAdmin ? "approved" : "pending",
          program_id: null,
          rank_title: bootstrapAdmin ? "Superadmin" : "Beginner",
        })
        .select(PROFILE_WITH_PROGRAM_SELECT)
        .single();
      if (upsertErr) console.error("[auth] admin profiles upsert error:", upsertErr.message);
      if (created) return normalizeJoinedProfile(created as Record<string, unknown>);
    }
  } catch (err) {
    console.error("[auth] createAdminClient failed:", err);
  }

  const client = supabase ?? (await createClient());
  const { data: ownProfile, error: ownErr } = await client
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();
  if (ownErr) {
    console.error("[auth] fallback profiles select error:", ownErr.message);
  }
  return (ownProfile as Profile) || null;
}

async function _getCurrentProfile(): Promise<Profile | null> {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error) {
    console.error("[auth] getUser error:", error.message);
  }
  if (!user) return null;
  return getProfileForUser(user, supabase);
}

export async function requireApprovedUser(): Promise<
  { profile: Profile; error?: never } | { profile?: never; error: NextResponse }
> {
  const profile = await getCurrentProfile();
  if (!profile) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  if (profile.status !== "approved") {
    return { error: NextResponse.json({ error: "Account pending approval" }, { status: 403 }) };
  }
  const activeBan = await getActiveBan(profile.id);
  if (activeBan) {
    const until = activeBan.expires_at
      ? ` until ${new Date(activeBan.expires_at).toLocaleString()}`
      : " permanently";
    return {
      error: NextResponse.json(
        { error: `Your account is banned${until}. Reason: ${activeBan.reason}` },
        { status: 403 }
      ),
    };
  }
  return { profile };
}

export async function requireAdmin(): Promise<
  { profile: Profile; error?: never } | { profile?: never; error: NextResponse }
> {
  const profile = await getCurrentProfile();
  if (!profile) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  if (!isAdminRole(profile.role) || profile.status !== "approved") {
    return { error: NextResponse.json({ error: "Admin access required" }, { status: 403 }) };
  }
  return { profile };
}

export async function requireSuperAdmin(): Promise<
  { profile: Profile; error?: never } | { profile?: never; error: NextResponse }
> {
  const profile = await getCurrentProfile();
  if (!profile) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  if (!isSuperAdminRole(profile.role) || profile.status !== "approved") {
    return { error: NextResponse.json({ error: "Superadmin access required" }, { status: 403 }) };
  }
  return { profile };
}

// Request-scoped memoization: deduplicates parallel SSR auth/profile lookups
export const getCurrentProfile = cache(_getCurrentProfile);
