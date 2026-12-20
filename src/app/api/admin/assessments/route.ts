import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const programId = new URL(request.url).searchParams.get("programId");
  const admin = createAdminClient();

  let aQuery = admin
    .from("assessments")
    .select("*")
    .order("created_at", { ascending: false });

  if (programId) {
    aQuery = aQuery.eq("program_id", programId);
  }

  const [{ data: assessments, error }, { data: programs }, { data: aqs }, { data: windows }] =
    await Promise.all([
      aQuery,
      admin.from("programs").select("id, name, slug"),
      admin.from("assessment_questions").select("assessment_id, question_id"),
      admin.from("candidate_windows").select("assessment_id"),
    ]);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const progMap = new Map(
    (programs ?? []).map((p) => [p.id, { id: p.id, name: p.name, slug: p.slug }])
  );

  const qMap = new Map<string, string[]>();
  for (const row of aqs ?? []) {
    const arr = qMap.get(row.assessment_id) ?? [];
    arr.push(row.question_id);
    qMap.set(row.assessment_id, arr);
  }

  const wMap = new Map<string, number>();
  for (const row of windows ?? []) {
    wMap.set(row.assessment_id, (wMap.get(row.assessment_id) ?? 0) + 1);
  }

  const enriched = (assessments ?? []).map((a) => ({
    ...a,
    programs: a.program_id ? progMap.get(a.program_id) ?? null : null,
    question_ids: qMap.get(a.id) ?? [],
    question_count: (qMap.get(a.id) ?? []).length,
    assigned_count: wMap.get(a.id) ?? 0,
  }));

  return NextResponse.json({ assessments: enriched });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const body = (await request.json()) as {
    program_id?: string;
    name?: string;
    description?: string;
    duration_minutes?: number;
    status?: "Draft" | "Upcoming" | "Live" | "Completed";
    question_ids?: string[];
    assign_mode?: "none" | "all_approved" | "single";
    candidate_id?: string;
    starts_at?: string;
    ends_at?: string;
  };

  if (!body.name?.trim()) {
    return NextResponse.json({ error: "Assessment name is required." }, { status: 400 });
  }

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

  if (body.question_ids && body.question_ids.length > 0) {
    const { data: qRows } = await admin
      .from("questions")
      .select("id, program_id")
      .in("id", body.question_ids);
    const mismatch = (qRows ?? []).some((q) => q.program_id !== programId);
    if (mismatch) {
      return NextResponse.json(
        { error: "All selected questions must belong to the same program." },
        { status: 400 }
      );
    }
  }

  const { data: assessment, error } = await admin
    .from("assessments")
    .insert({
      program_id: programId,
      name: body.name.trim(),
      description: body.description?.trim() ?? "",
      duration_minutes: Math.max(5, Number(body.duration_minutes) || 60),
      status: body.status || "Live",
      created_by: auth.profile.id,
    })
    .select("*")
    .single();

  if (error || !assessment) {
    return NextResponse.json({ error: error?.message || "Failed to create assessment" }, { status: 500 });
  }

  if (body.question_ids && body.question_ids.length > 0) {
    await admin.from("assessment_questions").insert(
      body.question_ids.map((qid, idx) => ({
        assessment_id: assessment.id,
        question_id: qid,
        position: idx,
      }))
    );
  }

  if (body.assign_mode && body.assign_mode !== "none" && body.starts_at && body.ends_at) {
    const start = new Date(body.starts_at);
    const end = new Date(body.ends_at);
    if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime()) && end > start) {
      let targetUserIds: string[] = [];
      if (body.assign_mode === "all_approved") {
        const { data: approved } = await admin
          .from("profiles")
          .select("id")
          .eq("status", "approved")
          .eq("role", "candidate")
          .eq("program_id", programId);
        targetUserIds = (approved ?? []).map((u) => u.id);
      } else if (body.assign_mode === "single" && body.candidate_id) {
        const { data: cand } = await admin
          .from("profiles")
          .select("id, program_id, role")
          .eq("id", body.candidate_id)
          .maybeSingle();
        if (cand && (cand.role !== "candidate" || cand.program_id === programId)) {
          targetUserIds = [cand.id];
        }
      }

      if (targetUserIds.length > 0) {
        await admin.from("candidate_windows").upsert(
          targetUserIds.map((uid) => ({
            user_id: uid,
            assessment_id: assessment.id,
            starts_at: start.toISOString(),
            ends_at: end.toISOString(),
            status: "Scheduled",
          })),
          { onConflict: "user_id,assessment_id" }
        );
      }
    }
  }

  return NextResponse.json({ assessment }, { status: 201 });
}
