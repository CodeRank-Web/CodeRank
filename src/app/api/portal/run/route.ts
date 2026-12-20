import { NextResponse } from "next/server";
import { requireApprovedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { runCodeSync } from "@/lib/compiler";

export async function POST(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;

  const body = (await request.json()) as {
    window_id?: string;
    question_id?: string;
    language?: string;
    code?: string;
    custom_input?: string;
  };

  if (!body.window_id || !body.question_id || !body.language || !body.code) {
    return NextResponse.json({ error: "Missing required fields." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: win } = await admin
    .from("candidate_windows")
    .select("id, starts_at, ends_at, status")
    .eq("id", body.window_id)
    .eq("user_id", auth.profile.id)
    .single();

  if (!win) return NextResponse.json({ error: "Window not found." }, { status: 404 });

  const now = new Date();
  if (now < new Date(win.starts_at) || now > new Date(win.ends_at) || win.status === "Submitted") {
    return NextResponse.json({ error: "Assessment window is not currently active." }, { status: 403 });
  }

  try {
    const result = await runCodeSync({
      language: body.language,
      code: body.code,
      input: body.custom_input ?? "",
    });
    return NextResponse.json({ result });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Execution failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
