import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

function normalizeDifficulty(raw?: string): "Easy" | "Medium" | "Hard" {
  const v = (raw || "").trim().toLowerCase();
  if (v === "easy") return "Easy";
  if (v === "hard") return "Hard";
  return "Medium";
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const body = (await request.json()) as {
    title?: string;
    difficulty?: string;
    statement?: string;
    points?: number;
    sample_input?: string;
    sample_output?: string;
    allowed_languages?: string[];
    test_cases?: Array<{
      stdin: string;
      expected_stdout: string;
      weight?: number;
      is_hidden?: boolean;
    }>;
  };

  const title = body.title?.trim();
  if (!title) {
    return NextResponse.json({ error: "Question title is required." }, { status: 400 });
  }

  const difficulty = normalizeDifficulty(body.difficulty);
  const defaultPts = difficulty === "Easy" ? 5 : difficulty === "Hard" ? 15 : 10;
  const points =
    typeof body.points === "number" && Number.isFinite(body.points) && body.points > 0
      ? Math.round(body.points)
      : defaultPts;

  const admin = createAdminClient();
  const { data: updated, error: updErr } = await admin
    .from("questions")
    .update({
      title,
      difficulty,
      statement: body.statement ?? "",
      points,
      sample_input: body.sample_input ?? "",
      sample_output: body.sample_output ?? "",
      allowed_languages:
        Array.isArray(body.allowed_languages) && body.allowed_languages.length > 0
          ? body.allowed_languages
          : ["All"],
    })
    .eq("id", id)
    .select("*")
    .single();

  if (updErr) {
    return NextResponse.json({ error: updErr.message }, { status: 500 });
  }

  if (Array.isArray(body.test_cases)) {
    const cleaned = body.test_cases.filter(
      (tc) => tc.stdin.trim().length > 0 || tc.expected_stdout.trim().length > 0
    );
    await admin.from("test_cases").delete().eq("question_id", id);
    if (cleaned.length > 0) {
      const { error: tcErr } = await admin.from("test_cases").insert(
        cleaned.map((tc) => ({
          question_id: id,
          stdin: tc.stdin,
          expected_stdout: tc.expected_stdout,
          weight: Number(tc.weight) > 0 ? Number(tc.weight) : 1,
          is_hidden: tc.is_hidden !== false,
        }))
      );
      if (tcErr) {
        return NextResponse.json(
          { error: `Question updated, but test cases failed: ${tcErr.message}` },
          { status: 500 }
        );
      }
    }
  }

  return NextResponse.json({ question: updated });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const admin = createAdminClient();
  const { error } = await admin.from("questions").delete().eq("id", id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
