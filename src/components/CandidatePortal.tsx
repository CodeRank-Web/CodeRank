"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import SignOutButton from "@/components/SignOutButton";
import LiveRoomPanel from "@/components/LiveRoomPanel";
import CandidateTasksPanel from "@/components/CandidateTasksPanel";
import PointsLeaderboardPanel from "@/components/PointsLeaderboardPanel";
import CandidateQuestionBankPanel from "@/components/CandidateQuestionBankPanel";
import ProgramChatPanel from "@/components/ProgramChatPanel";
import type { Profile, CandidateWindow } from "@/lib/types";

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .map((x) => x[0]?.toUpperCase())
    .slice(0, 2)
    .join("") || "CR";
}

export default function CandidatePortal({ profile }: { profile: Profile }) {
  const [tab, setTab] = useState<"assessments" | "tasks" | "questions" | "leaderboard" | "chat" | "live">("tasks");
  const [windows, setWindows] = useState<CandidateWindow[]>([]);
  const [leaderboard, setLeaderboard] = useState<Profile[]>([]);
  const [serverNow, setServerNow] = useState<number>(Date.now());
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [aRes, lRes] = await Promise.all([
        fetch("/api/portal/assessments"),
        fetch("/api/leaderboard"),
      ]);
      if (aRes.ok) {
        const d = await aRes.json();
        setWindows(d.windows ?? []);
        if (d.serverTime) setServerNow(new Date(d.serverTime).getTime());
      }
      if (lRes.ok) {
        const d = await lRes.json();
        setLeaderboard(d.leaderboard ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const maxPoints = Math.max(100, ...leaderboard.map((l) => l.points));

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="logo">C</div> CodeRank
        </div>

        <div className="nav">
          <div className="nav-label">Candidate Portal</div>
          <button
            className={tab === "tasks" ? "active" : ""}
            onClick={() => setTab("tasks")}
          >
            <span className="ico">📋</span> My tasks
          </button>
          <button
            className={tab === "questions" ? "active" : ""}
            onClick={() => setTab("questions")}
          >
            <span className="ico">💻</span> Question bank
          </button>
          <button
            className={tab === "leaderboard" ? "active" : ""}
            onClick={() => setTab("leaderboard")}
          >
            <span className="ico">♛</span> Leaderboard
          </button>
          <button
            className={tab === "chat" ? "active" : ""}
            onClick={() => setTab("chat")}
          >
            <span className="ico">💬</span> Program chat
          </button>
          <button
            className={tab === "live" ? "active" : ""}
            onClick={() => setTab("live")}
          >
            <span className="ico">🎙</span> Live room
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

        <div className="admin-chip">
          <div className="avatar">{initials(profile.full_name)}</div>
          <div style={{ minWidth: 0 }}>
            <strong style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis" }}>
              {profile.full_name}
            </strong>
            <small>{profile.rank_title} · {profile.points} pts</small>
          </div>
        </div>
      </aside>

      <main>
        <header className="topbar">
          <div className="crumb">
            CodeRank <span style={{ color: "#53627d" }}>/</span>{" "}
            <strong>
              {tab === "assessments"
                ? "My Assessments"
                : tab === "tasks"
                ? "My Tasks"
                : tab === "questions"
                ? "Question Bank"
                : tab === "leaderboard"
                ? "Leaderboard"
                : tab === "chat"
                ? "Program Chat"
                : "Live Room"}
            </strong>
          </div>
          <div className="top-actions">
            <span className="pill">{profile.rank_title}</span>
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
          <button className={tab === "leaderboard" ? "active" : ""} onClick={() => setTab("leaderboard")}>
            Leaderboard
          </button>
          <button className={tab === "chat" ? "active" : ""} onClick={() => setTab("chat")}>
            Program chat
          </button>
          <button className={tab === "live" ? "active" : ""} onClick={() => setTab("live")}>
            Live room
          </button>
        </div>

        <div className="content">
          {tab === "assessments" && (
            <section>
              <div className="page-head">
                <div>
                  <div className="eyebrow">MEMBER WORKSPACE</div>
                  <h1>Hello, {profile.full_name.split(" ")[0]}</h1>
                  <p className="sub">Open any live assessment window to launch the coding environment.</p>
                </div>
                <button className="btn secondary" onClick={load}>↻ Refresh</button>
              </div>

              <div className="stats" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
                <div className="card">
                  <div className="stat-top">Current rank <span>♛</span></div>
                  <div className="stat-num" style={{ fontSize: 23, color: "var(--cyan)" }}>
                    {profile.rank_title}
                  </div>
                </div>
                <div className="card">
                  <div className="stat-top">Total points <span>★</span></div>
                  <div className="stat-num">{profile.points}</div>
                </div>
                <div className="card">
                  <div className="stat-top">Completed rounds <span>✓</span></div>
                  <div className="stat-num">{profile.completed_assessments}</div>
                </div>
              </div>

              <div className="panel">
                <h3>Assigned coding assessments</h3>
                <p className="hint">Each window opens and closes automatically based on server time.</p>

                {loading ? (
                  <div className="empty">Loading your schedule...</div>
                ) : windows.length === 0 ? (
                  <div className="empty">No assessments have been assigned to you yet.</div>
                ) : (
                  <div className="list">
                    {windows.map((w) => {
                      const starts = new Date(w.starts_at).getTime();
                      const ends = new Date(w.ends_at).getTime();
                      const isOpen =
                        w.status !== "Submitted" && serverNow >= starts && serverNow <= ends;
                      const isUpcoming = w.status !== "Submitted" && serverNow < starts;

                      return (
                        <div className="list-item" key={w.id}>
                          <div>
                            <strong>{w.assessments?.name ?? "Coding Assessment"}</strong>
                            <small>
                              Window: {new Date(w.starts_at).toLocaleString()} →{" "}
                              {new Date(w.ends_at).toLocaleString()} ·{" "}
                              {w.assessments?.duration_minutes ?? 60} min
                            </small>
                          </div>
                          <div className="actions">
                            <span
                              className={`status ${
                                w.status === "Submitted"
                                  ? "approved"
                                  : isOpen
                                  ? "approved"
                                  : isUpcoming
                                  ? "pending"
                                  : "rejected"
                              }`}
                            >
                              {w.status === "Submitted"
                                ? "SUBMITTED"
                                : isOpen
                                ? "OPEN NOW"
                                : isUpcoming
                                ? "UPCOMING"
                                : "EXPIRED"}
                            </span>
                            {isOpen && (
                              <Link href={`/portal/assessment/${w.id}`} className="btn small">
                                {w.status === "In Progress" ? "Resume →" : "Start →"}
                              </Link>
                            )}
                            {w.status === "Submitted" && (
                              <Link href={`/portal/assessment/${w.id}`} className="btn secondary small">
                                View results
                              </Link>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          )}

          {tab === "leaderboard" && (
            <section>
              <div className="page-head">
                <div>
                  <div className="eyebrow">COMMUNITY RANKINGS</div>
                  <h1>Leaderboard</h1>
                  <p className="sub">Live standings across all graded community assessments.</p>
                </div>
              </div>
              <PointsLeaderboardPanel programId={profile.program_id ?? ""} />

              <div className="panel">
                {leaderboard.map((c, i) => (
                  <div
                    className="leader"
                    key={c.id}
                    style={
                      c.id === profile.id
                        ? { background: "#17243f", borderRadius: 10, padding: "12px 10px" }
                        : undefined
                    }
                  >
                    <div className="medal">{i === 0 ? "♛" : i + 1}</div>
                    <div className="person">
                      <div className="mini">{initials(c.full_name)}</div>
                      <div>
                        <strong>
                          {c.full_name} {c.id === profile.id ? "(You)" : ""}
                        </strong>
                        <small className="muted" style={{ display: "block" }}>
                          {c.rank_title} · {c.completed_assessments} assessments
                        </small>
                      </div>
                    </div>
                    <div className="progress">
                      <span
                        style={{
                          width: `${Math.min(100, Math.round((c.points / maxPoints) * 100))}%`,
                        }}
                      />
                    </div>
                    <div className="rank">{c.points} pts</div>
                  </div>
                ))}
                {leaderboard.length === 0 && (
                  <div className="empty">No ranked members yet.</div>
                )}
              </div>
            </section>
          )}

          {tab === "tasks" && (
            <section>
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
          {tab === "questions" && (
            <section>
              <div className="page-head">
                <div>
                  <div className="eyebrow">PRACTICE &amp; PROBLEM SOLVING</div>
                  <h1>Question Bank</h1>
                  <p className="sub">
                    Solve practice questions from your program&apos;s question bank. Questions are read-only for candidates.
                  </p>
                </div>
                <span className="pill">● Read-only</span>
              </div>
              <CandidateQuestionBankPanel />
            </section>
          )}
          {tab === "chat" && (
            <section>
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
              <LiveRoomPanel
                isAdmin={profile.role === "admin" || profile.role === "superadmin"}
                defaultProgramId={profile.program_id ?? ""}
                defaultProgramName={profile.programs?.name ?? ""}
              />
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
