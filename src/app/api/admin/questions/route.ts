import { adminQuestionCreateSchema, parseJsonBody } from "@/lib/validation";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const programId = new URL(request.url).searchParams.get("programId");
  const admin = createAdminClient();
  let query = admin
    .from("questions")
    .select("*, test_cases(*)")
    .order("created_at", { ascending: false });

  if (programId) {
    query = query.eq("program_id", programId);
  }

  const [{ data, error }, { data: programs }] = await Promise.all([
    query,
    admin.from("programs").select("id, name, slug"),
  ]);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const progMap = new Map(
    (programs ?? []).map((p) => [p.id, { id: p.id, name: p.name, slug: p.slug }])
  );

  const enriched = (data ?? []).map((q) => ({
    ...q,
    programs: q.program_id ? progMap.get(q.program_id) ?? null : null,
  }));

  return NextResponse.json({ questions: enriched });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const parsed = await parseJsonBody(request, adminQuestionCreateSchema);
  if (parsed.error) return parsed.error;
  const body = parsed.data;

  const admin = createAdminClient();
  let programId = body.program_id;
  if (!programId) {
    const { data: firstProg } = await admin
      .from("programs")
      .select("id")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    programId = firstProg?.id;
  }

  if (!programId) {
    return NextResponse.json({ error: "Program is required." }, { status: 400 });
  }

  const { data: question, error } = await admin
    .from("questions")
    .insert({
      program_id: programId,
      title: body.title.trim(),
      difficulty: body.difficulty || "Medium",
      statement: body.statement.trim(),
      allowed_languages:
        body.allowed_languages && body.allowed_languages.length > 0
          ? body.allowed_languages
          : ["All"],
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
