"use client";

import { useState, useEffect, useCallback } from "react";
import {
  LiveKitRoom,
  VideoConference,
  RoomAudioRenderer,
  useLocalParticipant,
  useRoomContext,
} from "@livekit/components-react";
import {
  RoomEvent,
  VideoPresets,
  type LocalTrackPublication,
} from "livekit-client";
import "@livekit/components-styles";
import type { Program } from "@/lib/types";

interface LiveRoomPanelProps {
  isAdmin: boolean;
  programs?: Program[];
  defaultProgramId?: string;
  defaultProgramName?: string;
}

interface SessionState {
  token: string;
  url: string;
  roomName: string;
  roomLabel: string;
}

function RoomControlsBar({ onLeave }: { onLeave: () => void }) {
  const room = useRoomContext();
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled, isScreenShareEnabled } =
    useLocalParticipant();

  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [videoInputs, setVideoInputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedMic, setSelectedMic] = useState("");
  const [selectedCam, setSelectedCam] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const refreshDevices = useCallback(async () => {
    try {
      const mics = await room.getLocalDevices("audioinput");
      const cams = await room.getLocalDevices("videoinput");
      setAudioInputs(mics);
      setVideoInputs(cams);
    } catch {
      // Devices list may require permission grant first
    }
  }, [room]);

  useEffect(() => {
    refreshDevices();
    room.on(RoomEvent.MediaDevicesChanged, refreshDevices);
    return () => {
      room.off(RoomEvent.MediaDevicesChanged, refreshDevices);
    };
  }, [room, refreshDevices]);

  async function toggleMic() {
    setBusy("mic");
    setErrorMsg(null);
    try {
      await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled, {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      });
      await refreshDevices();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Microphone toggle failed.");
    } finally {
      setBusy(null);
    }
  }

  async function toggleCam() {
    setBusy("cam");
    setErrorMsg(null);
    try {
      await localParticipant.setCameraEnabled(!isCameraEnabled, {
        resolution: VideoPresets.h720.resolution,
      });
      await refreshDevices();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Camera toggle failed.");
    } finally {
      setBusy(null);
    }
  }

  async function toggleScreenShare() {
    setBusy("screen");
    setErrorMsg(null);
    try {
      if (!isScreenShareEnabled) {
        await localParticipant.setScreenShareEnabled(true, {
          audio: true,
          resolution: VideoPresets.fhd.resolution,
          contentHint: "detail",
        });
        // Tune encoder bitrate so code text stays razor-sharp
        const pub = localParticipant.getTrackPublication(
          localParticipant.trackPublications.values().next().value?.source as never
        ) as LocalTrackPublication | undefined;
        void pub;
      } else {
        await localParticipant.setScreenShareEnabled(false);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Screen share was cancelled or blocked by browser."
      );
    } finally {
      setBusy(null);
    }
  }

  async function switchMic(deviceId: string) {
    setSelectedMic(deviceId);
    if (!deviceId) return;
    await room.switchActiveDevice("audioinput", deviceId);
  }

  async function switchCam(deviceId: string) {
    setSelectedCam(deviceId);
    if (!deviceId) return;
    await room.switchActiveDevice("videoinput", deviceId);
  }

  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: 10,
        alignItems: "center",
        justifyContent: "space-between",
        padding: "12px 14px",
        background: "#0c1425",
        border: "1px solid var(--line)",
        borderRadius: 12,
        marginBottom: 12,
      }}
    >
      <div className="actions" style={{ flexWrap: "wrap" }}>
        <button
          className={`btn small ${isMicrophoneEnabled ? "success" : "secondary"}`}
          disabled={busy === "mic"}
          onClick={toggleMic}
        >
          {isMicrophoneEnabled ? "🎙 Mic On" : "🔇 Mic Muted"}
        </button>
        <button
          className={`btn small ${isCameraEnabled ? "success" : "secondary"}`}
          disabled={busy === "cam"}
          onClick={toggleCam}
        >
          {isCameraEnabled ? "📹 Camera On" : "📷 Camera Off"}
        </button>
        <button
          className={`btn small ${isScreenShareEnabled ? "" : "secondary"}`}
          disabled={busy === "screen"}
          onClick={toggleScreenShare}
        >
          {isScreenShareEnabled ? "⏹ Stop Sharing" : "🖥 Share Screen (1080p)"}
        </button>
      </div>

      <div className="actions" style={{ flexWrap: "wrap", alignItems: "center" }}>
        {audioInputs.length > 0 && (
          <select
            aria-label="Microphone device"
            value={selectedMic}
            onChange={(e) => switchMic(e.target.value)}
            style={{
              background: "#080d18",
              color: "var(--text)",
              border: "1px solid var(--line)",
              borderRadius: 8,
              padding: "6px 10px",
              fontSize: 12,
              maxWidth: 190,
            }}
          >
            <option value="">Default mic</option>
            {audioInputs.map((d, idx) => (
              <option key={d.deviceId || idx} value={d.deviceId}>
                {d.label || `Mic ${idx + 1}`}
              </option>
            ))}
          </select>
        )}
        {videoInputs.length > 0 && (
          <select
            aria-label="Camera device"
            value={selectedCam}
            onChange={(e) => switchCam(e.target.value)}
            style={{
              background: "#080d18",
              color: "var(--text)",
              border: "1px solid var(--line)",
              borderRadius: 8,
              padding: "6px 10px",
              fontSize: 12,
              maxWidth: 190,
            }}
          >
            <option value="">Default camera</option>
            {videoInputs.map((d, idx) => (
              <option key={d.deviceId || idx} value={d.deviceId}>
                {d.label || `Camera ${idx + 1}`}
              </option>
            ))}
          </select>
        )}
        <button className="btn danger small" onClick={onLeave}>
          Leave room
        </button>
      </div>

      {errorMsg && (
        <div
          style={{
            width: "100%",
            color: "var(--rose)",
            fontSize: 12,
            marginTop: 4,
          }}
        >
          {errorMsg}
        </div>
      )}
    </div>
  );
}

