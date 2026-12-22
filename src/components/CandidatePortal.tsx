"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import SignOutButton from "@/components/SignOutButton";
import dynamic from "next/dynamic";
const LiveRoomPanel = dynamic(() => import("@/components/LiveRoomPanel"), { ssr: false, loading: () => <div className="panel"><div className="empty">Loading Live Room...</div></div> });
import CandidateTasksPanel from "@/components/CandidateTasksPanel";
import PointsLeaderboardPanel from "@/components/PointsLeaderboardPanel";
const CandidateQuestionBankPanel = dynamic(() => import("@/components/CandidateQuestionBankPanel"), { ssr: false, loading: () => <div className="panel"><div className="empty">Loading Question Bank & Editor...</div></div> });
import ProgramChatPanel from "@/components/ProgramChatPanel";
import WorldviewPanel from "@/components/WorldviewPanel";
import type { Profile } from "@/lib/types";
import { fetchAndCacheJson } from "@/lib/clientCache";

function initials(name: string) {
  return (
    name
      .split(" ")
      .filter(Boolean)
      .map((x) => x[0]?.toUpperCase())
      .slice(0, 2)
      .join("") || "CR"
  );
}


const RANK_TIERS = [
  { name: "Beginner", minPts: 0 },
  { name: "Apprentice", minPts: 40 },
  { name: "Specialist", minPts: 100 },
  { name: "Expert", minPts: 200 },
  { name: "Grandmaster", minPts: 300 },
];

function getNextRankProgress(points: number) {
  let current = RANK_TIERS[0];
  let next: { name: string; minPts: number } | null = null;
  for (let i = 0; i < RANK_TIERS.length; i++) {
    if (points >= RANK_TIERS[i].minPts) {
      current = RANK_TIERS[i];
      next = RANK_TIERS[i + 1] ?? null;
    }
  }
  if (!next) return { nextName: "Max Tier", pct: 100, remaining: 0 };
  const span = Math.max(1, next.minPts - current.minPts);
  const pct = Math.min(100, Math.max(0, Math.round(((points - current.minPts) / span) * 100)));
  return { nextName: next.name, pct, remaining: Math.max(0, next.minPts - points) };
}

