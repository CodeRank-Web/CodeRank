import { NextResponse } from "next/server";
import { requireApprovedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { gradeSubmission } from "@/lib/compiler";
import { recalculateCandidateRank } from "@/lib/ranking";
import type { DraftEntry } from "@/lib/types";

export async function POST(
  _request: Request,
  context: { params: Promise<{ windowId: string }> }
) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;

  const { windowId } = await context.params;
  const admin = createAdminClient();

  const { data: win } = await admin
    .from("candidate_windows")
    .select("*")
    .eq("id", windowId)
    .eq("user_id", auth.profile.id)
    .single();

  if (!win) return NextResponse.json({ error: "Window not found." }, { status: 404 });
  if (win.status === "Submitted") {
    return NextResponse.json({ ok: true, alreadySubmitted: true });
  }

  // Auto-grade any autosaved drafts that have no submission yet
  const { data: existingSubs } = await admin
    .from("submissions")
    .select("question_id")
    .eq("window_id", win.id);

  const submittedQuestionIds = new Set((existingSubs ?? []).map((s) => s.question_id));
  const drafts = (win.drafts || {}) as Record<string, DraftEntry>;

  for (const [questionId, draft] of Object.entries(drafts)) {
    if (submittedQuestionIds.has(questionId) || !draft?.code?.trim()) continue;
    try {
      const [{ data: q }, { data: tcs }] = await Promise.all([
        admin.from("questions").select("id, points").eq("id", questionId).single(),
        admin
          .from("test_cases")
          .select("id, stdin, expected_stdout, weight, is_hidden")
          .eq("question_id", questionId),
      ]);
      if (!q || !tcs || tcs.length === 0) continue;

      const graded = await gradeSubmission({
        language: draft.language || "Python",
        code: draft.code,
        testCases: tcs,
      });
      const finalPoints = Math.round(((q.points * graded.testScore) / 100) * 100) / 100;

      await admin.from("submissions").insert({
        window_id: win.id,
        user_id: auth.profile.id,
        assessment_id: win.assessment_id,
        question_id: q.id,
        language: draft.language || "Python",
        source_code: draft.code,
        passed_tests: graded.passedCount,
        total_tests: graded.totalCount,
        test_score: graded.testScore,
        final_points: finalPoints,
        verdict: graded.overallVerdict,
        execution_ms: graded.executionMs,
      });
    } catch {
      // Continue finalizing window even if an individual draft fails to execute
    }
  }

  await admin
    .from("candidate_windows")
    .update({
      status: "Submitted",
      submitted_at: new Date().toISOString(),
    })
    .eq("id", win.id);

  await recalculateCandidateRank(auth.profile.id);
  return NextResponse.json({ ok: true });
}
