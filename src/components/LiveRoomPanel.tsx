"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { LiveKitRoom, RoomAudioRenderer } from "@livekit/components-react";
import { Room, RoomEvent, VideoPresets } from "livekit-client";
import "@livekit/components-styles";
import type { LiveRoomPanelProps, SessionState } from "./live/types";
import { MeetWorkspace } from "./live/MeetWorkspace";
import { IdleRoomGuard } from "./live/IdleRoomGuard";

export default function LiveRoomPanel({
  isAdmin,
  programs = [],
  defaultProgramId = "",
  defaultProgramName = "",
  autoJoin = false,
  initialRoomKind = "program",
  initialRoomSlug = "",
  isPopup = false,
  isDocked = false,
  onCallStateChange,
  onReturnToRoom,
}: LiveRoomPanelProps) {
  const [selectedProgramId, setSelectedProgramId] = useState(defaultProgramId);
  const [roomKind, setRoomKind] = useState<"program" | "review">(initialRoomKind);
  const [reviewCode, setReviewCode] = useState(initialRoomSlug);
  const [session, setSession] = useState<SessionState | null>(null);
  const [activeRoom, setActiveRoom] = useState<Room | undefined>(undefined);
  const [joining, setJoining] = useState(false);
  const [roomReady, setRoomReady] = useState(false);
  const [errText, setErrText] = useState<string | null>(null);
  const [poppedOutNotice, setPoppedOutNotice] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pipMinimized, setPipMinimized] = useState(false);
  const [pipPos, setPipPos] = useState<{ x: number; y: number } | null>(null);
  const pipCardRef = useRef<HTMLDivElement | null>(null);
  const pipDragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    onCallStateChange?.(Boolean(session));
  }, [session, onCallStateChange]);

  // Warn before accidentally closing/reloading the browser tab during an active call
  useEffect(() => {
    if (!session) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [session]);

  const handlePipPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    const card = pipCardRef.current;
    if (!card) return;
    const rect = card.getBoundingClientRect();
    pipDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: rect.left,
      origY: rect.top,
    };

    const onMove = (ev: PointerEvent) => {
      const drag = pipDragRef.current;
      const el = pipCardRef.current;
      if (!drag || !el) return;
      const w = el.offsetWidth || 360;
      const h = el.offsetHeight || 260;
      const maxX = Math.max(8, window.innerWidth - w - 8);
      const maxY = Math.max(8, window.innerHeight - h - 8);
      const nextX = Math.min(maxX, Math.max(8, drag.origX + (ev.clientX - drag.startX)));
      const nextY = Math.min(maxY, Math.max(8, drag.origY + (ev.clientY - drag.startY)));
      setPipPos({ x: nextX, y: nextY });
    };

    const onUp = () => {
      pipDragRef.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }, []);

  useEffect(() => {
    return () => {
      onCallStateChange?.(false);
    };
  }, [onCallStateChange]);

  useEffect(() => {
    if (!isDocked) {
      setPipMinimized(false);
    }
  }, [isDocked]);

  const roomWrapperRef = useRef<HTMLDivElement | null>(null);
  const autoJoinedRef = useRef(false);
  const prewarmedRef = useRef<{
    key: string;
    session: SessionState;
    room: Room;
    fetchedAt: number;
  } | null>(null);
  const inflightRef = useRef<{
    key: string;
    promise: Promise<{ session: SessionState; room: Room } | null>;
  } | null>(null);

  const currentRoomKey = `${roomKind}:${selectedProgramId}:${
    roomKind === "review" ? reviewCode.trim().toLowerCase() : ""
  }`;

  useEffect(() => {
    if (defaultProgramId && !session) {
      setSelectedProgramId(defaultProgramId);
    }
  }, [defaultProgramId, session]);

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFsChange);
    };
  }, []);

  const mountedRef = useRef(true);
  const activeKeyRef = useRef(currentRoomKey);

  useEffect(() => {
    activeKeyRef.current = currentRoomKey;
  }, [currentRoomKey]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const stale = prewarmedRef.current;
      if (stale) {
        prewarmedRef.current = null;
        void stale.room.disconnect().catch(() => {});
      }
    };
  }, []);

  const fetchAndPrepare = useCallback(
    async (
      targetKey: string,
      opts: { programId?: string; kind: "program" | "review"; slug?: string; silent?: boolean }
    ): Promise<{ session: SessionState; room: Room } | null> => {
      const existing = prewarmedRef.current;
      if (existing && existing.key === targetKey && Date.now() - existing.fetchedAt < 90 * 60_000) {
        return { session: existing.session, room: existing.room };
      }

      if (inflightRef.current && inflightRef.current.key === targetKey) {
        return inflightRef.current.promise;
      }

      const promise = (async () => {
        try {
          const res = await fetch("/api/rooms/token", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              programId: opts.programId || undefined,
              roomKind: opts.kind,
              roomSlug: opts.kind === "review" ? opts.slug : undefined,
            }),
          });
          const data = await res.json();
          if (!res.ok) {
            if (!opts.silent) {
              setErrText(data.error || "Could not connect to LiveKit room.");
            }
            return null;
          }

          const nextSession: SessionState = {
            token: data.token,
            url: data.url,
            roomName: data.roomName,
            roomLabel: data.roomLabel,
            participantName: data.participantName || "Member",
            role: data.role || "candidate",
          };

          // Abort if component unmounted or room selector changed while token fetch was in flight
          if (!mountedRef.current || activeKeyRef.current !== targetKey) {
            return null;
          }

          // Disconnect any stale pre-warmed Room before replacing it
          const prevPrewarmed = prewarmedRef.current;
          if (prevPrewarmed) {
            prewarmedRef.current = null;
            void prevPrewarmed.room.disconnect().catch(() => {});
          }

          const room = new Room({
            adaptiveStream: true,
            dynacast: true,
          });
          // Warm DNS, TLS, and LiveKit /settings/regions before Join is clicked
          void room.prepareConnection(nextSession.url, nextSession.token).catch(() => {});

          prewarmedRef.current = {
            key: targetKey,
            session: nextSession,
            room,
            fetchedAt: Date.now(),
          };
          setRoomReady(true);
          return { session: nextSession, room };
        } catch {
          if (!opts.silent) {
            setErrText("Network error while requesting room token.");
          }
          return null;
        } finally {
          if (inflightRef.current?.key === targetKey) {
            inflightRef.current = null;
          }
        }
      })();

      inflightRef.current = { key: targetKey, promise };
      return promise;
    },
    []
  );

  // Background pre-warm when idle on the Join screen
  useEffect(() => {
    if (session || autoJoin) return;
    const stale = prewarmedRef.current;
    if (stale && (stale.key !== currentRoomKey || Date.now() - stale.fetchedAt >= 90 * 60_000)) {
      prewarmedRef.current = null;
      void stale.room.disconnect().catch(() => {});
    }

    if (roomKind === "review" && !reviewCode.trim()) {
      setRoomReady(false);
      return;
    }

    const cached = prewarmedRef.current;
    if (cached && cached.key === currentRoomKey && Date.now() - cached.fetchedAt < 90 * 60_000) {
      setRoomReady(true);
      return;
    }

    setRoomReady(false);
    const delay = roomKind === "review" ? 350 : 0;
    const timer = setTimeout(() => {
      void fetchAndPrepare(currentRoomKey, {
        programId: selectedProgramId,
        kind: roomKind,
        slug: reviewCode,
        silent: true,
      });
    }, delay);

    return () => clearTimeout(timer);
  }, [session, autoJoin, roomKind, reviewCode, selectedProgramId, currentRoomKey, fetchAndPrepare]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement && roomWrapperRef.current) {
        await roomWrapperRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      setIsFullscreen((prev) => !prev);
    }
  }, []);

  const joinRoom = useCallback(async () => {
    setErrText(null);
    setPoppedOutNotice(false);

    // Instant path: reuse pre-warmed token & Room instance
    const cached = prewarmedRef.current;
    if (cached && (cached.key !== currentRoomKey || Date.now() - cached.fetchedAt >= 90 * 60_000)) {
      prewarmedRef.current = null;
      void cached.room.disconnect().catch(() => {});
    }
    if (cached && cached.key === currentRoomKey && Date.now() - cached.fetchedAt < 90 * 60_000) {
      prewarmedRef.current = null;
      setRoomReady(false);
      setActiveRoom(cached.room);
      setSession(cached.session);
      return;
    }

    setJoining(true);
    try {
      const prepared = await fetchAndPrepare(currentRoomKey, {
        programId: selectedProgramId,
        kind: roomKind,
        slug: reviewCode,
        silent: false,
      });
      if (!prepared) return;
      prewarmedRef.current = null;
      setRoomReady(false);
      setActiveRoom(prepared.room);
      setSession(prepared.session);
    } finally {
      setJoining(false);
    }
  }, [currentRoomKey, selectedProgramId, roomKind, reviewCode, fetchAndPrepare]);

  useEffect(() => {
    if (autoJoin && !autoJoinedRef.current) {
      autoJoinedRef.current = true;
      void joinRoom();
    }
  }, [autoJoin, joinRoom]);

  const leaveRoom = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    setIsFullscreen(false);
    setSession(null);
    setActiveRoom(undefined);
  }, []);

  const handleRoomError = useCallback((err: Error) => {
    setErrText(err.message || "Could not connect to LiveKit room.");
  }, []);

  const openPopOutWindow = useCallback(() => {
    const params = new URLSearchParams();
    params.set("roomKind", roomKind);
    if (selectedProgramId) params.set("programId", selectedProgramId);
    if (roomKind === "review" && reviewCode.trim()) {
      params.set("roomSlug", reviewCode.trim());
    }
    if (isAdmin) params.set("isAdmin", "1");

    const popup = window.open(
      `/live-popup?${params.toString()}`,
      "coderank_live_room_popup",
      "width=1220,height=780,menubar=no,toolbar=no,location=no,status=no,resizable=yes"
    );

    if (!popup) {
      setErrText("Popup was blocked by your browser. Please allow popups for this site.");
      return;
    }

    // Disconnect inline session to avoid echo/duplicate presence
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    setIsFullscreen(false);
    setSession(null);
    setActiveRoom(undefined);
    setPoppedOutNotice(true);
    popup.focus();
  }, [roomKind, selectedProgramId, reviewCode, isAdmin]);

  if (session) {
    const dockedActive = Boolean(isDocked && !isPopup);
    return (
      <div
        ref={dockedActive ? pipCardRef : undefined}
        className={isPopup || dockedActive ? undefined : "panel"}
        style={
          isPopup
            ? {
                height: "100vh",
                display: "flex",
                flexDirection: "column",
                background: "#060a08",
                padding: 10,
                boxSizing: "border-box",
              }
            : dockedActive
            ? {
                position: "fixed",
                ...(pipPos
                  ? { left: pipPos.x, top: pipPos.y }
                  : { right: 18, bottom: 18 }),
                width: pipMinimized ? 315 : 390,
                maxWidth: "calc(100vw - 24px)",
                zIndex: 9998,
                background: "#080e0b",
                border: "1px solid rgba(16, 185, 129, 0.55)",
                borderRadius: 14,
                boxShadow: "0 18px 48px rgba(0, 0, 0, 0.7)",
                overflow: "hidden",
                display: "flex",
                flexDirection: "column",
              }
            : undefined
        }
      >
        {dockedActive ? (
          <div
            onPointerDown={handlePipPointerDown}
            onDoubleClick={() => setPipPos(null)}
            title="Drag to move · Double-click to snap back"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              padding: "8px 10px",
              background: "#0d1511",
              borderBottom: "1px solid var(--line)",
              cursor: "grab",
              userSelect: "none",
              touchAction: "none",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: "50%",
                  background: "#22c55e",
                  flexShrink: 0,
                }}
              />
              <strong
                style={{
                  fontSize: 12,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {session.roomLabel}
              </strong>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
              {onReturnToRoom && (
                <button
                  type="button"
                  className="btn secondary small"
                  onClick={onReturnToRoom}
                  style={{ padding: "3px 7px", fontSize: 11 }}
                  title="Return to full Live Room view"
                >
                  ↗ Room
                </button>
              )}
              <button
                type="button"
                className="btn secondary small"
                onClick={() => setPipMinimized((prev) => !prev)}
                style={{ padding: "3px 7px", fontSize: 11 }}
                title={pipMinimized ? "Show video preview" : "Minimize to audio bar"}
              >
                {pipMinimized ? "▢" : "—"}
              </button>
            </div>
          </div>
        ) : (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 10,
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: 10,
            }}
          >
            <div>
              <h3 style={{ margin: 0 }}>{session.roomLabel}</h3>
              <small className="muted">
                Room ID: <code>{session.roomName}</code> · Switch tabs anytime to stay in floating PiP
              </small>
            </div>
            <span className="pill">● LiveKit Meet</span>
          </div>
        )}

        <div
          ref={roomWrapperRef}
          style={
            isFullscreen
              ? {
                  position: "fixed",
                  inset: 0,
                  zIndex: 9999,
                  background: "#080e0b",
                  padding: 10,
                  display: "flex",
                  flexDirection: "column",
                  boxSizing: "border-box",
                }
              : isPopup
              ? { display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }
              : undefined
          }
        >
          <LiveKitRoom
            room={activeRoom}
            serverUrl={session.url}
            token={session.token}
            connect={true}
            audio={false}
            video={false}
            onDisconnected={leaveRoom}
            onError={handleRoomError}
            data-lk-theme="dark"
            style={{
              borderRadius: isFullscreen || isPopup ? 8 : 12,
              overflow: "hidden",
              border: isFullscreen ? "none" : "1px solid var(--line)",
              background: "#080e0b",
              display: "flex",
              flexDirection: "column",
              flex: 1,
              height: isFullscreen || isPopup ? "100%" : undefined,
            }}
          >
            <IdleRoomGuard />
            <RoomAudioRenderer />
            <MeetWorkspace
              isAdmin={isAdmin || session.role === "admin" || session.role === "superadmin"}
              isFullscreen={isFullscreen}
              isPopup={isPopup}
              isDocked={dockedActive}
              pipMinimized={pipMinimized}
              onLeave={leaveRoom}
              onToggleFullscreen={toggleFullscreen}
              onPopOut={openPopOutWindow}
              containerRef={roomWrapperRef}
            />
          </LiveKitRoom>
        </div>
      </div>
    );
  }

  return (
    <div className="panel">
      <h3>Join LiveKit Meet Room (Voice, HD Video, Screen Share, Q&amp;A &amp; Polls)</h3>
      <p className="hint">
        Includes Google Meet features: Pop-out window, Floating PiP, Hand Raise queue, Live Q&amp;A with upvotes, and Live Polls.
      </p>

      {poppedOutNotice && (
        <div
          style={{
            marginTop: 10,
            padding: "10px 12px",
            borderRadius: 8,
            background: "rgba(59, 130, 246, 0.14)",
            border: "1px solid rgba(59, 130, 246, 0.35)",
            color: "#93c5fd",
            fontSize: 13,
          }}
        >
          The live call was moved to a separate pop-out window. You can continue browsing CodeRank here or click <strong>Join live room</strong> to bring it back inline.
        </div>
      )}

      <div className="form-grid" style={{ marginTop: 12 }}>
        <div className="field">
          <label>Room type</label>
          <select
            value={roomKind}
            onChange={(e) => setRoomKind(e.target.value as "program" | "review")}
          >
            <option value="program">Program live room</option>
            <option value="review">1-on-1 / Pod screen-review room</option>
          </select>
        </div>
        {isAdmin && roomKind === "program" ? (
          <div className="field">
            <label>Program scope</label>
            <select
              value={selectedProgramId}
              onChange={(e) => setSelectedProgramId(e.target.value)}
            >
              <option value="">Admin Lounge (All programs)</option>
              {programs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="field">
            <label>Assigned program</label>
            <input
              readOnly
              value={defaultProgramName || (isAdmin ? "All programs" : "Your assigned program")}
            />
          </div>
        )}
        {roomKind === "review" && (
          <div className="field full">
            <label>Review room code</label>
            <input
              value={reviewCode}
              onChange={(e) => setReviewCode(e.target.value)}
              placeholder="e.g. pod-3-debugging or candidate-review"
            />
          </div>
        )}
      </div>
      {errText && (
        <div style={{ color: "var(--rose)", fontSize: 13, marginTop: 10 }}>{errText}</div>
      )}
      <div className="actions" style={{ marginTop: 16, gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <button className="btn" disabled={joining} onClick={joinRoom}>
          {joining ? "Connecting..." : "Join live room"}
        </button>
        {!isPopup && (
          <button
            type="button"
            className="btn secondary"
            disabled={joining}
            onClick={openPopOutWindow}
          >
            ⧉ Open in Pop-out Window
          </button>
        )}
        {roomReady && !joining && (
          <small className="muted" style={{ fontSize: 12, color: "#86efac" }}>
            ● Edge ready
          </small>
        )}
      </div>
    </div>
  );
}
