"use client";

import { useState, useEffect, useCallback, useRef, type FormEvent } from "react";
import {
  LiveKitRoom,
  VideoConference,
  RoomAudioRenderer,
  useLocalParticipant,
  useRoomContext,
} from "@livekit/components-react";
import { Room, RoomEvent, VideoPresets } from "livekit-client";
import "@livekit/components-styles";
import type { Program } from "@/lib/types";

interface LiveRoomPanelProps {
  isAdmin: boolean;
  programs?: Program[];
  defaultProgramId?: string;
  defaultProgramName?: string;
  autoJoin?: boolean;
  initialRoomKind?: "program" | "review";
  initialRoomSlug?: string;
  isPopup?: boolean;
  isDocked?: boolean;
  onCallStateChange?: (active: boolean) => void;
  onReturnToRoom?: () => void;
}

interface SessionState {
  token: string;
  url: string;
  roomName: string;
  roomLabel: string;
  participantName: string;
  role: string;
}

interface RaisedHand {
  identity: string;
  name: string;
  raisedAt: number;
}

interface QAItem {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  createdAt: number;
  upvoters: string[];
  answered: boolean;
}

interface PollOption {
  id: string;
  label: string;
}

interface PollItem {
  id: string;
  question: string;
  createdBy: string;
  createdAt: number;
  closed: boolean;
  options: PollOption[];
  votes: Record<string, string>; // voterIdentity -> optionId
}

type MeetPacket =
  | { type: "HAND_TOGGLE"; identity: string; name: string; raised: boolean; raisedAt: number }
  | { type: "HAND_LOWER_ALL" }
  | { type: "QA_ASK"; item: QAItem }
  | { type: "QA_UPVOTE"; questionId: string; voterId: string }
  | { type: "QA_ANSWER"; questionId: string; answered: boolean }
  | { type: "QA_DELETE"; questionId: string }
  | { type: "POLL_CREATE"; poll: PollItem }
  | { type: "POLL_VOTE"; pollId: string; optionId: string; voterId: string }
  | { type: "POLL_CLOSE"; pollId: string }
  | { type: "SYNC_REQUEST"; requesterId: string }
  | {
      type: "SYNC_STATE";
      raisedHands: RaisedHand[];
      questions: QAItem[];
      polls: PollItem[];
    };

