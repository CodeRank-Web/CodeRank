import { NextResponse } from "next/server";
import { requireApprovedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const questionId = searchParams.get("questionId")?.trim();
  if (!questionId) {
    return NextResponse.json({ error: "questionId is required." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("question_submission_logs")
    .select(
      "id, question_id, language, code, passed_tests, total_tests, is_correct, verdict, awarded_points, created_at"
    )
    .eq("candidate_id", auth.profile.id)
    .eq("question_id", questionId)
    .order("created_at", { ascending: false })
    .limit(20);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ submissions: data ?? [] });
}
