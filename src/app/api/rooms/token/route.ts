import { parseJsonBody, roomTokenSchema } from "@/lib/validation";
import { NextResponse } from "next/server";
import { AccessToken } from "livekit-server-sdk";
import { isAdminRole, requireApprovedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;

  const url = process.env.LIVEKIT_URL?.trim();
  const apiKey = process.env.LIVEKIT_API_KEY?.trim();
  const apiSecret = process.env.LIVEKIT_API_SECRET?.trim();

  if (!url || !apiKey || !apiSecret) {
    return NextResponse.json(
      { error: "LiveKit Cloud environment variables are not configured on the server." },
      { status: 500 }
    );
  }

  const parsed = await parseJsonBody(request, roomTokenSchema);
  if (parsed.error) return parsed.error;
  const body = parsed.data;

  const isAdmin = isAdminRole(auth.profile.role);
  const admin = createAdminClient();

  let roomName = "";
  let roomLabel = "Program Live Room";

  if (body.roomKind === "review") {
    const cleanSlug = (body.roomSlug || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]/g, "")
      .slice(0, 48);
    if (!cleanSlug) {
      return NextResponse.json(
        { error: "Select or enter an invited review room code." },
        { status: 400 }
      );
    }

    const { data: reviewRoom, error: roomErr } = await admin
      .from("review_rooms")
      .select("id, slug, title, status, expires_at")
      .eq("slug", cleanSlug)
      .maybeSingle();

    if (roomErr) {
      return NextResponse.json(
        { error: "Failed to verify review room authorization." },
        { status: 500 }
      );
    }

    if (
      !reviewRoom ||
      reviewRoom.status !== "active" ||
      new Date(reviewRoom.expires_at).getTime() <= Date.now()
    ) {
      return NextResponse.json(
        { error: "Review room not found or has ended." },
        { status: 404 }
      );
    }

    if (!isAdmin) {
      const { data: membership, error: memErr } = await admin
        .from("review_room_participants")
        .select("user_id")
        .eq("room_id", reviewRoom.id)
        .eq("user_id", auth.profile.id)
        .maybeSingle();

      if (memErr) {
        return NextResponse.json(
          { error: "Failed to verify review room invitation." },
          { status: 500 }
        );
      }

      if (!membership) {
        return NextResponse.json(
          { error: "You are not invited to this private review room." },
          { status: 403 }
        );
      }
    }

    roomName = `review-${reviewRoom.id}`;
    roomLabel = `${reviewRoom.title || "Screen Review"} · ${reviewRoom.slug}`;
  } else {
    const targetProgramId = isAdmin
      ? body.programId?.trim() || ""
      : auth.profile.program_id || "";

    if (!targetProgramId && !isAdmin) {
      return NextResponse.json(
        { error: "You are not assigned to a program yet. Contact an administrator." },
        { status: 403 }
      );
    }

    if (targetProgramId) {
      let prog =
        auth.profile.programs && auth.profile.programs.id === targetProgramId
          ? auth.profile.programs
          : null;

      if (!prog) {
        const { data } = await admin
          .from("programs")
          .select("id, name, slug")
          .eq("id", targetProgramId)
          .maybeSingle();
        prog = data ?? null;
      }

      if (!prog) {
        return NextResponse.json({ error: "Program not found." }, { status: 404 });
      }
      roomName = `program-${prog.id}`;
      roomLabel = `${prog.name} — Live Room`;
    } else {
      roomName = "program-all-admins";
      roomLabel = "All Programs — Admin Lounge";
    }
  }

  const token = new AccessToken(apiKey, apiSecret, {
    identity: auth.profile.id,
    name: auth.profile.full_name,
    ttl: "4h",
    metadata: JSON.stringify({
      role: auth.profile.role,
      email: auth.profile.email,
      rankTitle: auth.profile.rank_title,
    }),
  });

  token.addGrant({
    roomJoin: true,
    room: roomName,
    canPublish: true,
    canPublishData: true,
    canSubscribe: true,
  });

  const jwt = await token.toJwt();

  return NextResponse.json({
    token: jwt,
    url,
    roomName,
    roomLabel,
    participantName: auth.profile.full_name,
    role: auth.profile.role,
  });
}