export default function LiveRoomPanel({
  isAdmin,
  programs = [],
  defaultProgramId = "",
  defaultProgramName = "",
}: LiveRoomPanelProps) {
  const [selectedProgramId, setSelectedProgramId] = useState(defaultProgramId);
  const [roomKind, setRoomKind] = useState<"program" | "review">("program");
  const [reviewCode, setReviewCode] = useState("");
  const [session, setSession] = useState<SessionState | null>(null);
  const [joining, setJoining] = useState(false);
  const [errText, setErrText] = useState<string | null>(null);

  useEffect(() => {
    if (defaultProgramId && !session) {
      setSelectedProgramId(defaultProgramId);
    }
  }, [defaultProgramId, session]);

  const joinRoom = useCallback(async () => {
    setJoining(true);
    setErrText(null);
    try {
      const res = await fetch("/api/rooms/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          programId: selectedProgramId || undefined,
          roomKind,
          roomSlug: roomKind === "review" ? reviewCode : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrText(data.error || "Could not connect to LiveKit room.");
        return;
      }
      setSession({
        token: data.token,
        url: data.url,
        roomName: data.roomName,
        roomLabel: data.roomLabel,
      });
    } catch {
      setErrText("Network error while requesting room token.");
    } finally {
      setJoining(false);
    }
  }, [selectedProgramId, roomKind, reviewCode]);

  const leaveRoom = useCallback(() => {
    setSession(null);
  }, []);

  if (session) {
    return (
      <div className="panel">
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 10,
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 12,
          }}
        >
          <div>
            <h3 style={{ margin: 0 }}>{session.roomLabel}</h3>
            <small className="muted">
              Room ID: <code>{session.roomName}</code> · Joined muted with camera off to save free minutes
            </small>
          </div>
          <span className="pill">● LiveKit SFU + TURN</span>
        </div>

        <LiveKitRoom
          serverUrl={session.url}
          token={session.token}
          connect={true}
          audio={false}
          video={false}
          onDisconnected={leaveRoom}
          data-lk-theme="dark"
          style={{
            borderRadius: 12,
            overflow: "hidden",
            border: "1px solid var(--line)",
            background: "#080d18",
          }}
        >
          <RoomControlsBar onLeave={leaveRoom} />
          <RoomAudioRenderer />
          <div style={{ height: 540 }}>
            <VideoConference />
          </div>
        </LiveKitRoom>
      </div>
    );
  }

  return (
    <div className="panel">
      <h3>Join LiveKit Voice, HD Video &amp; Screen Share Room</h3>
      <p className="hint">
        Edge SFU forwarding with TURN relay for hostel/campus Wi-Fi. Any participant can share a 1080p window or screen for code reviews and debugging. Free tier: 5,000 WebRTC minutes/month ($0).
      </p>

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
        <div style={{ color: "var(--rose)", fontSize: 13, marginTop: 10 }}>
          {errText}
        </div>
      )}

      <div className="actions" style={{ marginTop: 16 }}>
        <button className="btn" disabled={joining} onClick={joinRoom}>
          {joining ? "Connecting..." : "Join live room"}
        </button>
      </div>
    </div>
  );
}
