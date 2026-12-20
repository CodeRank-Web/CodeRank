import { NextResponse } from "next/server";
import { requireApprovedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST(
  request: Request,
  context: { params: Promise<{ windowId: string }> }
) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;

  const { windowId } = await context.params;
  const body = (await request.json()) as {
    question_id?: string;
    language?: string;
    code?: string;
  };

  if (!body.question_id || typeof body.code !== "string") {
    return NextResponse.json({ error: "Invalid draft payload." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: win } = await admin
    .from("candidate_windows")
    .select("id, ends_at, status, drafts")
    .eq("id", windowId)
    .eq("user_id", auth.profile.id)
    .single();

  if (!win) return NextResponse.json({ error: "Window not found." }, { status: 404 });

  const now = new Date();
  const deadlineWithGrace = new Date(new Date(win.ends_at).getTime() + 15_000);
  if (win.status === "Submitted" || now > deadlineWithGrace) {
    return NextResponse.json({ error: "Window is closed." }, { status: 403 });
  }

  const nextDrafts = {
    ...(win.drafts || {}),
    [body.question_id]: {
      language: body.language || "Python",
      code: body.code.slice(0, 100_000),
      updatedAt: now.toISOString(),
    },
  };

  await admin
    .from("candidate_windows")
    .update({ drafts: nextDrafts })
    .eq("id", win.id);

  return NextResponse.json({ ok: true, savedAt: now.toISOString() });
}
