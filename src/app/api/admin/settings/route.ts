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
  return NextResponse.json({ settings: data });
}

export async function PATCH(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const body = (await request.json()) as {
    supported_languages?: string[];
    promotion_threshold?: number;
    min_completed_assessments?: number;
    evaluation_mode?: "tests_only" | "tests_and_ai";
  };

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("platform_settings")
    .update({
      supported_languages:
        body.supported_languages && body.supported_languages.length > 0
          ? body.supported_languages
          : ["C", "C++", "Python", "Java"],
      promotion_threshold: Math.max(1, Math.min(100, Number(body.promotion_threshold) || 75)),
      min_completed_assessments: Math.max(1, Number(body.min_completed_assessments) || 2),
      evaluation_mode: body.evaluation_mode === "tests_only" ? "tests_only" : "tests_and_ai",
      updated_at: new Date().toISOString(),
    })
    .eq("id", 1)
    .select("*")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ settings: data });
}