export default function CandidatePortal({
  profile,
  initialPoints,
  initialRankTitle,
}: {
  profile: Profile;
  initialPoints?: number;
  initialRankTitle?: string;
}) {
  type PortalTab = "tasks" | "questions" | "leaderboard" | "worldview" | "chat" | "live";
  const [tab, setTab] = useState<PortalTab>("tasks");
  const [visitedTabs, setVisitedTabs] = useState<Record<PortalTab, boolean>>({
    tasks: true,
    questions: false,
    leaderboard: false,
    worldview: false,
    chat: false,
    live: false,
  });
  const [livePoints, setLivePoints] = useState<number>(initialPoints ?? profile.points ?? 0);
  const [liveRankTitle, setLiveRankTitle] = useState<string>(
    initialRankTitle || profile.rank_title || "Beginner"
  );

  const openTab = useCallback((next: PortalTab) => {
    setTab(next);
    setVisitedTabs((prev) => {
      if (prev[next]) {
        if (next === "leaderboard") {
          window.dispatchEvent(
            new CustomEvent("coderank:refresh", { detail: { scopes: ["leaderboard"] } })
          );
        }
        return prev;
      }
      return { ...prev, [next]: true };
    });
  }, []);

  const prefetchQuestionBank = useCallback(() => {
    void import("@/components/CandidateQuestionBankPanel");
  }, []);

  const [inLiveCall, setInLiveCall] = useState(false);

  useEffect(() => {
    const labels: Record<PortalTab, string> = {
      tasks: "My Tasks",
      questions: "Question Bank",
      leaderboard: "Leaderboard",
      worldview: "Worldview",
      chat: "Program Chat",
      live: "Live Room",
    };
    document.title = `${inLiveCall ? "🔴 " : ""}${labels[tab] || "Portal"} · CodeRank`;
  }, [tab, inLiveCall]);

  const prefetchWorldview = useCallback(() => {
    void fetchAndCacheJson("/api/worldview").catch(() => null);
  }, []);

  const prefetchLiveRoom = useCallback(() => {
    void import("@/components/LiveRoomPanel");
  }, []);

  const syncMyPoints = useCallback(async () => {
    try {
      const qs = profile.program_id ? `?programId=${encodeURIComponent(profile.program_id)}` : "";
      const data = await fetchAndCacheJson<{
        mySummary?: { totalPoints?: number; rankTitle?: string };
        leaderboard?: Array<{ candidateId?: string; totalPoints?: number; rankTitle?: string }>;
      }>(`/api/leaderboard/points${qs}`, { force: true });
      const me =
        data.mySummary ||
        (data.leaderboard ?? []).find(
          (row: { candidateId?: string }) => row.candidateId === profile.id
        );
      if (me) {
        setLivePoints(Number(me.totalPoints ?? 0));
        if (me.rankTitle) setLiveRankTitle(me.rankTitle);
      }
    } catch {
      // ignore transient network errors
    }
  }, [profile.id, profile.program_id]);

  const skipInitialSyncRef = useRef(typeof initialPoints === "number");

  useEffect(() => {
    if (skipInitialSyncRef.current) {
      skipInitialSyncRef.current = false;
      return;
    }
    syncMyPoints();
  }, [syncMyPoints, tab]);

  const prefetchLeaderboard = useCallback(() => {
    const pid = "";
    const url = pid
      ? `/api/leaderboard/points?programId=${encodeURIComponent(pid)}`
      : "/api/leaderboard/points";
    void fetchAndCacheJson(url, { freshMs: 15_000 }).catch(() => {});
  }, []);

  const prefetchChat = useCallback(() => {
    void fetchAndCacheJson("/api/chat", { freshMs: 8_000 }).catch(() => {});
  }, []);

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="logo">C</div> CodeRank
        </div>

        <div className="nav">
          <div className="nav-label">Candidate Portal</div>
          <button
            type="button"
            className={tab === "tasks" ? "active" : ""}
            onClick={() => openTab("tasks")}
          >
            <span className="ico">📋</span> My tasks
          </button>
          <button
            type="button"
            className={tab === "questions" ? "active" : ""}
            onMouseEnter={prefetchQuestionBank}
            onFocus={prefetchQuestionBank}
            onClick={() => openTab("questions")}
          >
            <span className="ico">💻</span> Question bank
          </button>
          <button
            type="button"
            className={tab === "leaderboard" ? "active" : ""}
            onMouseEnter={prefetchLeaderboard}
            onFocus={prefetchLeaderboard}
            onClick={() => openTab("leaderboard")}
          >
            <span className="ico">♛</span> Leaderboard
          </button>
          <button
            type="button"
            className={tab === "chat" ? "active" : ""}
            onMouseEnter={prefetchChat}
            onFocus={prefetchChat}
            onClick={() => openTab("chat")}
          >
            <span className="ico">💬</span> Program chat
          </button>
          <button
            type="button"
            className={tab === "worldview" ? "active" : ""}
            onMouseEnter={prefetchWorldview}
            onFocus={prefetchWorldview}
            onClick={() => openTab("worldview")}
          >
            <span className="ico">🌐</span> Worldview
          </button>
          <button
            type="button"
            className={tab === "live" ? "active" : ""}
            onMouseEnter={prefetchLiveRoom}
            onFocus={prefetchLiveRoom}
            onClick={() => openTab("live")}
          >
            <span className="ico">🎙</span> Live room
            {inLiveCall && (
              <span
                style={{
                  marginLeft: "auto",
                  fontSize: 10,
                  fontWeight: 700,
                  color: "#4ade80",
                  background: "rgba(34, 197, 94, 0.16)",
                  border: "1px solid rgba(34, 197, 94, 0.4)",
                  padding: "1px 6px",
                  borderRadius: 999,
                }}
              >
                ● LIVE
              </span>
            )}
          </button>
          {(profile.role === "admin" || profile.role === "superadmin") && (
            <Link
              href="/admin"
              style={{
                display: "flex",
                gap: 12,
                alignItems: "center",
                color: "var(--cyan)",
                padding: "11px 12px",
                borderRadius: 10,
                fontSize: 13,
                marginTop: 8,
              }}
            >
              <span className="ico">←</span> Admin console
            </Link>
          )}
        </div>

        {(() => {
          const prog = getNextRankProgress(livePoints);
          return (
            <div className="admin-chip" style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div className="avatar">{initials(profile.full_name)}</div>
                <div style={{ minWidth: 0 }}>
                  <strong style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {profile.full_name}
                  </strong>
                  <small>
                    {liveRankTitle} · {livePoints} pts
                  </small>
                </div>
              </div>
              <div style={{ fontSize: 11, color: "#94a3b8" }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                  <span>Next: {prog.nextName}</span>
                  <span>{prog.remaining > 0 ? `${prog.remaining} pts left` : "Maxed"}</span>
                </div>
                <div
                  style={{
                    height: 5,
                    borderRadius: 999,
                    background: "rgba(148, 163, 184, 0.2)",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      height: "100%",
                      width: `${prog.pct}%`,
                      background: "linear-gradient(90deg, #38bdf8, #4ade80)",
                      transition: "width 0.3s ease",
                    }}
                  />
                </div>
              </div>
            </div>
          );
        })()}
      </aside>

      <main>
        <header className="topbar">
          <div className="crumb">
            CodeRank <span style={{ color: "#53627d" }}>/</span>{" "}
            <strong>
              {tab === "tasks"
                ? "My Tasks"
                : tab === "questions"
                ? "Question Bank"
                : tab === "leaderboard"
                ? "Leaderboard"
                : tab === "worldview"
                ? "Worldview"
                : tab === "chat"
                ? "Program Chat"
                : "Live Room"}
            </strong>
          </div>
          <div className="top-actions">
            <span className="pill">
              {liveRankTitle} · {livePoints} pts
            </span>
            <SignOutButton />
          </div>
        </header>

        <div className="mobile-nav">
          <button className={tab === "tasks" ? "active" : ""} onClick={() => setTab("tasks")}>
            My tasks
          </button>
          <button className={tab === "questions" ? "active" : ""} onClick={() => setTab("questions")}>
            Question bank
          </button>
          <button className={tab === "leaderboard" ? "active" : ""} onClick={() => openTab("leaderboard")}>
            Leaderboard
          </button>
          <button className={tab === "worldview" ? "active" : ""} onClick={() => openTab("worldview")}>
            Worldview
          </button>
          <button className={tab === "chat" ? "active" : ""} onClick={() => openTab("chat")}>
            Program chat
          </button>
          <button className={tab === "live" ? "active" : ""} onClick={() => setTab("live")}>
            Live room
          </button>
        </div>

        <div className="content">
          {visitedTabs.tasks && (
            <section style={{ display: tab === "tasks" ? "block" : "none" }}>
              <div className="page-head">
                <div>
                  <div className="eyebrow">ALLOCATED TASKS</div>
                  <h1>My Tasks</h1>
                  <p className="sub">
                    View task descriptions, points, and deadlines. Sort by allocation time or points.
                  </p>
                </div>
                <span className="pill">● -1 pt / 15m late</span>
              </div>
              <CandidateTasksPanel />
            </section>
          )}

          {visitedTabs.questions && (
            <section style={{ display: tab === "questions" ? "block" : "none" }}>
              <div className="page-head">
                <div>
                  <div className="eyebrow">PRACTICE &amp; PROBLEM SOLVING</div>
                  <h1>Question Bank</h1>
                  <p className="sub">
                    Solve practice questions from your program&apos;s question bank. Earn 5 pts (Easy), 10 pts (Medium), or 15 pts (Hard).
                  </p>
                </div>
                <span className="pill">● {livePoints} pts total</span>
              </div>
              <CandidateQuestionBankPanel />
            </section>
          )}

          {visitedTabs.leaderboard && (
            <section style={{ display: tab === "leaderboard" ? "block" : "none" }}>
              <div className="page-head">
                <div>
                  <div className="eyebrow">COMMUNITY RANKINGS</div>
                  <h1>Leaderboard</h1>
                  <p className="sub">
                    Live standings combining Task points and Question Bank points.
                  </p>
                </div>
                <span className="pill">● {livePoints} pts</span>
              </div>
              <PointsLeaderboardPanel programId={profile.program_id ?? ""} />
            </section>
          )}

          {visitedTabs.worldview && (
            <section style={{ display: tab === "worldview" ? "block" : "none" }}>
              <div className="page-head">
                <div>
                  <div className="eyebrow">GLOBAL DIRECTORY</div>
                  <h1>Worldview</h1>
                  <p className="sub">
                    Explore every member across all programs — candidates, admins, and superadmins.
                  </p>
                </div>
                <span className="pill">🌐 All Programs</span>
              </div>
              <WorldviewPanel />
            </section>
          )}

          {visitedTabs.chat && (
            <section style={{ display: tab === "chat" ? "block" : "none" }}>
              <div className="page-head">
                <div>
                  <div className="eyebrow">PROGRAM DISCUSSION</div>
                  <h1>Program Chat</h1>
                  <p className="sub">
                    Chat live with everyone in your program about tasks, questions, or anything else.
                  </p>
                </div>
                <span className="pill">● Live Chat</span>
              </div>
              <ProgramChatPanel
                isAdmin={profile.role === "admin" || profile.role === "superadmin"}
                defaultProgramId={profile.program_id ?? ""}
                defaultProgramName={profile.programs?.name ?? ""}
              />
            </section>
          )}

          {(tab === "live" || inLiveCall) && (
            <>
              {tab === "live" && (
                <section>
                  <div className="page-head">
                    <div>
                      <div className="eyebrow">REALTIME COLLABORATION</div>
                      <h1>Live Room</h1>
                      <p className="sub">
                        Voice chat, HD camera, and 1080p screen sharing scoped to your program.
                      </p>
                    </div>
                    <span className="pill">● LiveKit Cloud</span>
                  </div>
                </section>
              )}
              <LiveRoomPanel
                key="candidate-live-room-panel"
                isAdmin={profile.role === "admin" || profile.role === "superadmin"}
                defaultProgramId={profile.program_id ?? ""}
                defaultProgramName={profile.programs?.name ?? ""}
                isDocked={tab !== "live" && inLiveCall}
                onCallStateChange={setInLiveCall}
                onReturnToRoom={() => setTab("live")}
              />
            </>
          )}
        </div>
      </main>
    </div>
  );
}
