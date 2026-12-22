"use client";

import { useState, useEffect } from "react";
import { useRoomContext } from "@livekit/components-react";
import { RoomEvent } from "livekit-client";

const IDLE_WARN_SECONDS = 8 * 60; // 8 minutes alone -> show warning
const IDLE_DISCONNECT_SECONDS = 10 * 60; // 10 minutes alone -> auto-disconnect

export function IdleRoomGuard() {
  const room = useRoomContext();
  const [remoteCount, setRemoteCount] = useState<number>(() => room.remoteParticipants.size);
  const [soloSeconds, setSoloSeconds] = useState<number>(0);

  useEffect(() => {
    const syncCount = () => {
      const count = room.remoteParticipants.size;
      setRemoteCount(count);
      if (count > 0) setSoloSeconds(0);
    };

    syncCount();
    room.on(RoomEvent.ParticipantConnected, syncCount);
    room.on(RoomEvent.ParticipantDisconnected, syncCount);
    return () => {
      room.off(RoomEvent.ParticipantConnected, syncCount);
      room.off(RoomEvent.ParticipantDisconnected, syncCount);
    };
  }, [room]);

  useEffect(() => {
    if (remoteCount > 0) return;
    const timer = setInterval(() => {
      setSoloSeconds((prev) => {
        const next = prev + 1;
        if (next >= IDLE_DISCONNECT_SECONDS) {
          room.disconnect();
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [remoteCount, room]);

  if (remoteCount > 0 || soloSeconds < IDLE_WARN_SECONDS) return null;

  const remaining = Math.max(0, IDLE_DISCONNECT_SECONDS - soloSeconds);
  const mins = Math.floor(remaining / 60);
  const secs = String(remaining % 60).padStart(2, "0");

  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        padding: "10px 14px",
        margin: "0 0 10px 0",
        background: "rgba(245, 158, 11, 0.14)",
        border: "1px solid rgba(245, 158, 11, 0.45)",
        borderRadius: 10,
        fontSize: 13,
      }}
    >
      <span>
        ⏱ You&apos;ve been alone in this room for {Math.floor(soloSeconds / 60)}m. Auto-disconnecting in{" "}
        <strong>
          {mins}:{secs}
        </strong>{" "}
        to conserve free LiveKit minutes.
      </span>
      <div className="actions">
        <button className="btn secondary small" onClick={() => setSoloSeconds(0)}>
          Stay connected
        </button>
        <button className="btn danger small" onClick={() => room.disconnect()}>
          Leave now
        </button>
      </div>
    </div>
  );
}
