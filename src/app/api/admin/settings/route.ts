import { adminSettingsPatchSchema, parseJsonBody } from "@/lib/validation";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET() {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("platform_settings")
    .select("*")
    .eq("id", 1)
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ settings: { ...data, evaluation_mode: "tests_only" } });
}

export async function PATCH(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const parsed = await parseJsonBody(request, adminSettingsPatchSchema);
  if (parsed.error) return parsed.error;
  const body = parsed.data;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("platform_settings")
    .update({
      supported_languages:
        body.supported_languages && body.supported_languages.length > 0
          ? body.supported_languages
          : ["C", "C++", "Python", "Java"],
      evaluation_mode: "tests_only",
      updated_at: new Date().toISOString(),
    })
    .eq("id", 1)
    .select("*")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ settings: { ...data, evaluation_mode: "tests_only" } });
}
