import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET() {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("questions")
    .select("*, test_cases(*)")
    .order("created_at", { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ questions: data ?? [] });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const body = (await request.json()) as {
    title?: string;
    difficulty?: "Easy" | "Medium" | "Hard";
    statement?: string;
    allowed_languages?: string[];
    points?: number;
    sample_input?: string;
    sample_output?: string;
    test_cases?: Array<{
      stdin: string;
      expected_stdout: string;
      weight?: number;
      is_hidden?: boolean;
    }>;
  };

  if (!body.title?.trim() || !body.statement?.trim()) {
    return NextResponse.json({ error: "Title and problem statement are required." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: question, error } = await admin
    .from("questions")
    .insert({
      title: body.title.trim(),
      difficulty: body.difficulty || "Medium",
      statement: body.statement.trim(),
      allowed_languages:
        body.allowed_languages && body.allowed_languages.length > 0
          ? body.allowed_languages
          : ["C", "C++", "Python", "Java"],
      points: Math.max(1, Number(body.points) || 10),
      sample_input: body.sample_input ?? "",
      sample_output: body.sample_output ?? "",
      created_by: auth.profile.id,
    })
    .select("*")
    .single();

  if (error || !question) {
    return NextResponse.json({ error: error?.message || "Failed to create question" }, { status: 500 });
  }

  // Insert explicit test cases, or auto-create a sample test case from sample_input/sample_output
  const rawCases =
    body.test_cases && body.test_cases.length > 0
      ? body.test_cases
      : body.sample_output?.trim()
      ? [
          {
            stdin: body.sample_input ?? "",
            expected_stdout: body.sample_output ?? "",
            weight: 1,
            is_hidden: false,
          },
        ]
      : [];

  if (rawCases.length > 0) {
    await admin.from("test_cases").insert(
      rawCases.map((tc) => ({
        question_id: question.id,
        stdin: tc.stdin ?? "",
        expected_stdout: tc.expected_stdout ?? "",
        weight: Math.max(1, Number(tc.weight) || 1),
        is_hidden: Boolean(tc.is_hidden),
      }))
    );
  }

  return NextResponse.json({ question }, { status: 201 });
}
