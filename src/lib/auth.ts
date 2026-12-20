import { NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Profile } from "@/lib/types";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

export function isBootstrapAdminEmail(email: string | undefined | null): boolean {
  if (!email) return false;
  const raw = process.env.ADMIN_EMAILS || "";
  const list = raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(email.trim().toLowerCase());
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
      .select("*")
      .eq("id", user.id)
      .maybeSingle();

    if (selectErr) {
      console.error("[auth] admin profiles select error:", selectErr.message);
    } else if (profile) {
      if (
        isBootstrapAdminEmail(profile.email) &&
        (profile.role !== "admin" || profile.status !== "approved")
      ) {
        const { data: updated, error: updErr } = await admin
          .from("profiles")
          .update({ role: "admin", status: "approved", rank_title: "Administrator" })
          .eq("id", user.id)
          .select("*")
          .single();
        if (updErr) console.error("[auth] admin promote error:", updErr.message);
        return (updated as Profile) || (profile as Profile);
      }
      return profile as Profile;
    } else {
      const { data: created, error: upsertErr } = await admin
        .from("profiles")
        .upsert({
          id: user.id,
          email,
          full_name: fullName,
          avatar_url: (user.user_metadata?.avatar_url as string) || null,
          role: bootstrapAdmin ? "admin" : "candidate",
          status: bootstrapAdmin ? "approved" : "pending",
          rank_title: bootstrapAdmin ? "Administrator" : "Beginner",
        })
        .select("*")
        .single();
      if (upsertErr) console.error("[auth] admin profiles upsert error:", upsertErr.message);
      if (created) return created as Profile;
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

export async function getCurrentProfile(): Promise<Profile | null> {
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
  return { profile };
}

export async function requireAdmin(): Promise<
  { profile: Profile; error?: never } | { profile?: never; error: NextResponse }
> {
  const profile = await getCurrentProfile();
  if (!profile) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  if (profile.role !== "admin" || profile.status !== "approved") {
    return { error: NextResponse.json({ error: "Admin access required" }, { status: 403 }) };
  }
  return { profile };
}
