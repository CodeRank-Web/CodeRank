import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const profile = await getCurrentProfile();
      if (profile?.role === "admin" && profile.status === "approved") {
        return NextResponse.redirect(`${origin}/admin`);
      }
      if (profile?.status === "approved") {
        return NextResponse.redirect(`${origin}/portal`);
      }
      return NextResponse.redirect(`${origin}/pending`);
    }
  }

  return NextResponse.redirect(`${origin}/?error=auth_failed`);
}
