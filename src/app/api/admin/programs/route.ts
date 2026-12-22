import { adminProgramCreateSchema, parseJsonBody } from "@/lib/validation";
import { NextResponse } from "next/server";
import { requireAdmin, requireSuperAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || `program-${Date.now()}`
  );
}

export async function GET() {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const admin = createAdminClient();
  const [{ data: programs, error }, { data: profiles }, { data: questions }, { data: tasks }] =
    await Promise.all([
      admin.from("programs").select("*").order("created_at", { ascending: true }),
      admin.from("profiles").select("program_id, role, status"),
      admin.from("questions").select("program_id"),
      admin.from("program_tasks").select("program_id"),
    ]);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const candCounts = new Map<string, number>();
  for (const p of profiles ?? []) {
    if (p.role === "candidate" && p.status === "approved" && p.program_id) {
      candCounts.set(p.program_id, (candCounts.get(p.program_id) ?? 0) + 1);
    }
  }

  const qCounts = new Map<string, number>();
  for (const q of questions ?? []) {
    if (q.program_id) qCounts.set(q.program_id, (qCounts.get(q.program_id) ?? 0) + 1);
  }

  const tCounts = new Map<string, number>();
  for (const t of tasks ?? []) {
    if (t.program_id) tCounts.set(t.program_id, (tCounts.get(t.program_id) ?? 0) + 1);
  }

  const enriched = (programs ?? []).map((prog) => ({
    ...prog,
    candidate_count: candCounts.get(prog.id) ?? 0,
    question_count: qCounts.get(prog.id) ?? 0,
    task_count: tCounts.get(prog.id) ?? 0,
  }));

  return NextResponse.json({ programs: enriched });
}

export async function POST(request: Request) {
  const auth = await requireSuperAdmin();
  if (auth.error) return auth.error;

  const parsed = await parseJsonBody(request, adminProgramCreateSchema);
  if (parsed.error) return parsed.error;
  const body = parsed.data;
  const name = body.name;

  const admin = createAdminClient();
  const slug = slugify(name);

  const { data, error } = await admin
    .from("programs")
    .insert({
      name,
      slug,
      description: body.description?.trim() ?? "",
      created_by: auth.profile.id,
    })
    .select("*")
    .single();

  if (error) {
    const status = error.code === "23505" ? 409 : 500;
    return NextResponse.json(
      { error: status === 409 ? "A program with that name already exists." : error.message },
      { status }
    );
  }

  return NextResponse.json({ program: data }, { status: 201 });
}
