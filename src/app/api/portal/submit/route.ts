import { NextResponse } from "next/server";
import { requireApprovedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { gradeSubmission } from "@/lib/compiler";
import { reviewCodeWithGemini } from "@/lib/ai-review";
import { recalculateCandidateRank } from "@/lib/ranking";

export async function POST(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;

  const body = (await request.json()) as {
    window_id?: string;
    question_id?: string;
    language?: string;
    code?: string;
  };

  if (!body.window_id || !body.question_id || !body.language || !body.code?.trim()) {
    return NextResponse.json({ error: "Missing required submission fields." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: win } = await admin
    .from("candidate_windows")
    .select("*")
    .eq("id", body.window_id)
    .eq("user_id", auth.profile.id)
    .single();

  if (!win) return NextResponse.json({ error: "Assessment window not found." }, { status: 404 });

  const now = new Date();
  const startsAt = new Date(win.starts_at);
  const deadlineWithGrace = new Date(new Date(win.ends_at).getTime() + 15_000);

  if (win.status === "Submitted") {
    return NextResponse.json({ error: "Assessment has already been finalized." }, { status: 403 });
  }
  if (now < startsAt || now > deadlineWithGrace) {
    return NextResponse.json({ error: "Submission rejected: outside assigned time window." }, { status: 403 });
  }

  const [{ data: question }, { data: testCases }, { data: settings }] = await Promise.all([
    admin.from("questions").select("*").eq("id", body.question_id).single(),
    admin
      .from("test_cases")
      .select("id, stdin, expected_stdout, weight, is_hidden")
      .eq("question_id", body.question_id)
      .order("is_hidden", { ascending: true }),
    admin.from("platform_settings").select("*").eq("id", 1).single(),
  ]);

  if (!question) return NextResponse.json({ error: "Question not found." }, { status: 404 });

  try {
    const graded = await gradeSubmission({
      language: body.language,
      code: body.code,
      testCases: testCases ?? [],
    });

    let aiScore: number | null = null;
    let aiFeedback: string | null = null;

    if (settings?.evaluation_mode === "tests_and_ai" && process.env.GEMINI_API_KEY) {
      const review = await reviewCodeWithGemini({
        questionTitle: question.title,
        statement: question.statement,
        language: body.language,
        sourceCode: body.code,
        passedTests: graded.passedCount,
        totalTests: graded.totalCount,
      });
      if (review) {
        aiScore = review.score;
        aiFeedback = review.feedback;
      }
    }

    // Weighted policy: 85% test correctness + 15% AI quality (when enabled), else 100% test correctness
    const compositePct =
      aiScore !== null ? graded.testScore * 0.85 + aiScore * 0.15 : graded.testScore;
    const finalPoints = Math.round((question.points * compositePct) / 100 * 100) / 100;

    const { data: submission, error: saveError } = await admin
      .from("submissions")
      .insert({
        window_id: win.id,
        user_id: auth.profile.id,
        assessment_id: win.assessment_id,
        question_id: question.id,
        language: body.language,
        source_code: body.code,
        passed_tests: graded.passedCount,
        total_tests: graded.totalCount,
        test_score: graded.testScore,
        ai_score: aiScore,
        ai_feedback: aiFeedback,
        final_points: finalPoints,
        verdict: graded.overallVerdict,
        execution_ms: graded.executionMs,
      })
      .select("*")
      .single();

    if (saveError) {
      return NextResponse.json({ error: saveError.message }, { status: 500 });
    }

    await recalculateCandidateRank(auth.profile.id);

    return NextResponse.json({
      submission,
      testResults: graded.results,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Grading failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
