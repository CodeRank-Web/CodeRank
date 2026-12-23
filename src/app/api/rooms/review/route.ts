import crypto from "crypto";
import { NextResponse } from "next/server";
import { RoomServiceClient } from "livekit-server-sdk";
import { isAdminRole, requireAdmin, requireApprovedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  createReviewRoomSchema,
  parseJsonBody,
  updateReviewRoomSchema,
} from "@/lib/validation";

export const runtime = "nodejs";

function getLiveKitRoomService(): RoomServiceClient | null {
  const rawUrl = process.env.LIVEKIT_URL?.trim();
  const apiKey = process.env.LIVEKIT_API_KEY?.trim();
  const apiSecret = process.env.LIVEKIT_API_SECRET?.trim();
  if (!rawUrl || !apiKey || !apiSecret) return null;
  const httpUrl = rawUrl
    .replace(/^wss:\/\//i, "https://")
    .replace(/^ws:\/\//i, "http://");
  return new RoomServiceClient(httpUrl, apiKey, apiSecret);
}

function isLiveKitNotFoundError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /not found|does not exist|404/i.test(msg);
}


export async function GET(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;

  const isAdmin = isAdminRole(auth.profile.role);
  const admin = createAdminClient();
  const { searchParams } = new URL(request.url);
  const programId = searchParams.get("programId")?.trim() || "";
  const nowIso = new Date().toISOString();

  if (isAdmin) {
    let roomsQuery = admin
      .from("review_rooms")
      .select("id, slug, title, program_id, status, expires_at, created_at, created_by")
      .eq("status", "active")
      .gt("expires_at", nowIso)
      .order("created_at", { ascending: false })
      .limit(50);

    if (programId) {
      roomsQuery = roomsQuery.or(`program_id.eq.${programId},program_id.is.null`);
    }

    let candQuery = admin
      .from("profiles")
      .select("id, full_name, email, program_id, role")
      .eq("status", "approved")
      .eq("role", "candidate")
      .order("full_name", { ascending: true })
      .limit(200);

    if (programId) {
      candQuery = candQuery.eq("program_id", programId);
    }

    const [{ data: rooms, error: rErr }, { data: candidates }] = await Promise.all([
      roomsQuery,
      candQuery,
    ]);

    if (rErr) {
      return NextResponse.json({ error: rErr.message }, { status: 500 });
    }

    const roomIds = (rooms ?? []).map((r) => r.id);
    const participantsByRoom = new Map<string, Array<{ id: string; full_name: string; email: string }>>();

    if (roomIds.length > 0) {
      const { data: partRows } = await admin
        .from("review_room_participants")
        .select("room_id, user_id")
        .in("room_id", roomIds);

      const userIds = Array.from(new Set((partRows ?? []).map((p) => p.user_id)));
      const profileMap = new Map<string, { id: string; full_name: string; email: string }>();
      if (userIds.length > 0) {
        const { data: profs } = await admin
          .from("profiles")
          .select("id, full_name, email")
          .in("id", userIds);
        for (const p of profs ?? []) {
          profileMap.set(p.id, p);
        }
      }

      for (const row of partRows ?? []) {
        const prof = profileMap.get(row.user_id);
        if (!prof) continue;
        const list = participantsByRoom.get(row.room_id) ?? [];
        list.push(prof);
        participantsByRoom.set(row.room_id, list);
      }
    }

    return NextResponse.json({
      rooms: (rooms ?? []).map((r) => ({
        ...r,
        participants: participantsByRoom.get(r.id) ?? [],
      })),
      candidates: candidates ?? [],
    });
  }

  // Candidate: return only active, non-expired rooms they are explicitly invited to
  const { data: invites, error: invErr } = await admin
    .from("review_room_participants")
    .select("room_id")
    .eq("user_id", auth.profile.id);

  if (invErr) {
    return NextResponse.json({ error: invErr.message }, { status: 500 });
  }

  const invitedIds = (invites ?? []).map((i) => i.room_id);
  if (invitedIds.length === 0) {
    return NextResponse.json({ rooms: [] });
  }

  const { data: rooms, error: rErr } = await admin
    .from("review_rooms")
    .select("id, slug, title, program_id, status, expires_at, created_at")
    .in("id", invitedIds)
    .eq("status", "active")
    .gt("expires_at", nowIso)
    .order("created_at", { ascending: false });

  if (rErr) {
    return NextResponse.json({ error: rErr.message }, { status: 500 });
  }

  return NextResponse.json({ rooms: rooms ?? [] });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const parsed = await parseJsonBody(request, createReviewRoomSchema);
  if (parsed.error) return parsed.error;
  const body = parsed.data;

  const admin = createAdminClient();
  const uniqueIds = Array.from(new Set(body.participantIds));

  // Verify all invited users exist and are approved
  const { data: validUsers, error: uErr } = await admin
    .from("profiles")
    .select("id, full_name, email, program_id, status")
    .in("id", uniqueIds)
    .eq("status", "approved");

  if (uErr) {
    return NextResponse.json({ error: uErr.message }, { status: 500 });
  }
  if (!validUsers || validUsers.length === 0) {
    return NextResponse.json(
      { error: "No approved participants matched the selected IDs." },
      { status: 400 }
    );
  }

  const slug = `rev-${crypto.randomBytes(6).toString("hex")}`;
  const hours = body.expiresInHours ?? 12;
  const expiresAt = new Date(Date.now() + hours * 3600_000).toISOString();

  const { data: room, error: createErr } = await admin
    .from("review_rooms")
    .insert({
      program_id: body.programId || null,
      slug,
      title: body.title || "1-on-1 Screen Review",
      created_by: auth.profile.id,
      status: "active",
      expires_at: expiresAt,
    })
    .select("id, slug, title, program_id, status, expires_at, created_at")
    .single();

  if (createErr || !room) {
    return NextResponse.json(
      { error: createErr?.message || "Failed to create review room." },
      { status: 500 }
    );
  }

  const { error: partErr } = await admin.from("review_room_participants").insert(
    validUsers.map((u) => ({
      room_id: room.id,
      user_id: u.id,
      invited_by: auth.profile.id,
    }))
  );

  if (partErr) {
    await admin.from("review_rooms").delete().eq("id", room.id);
    return NextResponse.json({ error: partErr.message }, { status: 500 });
  }

  return NextResponse.json(
    {
      room: {
        ...room,
        participants: validUsers.map((u) => ({
          id: u.id,
          full_name: u.full_name,
          email: u.email,
        })),
      },
    },
    { status: 201 }
  );
}

export async function PATCH(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const parsed = await parseJsonBody(request, updateReviewRoomSchema);
  if (parsed.error) return parsed.error;
  const body = parsed.data;

  const admin = createAdminClient();
  const livekitRoomName = `review-${body.roomId}`;
  const roomService = getLiveKitRoomService();

  if (body.status) {
    const { error } = await admin
      .from("review_rooms")
      .update({ status: body.status })
      .eq("id", body.roomId);
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (body.status === "ended" && roomService) {
      try {
        await roomService.deleteRoom(livekitRoomName);
      } catch (err) {
        if (!isLiveKitNotFoundError(err)) {
          console.error("[review-room] LiveKit deleteRoom failed:", err);
        }
      }
    }
  }

  if (body.addParticipantIds && body.addParticipantIds.length > 0) {
    const rows = Array.from(new Set(body.addParticipantIds)).map((userId) => ({
      room_id: body.roomId,
      user_id: userId,
      invited_by: auth.profile.id,
    }));
    const { error } = await admin
      .from("review_room_participants")
      .upsert(rows, { onConflict: "room_id,user_id" });
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }

  if (body.removeParticipantId) {
    const { error } = await admin
      .from("review_room_participants")
      .delete()
      .eq("room_id", body.roomId)
      .eq("user_id", body.removeParticipantId);
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (roomService) {
      try {
        await roomService.removeParticipant(livekitRoomName, body.removeParticipantId);
      } catch (err) {
        if (!isLiveKitNotFoundError(err)) {
          console.error("[review-room] LiveKit removeParticipant failed:", err);
        }
      }
    }
  }

  return NextResponse.json({ ok: true });
}
