import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Profile } from "@/lib/types";

export function isBootstrapAdminEmail(email: string | undefined | null): boolean {
  if (!email) return false;
  const raw = process.env.ADMIN_EMAILS || "";
  const list = raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(email.trim().toLowerCase());
}

export async function getCurrentProfile(): Promise<Profile | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();

  if (profile) {
    // Auto-promote bootstrap admin emails if needed
    if (isBootstrapAdminEmail(profile.email) && (profile.role !== "admin" || profile.status !== "approved")) {
      const { data: updated } = await admin
        .from("profiles")
        .update({ role: "admin", status: "approved", rank_title: "Administrator" })
        .eq("id", user.id)
        .select("*")
        .single();
      return (updated as Profile) || (profile as Profile);
    }
    return profile as Profile;
  }

  // Fallback: create profile if trigger didn't run yet
  const email = (user.email || "").toLowerCase();
  const fullName =
    (user.user_metadata?.full_name as string) ||
    (user.user_metadata?.name as string) ||
    email.split("@")[0] ||
    "Member";
  const bootstrapAdmin = isBootstrapAdminEmail(email);

  const { data: created } = await admin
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

  return (created as Profile) || null;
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