const MEET_TOPIC = "coderank_meet";
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function makeId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function MeetWorkspace({
  isAdmin,
  isFullscreen,
  isPopup,
  isDocked,
  pipMinimized,
  onLeave,
  onToggleFullscreen,
  onPopOut,
  containerRef,
}: {
  isAdmin: boolean;
  isFullscreen: boolean;
  isPopup: boolean;
  isDocked: boolean;
  pipMinimized: boolean;
  onLeave: () => void;
  onToggleFullscreen: () => void;
  onPopOut: () => void;
  containerRef: React.RefObject<HTMLDivElement | null>;
}) {
  const room = useRoomContext();
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled, isScreenShareEnabled } =
    useLocalParticipant();

  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [videoInputs, setVideoInputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedMic, setSelectedMic] = useState("");
  const [selectedCam, setSelectedCam] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Google Meet interactive state
  const [sideTab, setSideTab] = useState<"none" | "qa" | "polls">("none");
  const [raisedHands, setRaisedHands] = useState<RaisedHand[]>([]);
  const [questions, setQuestions] = useState<QAItem[]>([]);
  const [polls, setPolls] = useState<PollItem[]>([]);

  // Q&A composer
  const [qaDraft, setQaDraft] = useState("");

  // Poll creator
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptions, setPollOptions] = useState<string[]>(["", ""]);
  const [showPollForm, setShowPollForm] = useState(false);

  // Keep latest state in refs for SYNC_STATE responses
  const handsRef = useRef<RaisedHand[]>([]);
  const qaRef = useRef<QAItem[]>([]);
  const pollsRef = useRef<PollItem[]>([]);
  handsRef.current = raisedHands;
  qaRef.current = questions;
  pollsRef.current = polls;

  const myId = localParticipant.identity || "";
  const myName = localParticipant.name || myId || "Participant";
  const myHandRaised = raisedHands.some((h) => h.identity === myId);

  const sendPacket = useCallback(
    async (packet: MeetPacket) => {
      try {
        const bytes = textEncoder.encode(JSON.stringify(packet));
        await localParticipant.publishData(bytes, { reliable: true, topic: MEET_TOPIC });
      } catch {
        // Ignore if room is still connecting
      }
    },
    [localParticipant]
  );

  const applyPacket = useCallback(
    (pkt: MeetPacket) => {
      switch (pkt.type) {
        case "HAND_TOGGLE":
          setRaisedHands((prev) => {
            const without = prev.filter((h) => h.identity !== pkt.identity);
            if (!pkt.raised) return without;
            return [...without, { identity: pkt.identity, name: pkt.name, raisedAt: pkt.raisedAt }].sort(
              (a, b) => a.raisedAt - b.raisedAt
            );
          });
          break;
        case "HAND_LOWER_ALL":
          setRaisedHands([]);
          break;
        case "QA_ASK":
          setQuestions((prev) =>
            prev.some((q) => q.id === pkt.item.id) ? prev : [...prev, pkt.item]
          );
          break;
        case "QA_UPVOTE":
          setQuestions((prev) =>
            prev.map((q) => {
              if (q.id !== pkt.questionId) return q;
              const hasVoted = q.upvoters.includes(pkt.voterId);
              return {
                ...q,
                upvoters: hasVoted
                  ? q.upvoters.filter((v) => v !== pkt.voterId)
                  : [...q.upvoters, pkt.voterId],
              };
            })
          );
          break;
        case "QA_ANSWER":
          setQuestions((prev) =>
            prev.map((q) =>
              q.id === pkt.questionId ? { ...q, answered: pkt.answered } : q
            )
          );
          break;
        case "QA_DELETE":
          setQuestions((prev) => prev.filter((q) => q.id !== pkt.questionId));
          break;
        case "POLL_CREATE":
          setPolls((prev) =>
            prev.some((p) => p.id === pkt.poll.id) ? prev : [pkt.poll, ...prev]
          );
          break;
        case "POLL_VOTE":
          setPolls((prev) =>
            prev.map((p) => {
              if (p.id !== pkt.pollId || p.closed) return p;
              return {
                ...p,
                votes: { ...p.votes, [pkt.voterId]: pkt.optionId },
              };
            })
          );
          break;
        case "POLL_CLOSE":
          setPolls((prev) =>
            prev.map((p) => (p.id === pkt.pollId ? { ...p, closed: true } : p))
          );
          break;
        case "SYNC_REQUEST":
          if (
            handsRef.current.length > 0 ||
            qaRef.current.length > 0 ||
            pollsRef.current.length > 0
          ) {
            sendPacket({
              type: "SYNC_STATE",
              raisedHands: handsRef.current,
              questions: qaRef.current,
              polls: pollsRef.current,
            });
          }
          break;
        case "SYNC_STATE":
          setRaisedHands((prev) => {
            const map = new Map(prev.map((h) => [h.identity, h]));
            for (const h of pkt.raisedHands) map.set(h.identity, h);
            return Array.from(map.values()).sort((a, b) => a.raisedAt - b.raisedAt);
          });
          setQuestions((prev) => {
            const map = new Map(prev.map((q) => [q.id, q]));
            for (const q of pkt.questions) map.set(q.id, q);
            return Array.from(map.values());
          });
          setPolls((prev) => {
            const map = new Map(prev.map((p) => [p.id, p]));
            for (const p of pkt.polls) map.set(p.id, p);
            return Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
          });
          break;
      }
    },
    [sendPacket]
  );

  // Listen for LiveKit DataChannel messages and disconnects
  useEffect(() => {
    const handleData = (
      payload: Uint8Array,
      _participant?: unknown,
      _kind?: unknown,
      topic?: string
    ) => {
      if (topic && topic !== MEET_TOPIC) return;
      try {
        const parsed = JSON.parse(textDecoder.decode(payload)) as MeetPacket;
        if (parsed && typeof parsed.type === "string") {
          applyPacket(parsed);
        }
      } catch {
        // Ignore non-Meet data packets
      }
    };

    const handleDisconnectedParticipant = (participant: { identity: string }) => {
      setRaisedHands((prev) => prev.filter((h) => h.identity !== participant.identity));
    };

    const handleConnected = () => {
      if (localParticipant.identity) {
        sendPacket({ type: "SYNC_REQUEST", requesterId: localParticipant.identity });
      }
    };

    room.on(RoomEvent.DataReceived, handleData);
    room.on(RoomEvent.ParticipantDisconnected, handleDisconnectedParticipant);
    room.on(RoomEvent.Connected, handleConnected);

    // Request current state shortly after mount in case room is already connected
    const syncTimer = setTimeout(() => {
      if (room.state === "connected" && localParticipant.identity) {
        sendPacket({ type: "SYNC_REQUEST", requesterId: localParticipant.identity });
      }
    }, 900);

    return () => {
      clearTimeout(syncTimer);
      room.off(RoomEvent.DataReceived, handleData);
      room.off(RoomEvent.ParticipantDisconnected, handleDisconnectedParticipant);
      room.off(RoomEvent.Connected, handleConnected);
    };
  }, [room, localParticipant, applyPacket, sendPacket]);

  const refreshDevices = useCallback(async () => {
    try {
      const mics = await Room.getLocalDevices("audioinput");
      const cams = await Room.getLocalDevices("videoinput");
      setAudioInputs(mics);
      setVideoInputs(cams);
    } catch {
      // Permissions may not be granted yet
    }
  }, []);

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
          resolution: VideoPresets.h1080.resolution,
          contentHint: "detail",
        });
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

  async function togglePiP() {
    setErrorMsg(null);
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        return;
      }
      const videos = Array.from(
        containerRef.current?.querySelectorAll("video") ?? []
      ).filter((v) => v.readyState >= 2 && v.videoWidth > 0);

      if (videos.length === 0) {
        setErrorMsg("Turn on a camera or screen share first to use Floating Video PiP.");
        return;
      }
      // Prefer the largest visible video element (e.g., screen share or active speaker)
      const target = videos.sort((a, b) => b.videoWidth * b.videoHeight - a.videoWidth * a.videoHeight)[0];
      if (typeof target.requestPictureInPicture === "function") {
        await target.requestPictureInPicture();
      } else {
        setErrorMsg("Picture-in-Picture is not supported in this browser. Use Pop-out Window instead.");
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not open Picture-in-Picture.");
    }
  }

  async function toggleHand() {
    if (!myId) return;
    const pkt: MeetPacket = {
      type: "HAND_TOGGLE",
      identity: myId,
      name: myName,
      raised: !myHandRaised,
      raisedAt: Date.now(),
    };
    applyPacket(pkt);
    await sendPacket(pkt);
  }

  async function lowerHand(identity: string, name: string) {
    const pkt: MeetPacket = {
      type: "HAND_TOGGLE",
      identity,
      name,
      raised: false,
      raisedAt: Date.now(),
    };
    applyPacket(pkt);
    await sendPacket(pkt);
  }

  async function lowerAllHands() {
    const pkt: MeetPacket = { type: "HAND_LOWER_ALL" };
    applyPacket(pkt);
    await sendPacket(pkt);
  }

  async function handleAskQuestion(e: FormEvent) {
    e.preventDefault();
    const text = qaDraft.trim();
    if (!text || !myId) return;
    const item: QAItem = {
      id: makeId(),
      authorId: myId,
      authorName: myName,
      text,
      createdAt: Date.now(),
      upvoters: [],
      answered: false,
    };
    const pkt: MeetPacket = { type: "QA_ASK", item };
    applyPacket(pkt);
    await sendPacket(pkt);
    setQaDraft("");
  }

  async function handleUpvoteQuestion(questionId: string) {
    if (!myId) return;
    const pkt: MeetPacket = { type: "QA_UPVOTE", questionId, voterId: myId };
    applyPacket(pkt);
    await sendPacket(pkt);
  }

  async function handleToggleAnswered(q: QAItem) {
    const pkt: MeetPacket = { type: "QA_ANSWER", questionId: q.id, answered: !q.answered };
    applyPacket(pkt);
    await sendPacket(pkt);
  }

  async function handleDeleteQuestion(questionId: string) {
    const pkt: MeetPacket = { type: "QA_DELETE", questionId };
    applyPacket(pkt);
    await sendPacket(pkt);
  }

  async function handleCreatePoll(e: FormEvent) {
    e.preventDefault();
    const q = pollQuestion.trim();
    const cleanOpts = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (!q || cleanOpts.length < 2) {
      setErrorMsg("Enter a poll question and at least 2 options.");
      return;
    }
    const poll: PollItem = {
      id: makeId(),
      question: q,
      createdBy: myName,
      createdAt: Date.now(),
      closed: false,
      options: cleanOpts.map((label) => ({ id: makeId(), label })),
      votes: {},
    };
    const pkt: MeetPacket = { type: "POLL_CREATE", poll };
    applyPacket(pkt);
    await sendPacket(pkt);
    setPollQuestion("");
    setPollOptions(["", ""]);
    setShowPollForm(false);
  }

  async function handleVotePoll(pollId: string, optionId: string) {
    if (!myId) return;
    const pkt: MeetPacket = { type: "POLL_VOTE", pollId, optionId, voterId: myId };
    applyPacket(pkt);
    await sendPacket(pkt);
  }

  async function handleClosePoll(pollId: string) {
    const pkt: MeetPacket = { type: "POLL_CLOSE", pollId };
    applyPacket(pkt);
    await sendPacket(pkt);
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

  const unansweredCount = questions.filter((q) => !q.answered).length;
  const openPollsCount = polls.filter((p) => !p.closed).length;

  const sortedQuestions = [...questions].sort((a, b) => {
    if (a.answered !== b.answered) return a.answered ? 1 : -1;
    if (b.upvoters.length !== a.upvoters.length) return b.upvoters.length - a.upvoters.length;
    return a.createdAt - b.createdAt;
  });

  const stageHeight = isDocked
    ? 215
    : isFullscreen || isPopup
    ? "calc(100vh - 150px)"
    : 540;

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      {isDocked && (
        <style>{`
          .coderank-pip-stage .lk-control-bar { display: none !important; }
          .coderank-pip-stage .lk-focus-layout-wrapper,
          .coderank-pip-stage .lk-grid-layout-wrapper { height: 100% !important; padding: 4px !important; }
        `}</style>
      )}
      {isDocked ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 6,
            padding: "6px 8px",
            background: "#0d1511",
            borderBottom: pipMinimized ? "none" : "1px solid var(--line)",
            flexWrap: "wrap",
          }}
        >
          <div className="actions" style={{ gap: 5, flexWrap: "wrap" }}>
            <button
              className={`btn small ${isMicrophoneEnabled ? "success" : "secondary"}`}
              disabled={busy === "mic"}
              onClick={toggleMic}
              style={{ padding: "4px 8px", fontSize: 11 }}
              title={isMicrophoneEnabled ? "Mute microphone" : "Unmute microphone"}
            >
              {isMicrophoneEnabled ? "🎙 On" : "🔇 Off"}
            </button>
            <button
              className={`btn small ${isCameraEnabled ? "success" : "secondary"}`}
              disabled={busy === "cam"}
              onClick={toggleCam}
              style={{ padding: "4px 8px", fontSize: 11 }}
              title={isCameraEnabled ? "Turn camera off" : "Turn camera on"}
            >
              {isCameraEnabled ? "📹 On" : "📷 Off"}
            </button>
            <button
              className={`btn small ${isScreenShareEnabled ? "" : "secondary"}`}
              disabled={busy === "screen"}
              onClick={toggleScreenShare}
              style={{ padding: "4px 8px", fontSize: 11 }}
              title={isScreenShareEnabled ? "Stop screen share" : "Share screen"}
            >
              {isScreenShareEnabled ? "⏹ Stop" : "🖥 Share"}
            </button>
          </div>
          <button
            className="btn danger small"
            onClick={onLeave}
            style={{ padding: "4px 9px", fontSize: 11 }}
          >
            Leave
          </button>
        </div>
      ) : (
      <>
      {/* Google Meet Controls Bar */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 8,
          alignItems: "center",
          justifyContent: "space-between",
          padding: "10px 12px",
          background: "#0d1511",
          borderBottom: "1px solid var(--line)",
        }}
      >
        {/* Left: Core AV & Meet Activity Buttons */}
        <div className="actions" style={{ flexWrap: "wrap", gap: 6 }}>
          <button
            className={`btn small ${isMicrophoneEnabled ? "success" : "secondary"}`}
            disabled={busy === "mic"}
            onClick={toggleMic}
          >
            {isMicrophoneEnabled ? "🎙 Mic On" : "🔇 Mic Off"}
          </button>
          <button
            className={`btn small ${isCameraEnabled ? "success" : "secondary"}`}
            disabled={busy === "cam"}
            onClick={toggleCam}
          >
            {isCameraEnabled ? "📹 Cam On" : "📷 Cam Off"}
          </button>
          <button
            className={`btn small ${isScreenShareEnabled ? "" : "secondary"}`}
            disabled={busy === "screen"}
            onClick={toggleScreenShare}
          >
            {isScreenShareEnabled ? "⏹ Stop Share" : "🖥 Share 1080p"}
          </button>

          <button
            className={`btn small ${myHandRaised ? "" : "secondary"}`}
            onClick={toggleHand}
            style={myHandRaised ? { background: "#d97706", color: "#fff" } : undefined}
          >
            {myHandRaised ? "✋ Lower Hand" : "✋ Raise Hand"}
            {raisedHands.length > 0 ? ` (${raisedHands.length})` : ""}
          </button>

          <button
            className={`btn small ${sideTab === "qa" ? "" : "secondary"}`}
            onClick={() => setSideTab((prev) => (prev === "qa" ? "none" : "qa"))}
          >
            ❓ Q&amp;A{unansweredCount > 0 ? ` (${unansweredCount})` : ""}
          </button>

          <button
            className={`btn small ${sideTab === "polls" ? "" : "secondary"}`}
            onClick={() => setSideTab((prev) => (prev === "polls" ? "none" : "polls"))}
          >
            📊 Polls{openPollsCount > 0 ? ` (${openPollsCount})` : ""}
          </button>
        </div>

        {/* Right: Device Pickers, Window Modes & Leave */}
        <div className="actions" style={{ flexWrap: "wrap", alignItems: "center", gap: 6 }}>
          {audioInputs.length > 0 && (
            <select
              aria-label="Microphone device"
              value={selectedMic}
              onChange={(e) => switchMic(e.target.value)}
              style={{
                background: "#080e0b",
                color: "var(--text)",
                border: "1px solid var(--line)",
                borderRadius: 8,
                padding: "5px 8px",
                fontSize: 12,
                maxWidth: 150,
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
                background: "#080e0b",
                color: "var(--text)",
                border: "1px solid var(--line)",
                borderRadius: 8,
                padding: "5px 8px",
                fontSize: 12,
                maxWidth: 150,
              }}
            >
              <option value="">Default cam</option>
              {videoInputs.map((d, idx) => (
                <option key={d.deviceId || idx} value={d.deviceId}>
                  {d.label || `Cam ${idx + 1}`}
                </option>
              ))}
            </select>
          )}

          <button className="btn secondary small" onClick={togglePiP} title="Floating Video Picture-in-Picture">
            📺 PiP
          </button>

          {!isPopup && (
            <button className="btn secondary small" onClick={onPopOut} title="Open call in a separate pop-out window">
              ⧉ Pop-out
            </button>
          )}

          <button className="btn secondary small" onClick={onToggleFullscreen}>
            {isFullscreen ? "✕ Exit Full" : "⛶ Full Screen"}
          </button>

          <button className="btn danger small" onClick={onLeave}>
            Leave
          </button>
        </div>

        {errorMsg && (
          <div style={{ width: "100%", color: "#fda4af", fontSize: 12, marginTop: 2 }}>
            {errorMsg}
          </div>
        )}
      </div>

      {/* Live Raised Hands Queue Banner */}
      {raisedHands.length > 0 && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 8,
            alignItems: "center",
            justifyContent: "space-between",
            padding: "8px 14px",
            background: "rgba(217, 119, 6, 0.16)",
            borderBottom: "1px solid rgba(245, 158, 11, 0.35)",
            fontSize: 12,
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
            <strong style={{ color: "#fcd34d" }}>✋ Raised Hands ({raisedHands.length}):</strong>
            {raisedHands.map((h, idx) => (
              <span
                key={h.identity}
                className="pill"
                style={{
                  background: "rgba(245, 158, 11, 0.2)",
                  color: "#fef3c7",
                  borderColor: "rgba(245, 158, 11, 0.45)",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                {idx + 1}. {h.name}
                {(isAdmin || h.identity === myId) && (
                  <button
                    type="button"
                    onClick={() => lowerHand(h.identity, h.name)}
                    title="Lower hand"
                    style={{
                      background: "none",
                      border: "none",
                      color: "#fef3c7",
                      cursor: "pointer",
                      padding: 0,
                      fontSize: 11,
                    }}
                  >
                    ✕
                  </button>
                )}
              </span>
            ))}
          </div>

          {isAdmin && (
            <button type="button" className="btn secondary small" onClick={lowerAllHands}>
              Lower all
            </button>
          )}
        </div>
      )}

      </>
      )}

      {/* Main Stage + Optional Google Meet Side Drawer (Q&A / Polls) */}
      <div
        className={isDocked ? "coderank-pip-stage" : undefined}
        style={{
          display: isDocked && pipMinimized ? "none" : "flex",
          flex: 1,
          minHeight: 0,
          height: stageHeight,
          position: "relative",
        }}
      >
        <div style={{ flex: 1, minWidth: 0, height: "100%" }}>
          <VideoConference />
        </div>

        {!isDocked && sideTab !== "none" && (
          <aside
            style={{
              width: 340,
              maxWidth: "100%",
              height: "100%",
              background: "#0d1511",
              borderLeft: "1px solid var(--line)",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
            {/* Side Drawer Header */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "10px 12px",
                borderBottom: "1px solid var(--line)",
              }}
            >
              <div className="actions" style={{ gap: 6 }}>
                <button
                  type="button"
                  className={`btn small ${sideTab === "qa" ? "" : "secondary"}`}
                  onClick={() => setSideTab("qa")}
                >
                  Q&amp;A ({questions.length})
                </button>
                <button
                  type="button"
                  className={`btn small ${sideTab === "polls" ? "" : "secondary"}`}
                  onClick={() => setSideTab("polls")}
                >
                  Polls ({polls.length})
                </button>
              </div>
              <button
                type="button"
                className="btn secondary small"
                onClick={() => setSideTab("none")}
              >
                ✕
              </button>
            </div>

            {/* Q&A Drawer Body */}
            {sideTab === "qa" && (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  flex: 1,
                  minHeight: 0,
                  padding: 12,
                  gap: 10,
                }}
              >
                <div
                  style={{
                    flex: 1,
                    overflowY: "auto",
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                  }}
                >
                  {sortedQuestions.length === 0 ? (
                    <div className="empty" style={{ fontSize: 12 }}>
                      No questions yet. Ask a question below!
                    </div>
                  ) : (
                    sortedQuestions.map((q) => {
                      const iUpvoted = q.upvoters.includes(myId);
                      return (
                        <div
                          key={q.id}
                          style={{
                            padding: 10,
                            borderRadius: 10,
                            background: q.answered ? "rgba(34, 197, 94, 0.08)" : "#080e0b",
                            border: q.answered
                              ? "1px solid rgba(34, 197, 94, 0.35)"
                              : "1px solid var(--line)",
                            fontSize: 12,
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              gap: 6,
                              marginBottom: 4,
                            }}
                          >
                            <strong>{q.authorName}</strong>
                            <small className="muted">
                              {new Date(q.createdAt).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </small>
                          </div>
                          <div style={{ color: "#e6edf7", lineHeight: 1.45, marginBottom: 8 }}>
                            {q.text}
                          </div>
                          <div
                            style={{
                              display: "flex",
                              flexWrap: "wrap",
                              gap: 6,
                              alignItems: "center",
                              justifyContent: "space-between",
                            }}
                          >
                            <button
                              type="button"
                              className={`btn small ${iUpvoted ? "" : "secondary"}`}
                              onClick={() => handleUpvoteQuestion(q.id)}
                              style={{ padding: "3px 8px", fontSize: 11 }}
                            >
                              ▲ {q.upvoters.length}
                            </button>

                            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                              {q.answered && (
                                <span style={{ color: "#86efac", fontWeight: 600 }}>
                                  ✓ Answered
                                </span>
                              )}
                              {isAdmin && (
                                <button
                                  type="button"
                                  className="btn secondary small"
                                  onClick={() => handleToggleAnswered(q)}
                                  style={{ padding: "3px 8px", fontSize: 11 }}
                                >
                                  {q.answered ? "Reopen" : "Mark Answered"}
                                </button>
                              )}
                              {(isAdmin || q.authorId === myId) && (
                                <button
                                  type="button"
                                  className="btn danger small"
                                  onClick={() => handleDeleteQuestion(q.id)}
                                  style={{ padding: "3px 7px", fontSize: 11 }}
                                >
                                  ✕
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <form onSubmit={handleAskQuestion} style={{ display: "grid", gap: 8 }}>
                  <textarea
                    rows={2}
                    maxLength={400}
                    value={qaDraft}
                    onChange={(e) => setQaDraft(e.target.value)}
                    placeholder="Ask a question..."
                    style={{
                      width: "100%",
                      background: "#080e0b",
                      color: "var(--text)",
                      border: "1px solid var(--line)",
                      borderRadius: 8,
                      padding: 8,
                      fontSize: 12,
                      resize: "none",
                      boxSizing: "border-box",
                    }}
                  />
                  <button type="submit" className="btn small" disabled={!qaDraft.trim()}>
                    Post Question
                  </button>
                </form>
              </div>
            )}

            {/* Live Polls Drawer Body */}
            {sideTab === "polls" && (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  flex: 1,
                  minHeight: 0,
                  padding: 12,
                  gap: 10,
                  overflowY: "auto",
                }}
              >
                {isAdmin && (
                  <div>
                    {!showPollForm ? (
                      <button
                        type="button"
                        className="btn small"
                        style={{ width: "100%" }}
                        onClick={() => setShowPollForm(true)}
                      >
                        + Create Live Poll
                      </button>
                    ) : (
                      <form
                        onSubmit={handleCreatePoll}
                        style={{
                          padding: 10,
                          borderRadius: 10,
                          background: "#080e0b",
                          border: "1px solid var(--line)",
                          display: "grid",
                          gap: 8,
                        }}
                      >
                        <input
                          required
                          value={pollQuestion}
                          onChange={(e) => setPollQuestion(e.target.value)}
                          placeholder="Poll question..."
                          style={{
                            background: "#0d1511",
                            color: "var(--text)",
                            border: "1px solid var(--line)",
                            borderRadius: 6,
                            padding: "6px 8px",
                            fontSize: 12,
                          }}
                        />
                        {pollOptions.map((opt, idx) => (
                          <div key={idx} style={{ display: "flex", gap: 6 }}>
                            <input
                              required
                              value={opt}
                              onChange={(e) => {
                                const copy = [...pollOptions];
                                copy[idx] = e.target.value;
                                setPollOptions(copy);
                              }}
                              placeholder={`Option ${idx + 1}`}
                              style={{
                                flex: 1,
                                background: "#0d1511",
                                color: "var(--text)",
                                border: "1px solid var(--line)",
                                borderRadius: 6,
                                padding: "6px 8px",
                                fontSize: 12,
                              }}
                            />
                            {pollOptions.length > 2 && (
                              <button
                                type="button"
                                className="btn secondary small"
                                onClick={() =>
                                  setPollOptions(pollOptions.filter((_, i) => i !== idx))
                                }
                              >
                                ✕
                              </button>
                            )}
                          </div>
                        ))}
                        {pollOptions.length < 6 && (
                          <button
                            type="button"
                            className="btn secondary small"
                            onClick={() => setPollOptions([...pollOptions, ""])}
                          >
                            + Add Option
                          </button>
                        )}
                        <div className="actions" style={{ gap: 6 }}>
                          <button type="submit" className="btn small">
                            Launch Poll
                          </button>
                          <button
                            type="button"
                            className="btn secondary small"
                            onClick={() => setShowPollForm(false)}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {polls.length === 0 ? (
                  <div className="empty" style={{ fontSize: 12 }}>
                    No live polls yet.
                    {isAdmin ? " Click Create Live Poll above to launch one." : ""}
                  </div>
                ) : (
                  polls.map((poll) => {
                    const voteValues = Object.values(poll.votes);
                    const totalVotes = voteValues.length;
                    const myVote = poll.votes[myId] || "";

                    return (
                      <div
                        key={poll.id}
                        style={{
                          padding: 12,
                          borderRadius: 10,
                          background: "#080e0b",
                          border: "1px solid var(--line)",
                          display: "grid",
                          gap: 8,
                          fontSize: 12,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "flex-start",
                            gap: 6,
                          }}
                        >
                          <strong style={{ fontSize: 13 }}>{poll.question}</strong>
                          <span className="pill" style={{ fontSize: 10 }}>
                            {poll.closed ? "Closed" : "Live"}
                          </span>
                        </div>

                        <div style={{ display: "grid", gap: 6 }}>
                          {poll.options.map((opt) => {
                            const count = voteValues.filter((v) => v === opt.id).length;
                            const pct =
                              totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                            const selected = myVote === opt.id;

                            return (
                              <button
                                key={opt.id}
                                type="button"
                                disabled={poll.closed}
                                onClick={() => handleVotePoll(poll.id, opt.id)}
                                style={{
                                  position: "relative",
                                  overflow: "hidden",
                                  textAlign: "left",
                                  padding: "7px 10px",
                                  borderRadius: 8,
                                  background: "#0d1511",
                                  border: selected
                                    ? "1px solid #60a5fa"
                                    : "1px solid var(--line)",
                                  color: "#e6edf7",
                                  cursor: poll.closed ? "default" : "pointer",
                                }}
                              >
                                <div
                                  style={{
                                    position: "absolute",
                                    inset: 0,
                                    width: `${pct}%`,
                                    background: selected
                                      ? "rgba(59, 130, 246, 0.28)"
                                      : "rgba(148, 163, 184, 0.14)",
                                    pointerEvents: "none",
                                  }}
                                />
                                <div
                                  style={{
                                    position: "relative",
                                    display: "flex",
                                    justifyContent: "space-between",
                                    gap: 8,
                                  }}
                                >
                                  <span>
                                    {selected ? "✓ " : ""}
                                    {opt.label}
                                  </span>
                                  <span style={{ fontWeight: 600 }}>
                                    {count} ({pct}%)
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>

                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            fontSize: 11,
                            color: "#94a3b8",
                          }}
                        >
                          <span>
                            {totalVotes} vote{totalVotes === 1 ? "" : "s"} · by {poll.createdBy}
                          </span>
                          {isAdmin && !poll.closed && (
                            <button
                              type="button"
                              className="btn secondary small"
                              style={{ padding: "2px 8px", fontSize: 11 }}
                              onClick={() => handleClosePoll(poll.id)}
                            >
                              End Poll
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}


const IDLE_WARN_SECONDS = 8 * 60; // 8 minutes alone -> show warning
const IDLE_DISCONNECT_SECONDS = 10 * 60; // 10 minutes alone -> auto-disconnect

function IdleRoomGuard() {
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
