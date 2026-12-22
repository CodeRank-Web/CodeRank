import { NextResponse } from "next/server";
import { isAdminRole, requireApprovedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit, sanitizePlainText } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ChatMessageRow {
  id: string;
  program_id: string;
  sender_id: string;
  sender_name: string;
  sender_role: string;
  body: string;
  created_at: string;
}

const CHAT_SELECT =
  "id, program_id, sender_id, sender_name, sender_role, body, created_at";

export async function GET(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;

  const isAdmin = isAdminRole(auth.profile.role);
  const { searchParams } = new URL(request.url);
  const requestedProgramId = searchParams.get("programId")?.trim() || "";
  const afterRaw = searchParams.get("after")?.trim() || "";
  const hasValidAfter = afterRaw.length > 0 && !Number.isNaN(Date.parse(afterRaw));

  const admin = createAdminClient();
  let targetProgramId = isAdmin ? requestedProgramId : auth.profile.program_id || "";

  if (!targetProgramId && !isAdmin) {
    return NextResponse.json(
      { error: "You are not assigned to a program yet. Contact an administrator." },
      { status: 403 }
    );
  }

  // Fast incremental sync path: skips programs table query and fetches only new rows
  if (hasValidAfter && targetProgramId) {
    const { data: newRows, error: incErr } = await admin
      .from("program_chat_messages")
      .select(CHAT_SELECT)
      .eq("program_id", targetProgramId)
      .gte("created_at", afterRaw)
      .order("created_at", { ascending: true })
      .limit(100);

    if (incErr) {
      return NextResponse.json(
        { error: `Could not sync chat messages: ${incErr.message}` },
        { status: 500 }
      );
    }

    return NextResponse.json({
      incremental: true,
      programId: targetProgramId,
      messages: (newRows ?? []) as ChatMessageRow[],
    });
  }

  if (!targetProgramId && isAdmin) {
    const { data: firstProg } = await admin
      .from("programs")
      .select("id")
      .order("name", { ascending: true })
      .limit(1)
      .maybeSingle();
    targetProgramId = firstProg?.id || "";
  }

  if (!targetProgramId) {
    return NextResponse.json({
      programId: "",
      programName: "No programs yet",
      currentUserId: auth.profile.id,
      currentUserRole: auth.profile.role,
      messages: [],
    });
  }

  const [{ data: prog }, { data: rows, error: msgErr }] = await Promise.all([
    admin.from("programs").select("id, name").eq("id", targetProgramId).maybeSingle(),
    admin
      .from("program_chat_messages")
      .select(CHAT_SELECT)
      .eq("program_id", targetProgramId)
      .order("created_at", { ascending: false })
      .limit(80),
  ]);

  if (!prog) {
    return NextResponse.json({ error: "Program not found." }, { status: 404 });
  }
  if (msgErr) {
    return NextResponse.json(
      {
        error: `Could not load chat messages: ${msgErr.message}. Run supabase_program_chat.sql first.`,
      },
      { status: 500 }
    );
  }

  const messages = ((rows ?? []) as ChatMessageRow[]).reverse();

  return NextResponse.json({
    programId: prog.id,
    programName: prog.name,
    currentUserId: auth.profile.id,
    currentUserRole: auth.profile.role,
    messages,
  });
}

export async function POST(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;

  const rl = await checkRateLimit(`chat:${auth.profile.id}`, 5, 10_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `You are sending messages too fast. Wait ${rl.retryAfterSec}s.` },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  let payload: { programId?: string; body?: string } = {};
  try {
    payload = (await request.json()) as typeof payload;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const rawBody = typeof payload.body === "string" ? payload.body : "";
  const text = sanitizePlainText(rawBody, 2005);
  if (!text) {
    return NextResponse.json({ error: "Message cannot be empty." }, { status: 400 });
  }
  if (text.length > 2000) {
    return NextResponse.json({ error: "Message cannot exceed 2000 characters." }, { status: 400 });
  }

  const isAdmin = isAdminRole(auth.profile.role);
  const targetProgramId = isAdmin
    ? payload.programId?.trim() || ""
    : auth.profile.program_id || "";

  if (!targetProgramId) {
    return NextResponse.json(
      { error: "Select a valid program to send a message." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const senderName =
    auth.profile.full_name?.trim() || auth.profile.email?.trim() || "Member";

  // Direct insert: avoids extra programs SELECT round-trip; FK violation returns 404
  const { data: inserted, error } = await admin
    .from("program_chat_messages")
    .insert({
      program_id: targetProgramId,
      sender_id: auth.profile.id,
      sender_name: senderName,
      sender_role: auth.profile.role || "candidate",
      body: text,
    })
    .select(CHAT_SELECT)
    .single();

  if (error) {
    if (error.code === "23503") {
      return NextResponse.json({ error: "Program not found." }, { status: 404 });
    }
    return NextResponse.json(
      { error: error.message || "Failed to send message." },
      { status: 500 }
    );
  }

  if (!inserted) {
    return NextResponse.json({ error: "Failed to send message." }, { status: 500 });
  }

  return NextResponse.json({ message: inserted });
}

export async function DELETE(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const messageId = searchParams.get("messageId")?.trim() || "";
  if (!messageId) {
    return NextResponse.json({ error: "messageId is required." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: existing } = await admin
    .from("program_chat_messages")
    .select("id, sender_id")
    .eq("id", messageId)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "Message not found." }, { status: 404 });
  }

  const isAdmin = isAdminRole(auth.profile.role);
  if (!isAdmin && existing.sender_id !== auth.profile.id) {
    return NextResponse.json({ error: "You can only delete your own messages." }, { status: 403 });
  }

  const { error } = await admin.from("program_chat_messages").delete().eq("id", messageId);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true, messageId });
}
