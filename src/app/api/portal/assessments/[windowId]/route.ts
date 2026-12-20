import { NextResponse } from "next/server";
import { requireApprovedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(
  _request: Request,
  context: { params: Promise<{ windowId: string }> }
) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;

  const { windowId } = await context.params;
  const admin = createAdminClient();

  const { data: win, error } = await admin
    .from("candidate_windows")
    .select("*, assessments(id, name, description, duration_minutes, status)")
    .eq("id", windowId)
    .eq("user_id", auth.profile.id)
    .single();

  if (error || !win) {
    return NextResponse.json({ error: "Assessment window not found." }, { status: 404 });
  }

  const now = new Date();
  const startsAt = new Date(win.starts_at);
  const endsAt = new Date(win.ends_at);

  if (now < startsAt) {
    return NextResponse.json(
      { error: `This assessment opens at ${startsAt.toLocaleString()}.` },
      { status: 403 }
    );
  }

  // Mark window In Progress when first opened during active time
  if (win.status === "Scheduled" && now <= endsAt) {
    await admin
      .from("candidate_windows")
      .update({ status: "In Progress", started_at: now.toISOString() })
      .eq("id", win.id);
    win.status = "In Progress";
    win.started_at = now.toISOString();
  }

  const { data: aqRows } = await admin
    .from("assessment_questions")
    .select("position, questions(id, title, difficulty, statement, allowed_languages, points, sample_input, sample_output)")
    .eq("assessment_id", win.assessment_id)
    .order("position", { ascending: true });

  const questions = (aqRows ?? [])
    .map((r) => r.questions)
    .filter(Boolean);

  const { data: submissions } = await admin
    .from("submissions")
    .select("id, question_id, language, passed_tests, total_tests, test_score, ai_score, ai_feedback, final_points, verdict, execution_ms, created_at")
    .eq("window_id", win.id)
    .order("created_at", { ascending: false });

  return NextResponse.json({
    serverTime: now.toISOString(),
    window: win,
    questions,
    submissions: submissions ?? [],
  });
}
