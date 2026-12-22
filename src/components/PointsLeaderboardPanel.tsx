"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { downloadCsv } from "@/lib/csvExport";
import { fetchAndCacheJson, getCachedJson } from "@/lib/clientCache";

interface LeaderboardEntry {
  rank: number;
  candidateId: string;
  fullName: string;
  email: string;
  programName: string;
  taskPoints: number;
  questionPoints: number;
  solvedQuestions: number;
  totalPoints: number;
  completedCount: number;
  assignedCount: number;
  totalPenalty: number;
}

interface PointsLeaderboardPanelProps {
  programId?: string;
  isAdmin?: boolean;
}

export default function PointsLeaderboardPanel({
  programId = "",
  isAdmin = false,
}: PointsLeaderboardPanelProps) {
  const endpoint = programId
    ? `/api/leaderboard/points?programId=${encodeURIComponent(programId)}`
    : "/api/leaderboard/points";

  const [entries, setEntries] = useState<LeaderboardEntry[]>(() => {
    const cached = getCachedJson<{ leaderboard?: LeaderboardEntry[] }>(endpoint, 120_000);
    return cached?.leaderboard ?? [];
  });
  const [loading, setLoading] = useState<boolean>(() => {
    const cached = getCachedJson<{ leaderboard?: LeaderboardEntry[] }>(endpoint, 120_000);
    return !cached;
  });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const silentNextRef = useRef(false);
  const loadLeaderboard = useCallback(async () => {
    const isSilent = silentNextRef.current;
    silentNextRef.current = false;

    const cached = getCachedJson<{ leaderboard?: LeaderboardEntry[] }>(endpoint, 120_000);
    if (cached && !isSilent) {
      setEntries(cached.leaderboard || []);
      setLoading(false);
    } else if (!isSilent) {
      setLoading(true);
    }

    setErrorMsg(null);
    try {
      const data = await fetchAndCacheJson<{ leaderboard?: LeaderboardEntry[] }>(endpoint, {
        force: isSilent,
        freshMs: 12_000,
      });
      setEntries(data.leaderboard || []);
    } catch (err) {
      if (!cached) {
        setErrorMsg(
          err instanceof Error ? err.message : "Network error while loading points leaderboard."
        );
      }
    } finally {
      setLoading(false);
    }
  }, [endpoint]);

  useEffect(() => {
    loadLeaderboard();
  }, [loadLeaderboard]);

  useEffect(() => {
    const onRefresh = (e: Event) => {
      const scopes = (e as CustomEvent<{ scopes?: string[] }>).detail?.scopes;
      if (!scopes || scopes.includes("leaderboard")) {
        silentNextRef.current = true;
        void loadLeaderboard();
      }
    };
    window.addEventListener("coderank:refresh", onRefresh);
    return () => window.removeEventListener("coderank:refresh", onRefresh);
  }, [loadLeaderboard]);

  return (
    <div className="panel" style={{ marginBottom: 18 }}>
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
          <h3 style={{ margin: 0 }}>Points Leaderboard</h3>
          <small className="muted">
            Combined Task points (-1 pt / 15m late) + Question Bank points (Easy 5 · Medium 10 · Hard 15).
          </small>
        </div>
        <div className="actions" style={{ gap: 8 }}>
          {entries.length > 0 && (
            <button
              type="button"
              className="btn secondary small"
              onClick={() =>
                downloadCsv(
                  `coderank-leaderboard-${new Date().toISOString().slice(0, 10)}.csv`,
                  [
                    "Rank",
                    "Candidate",
                    ...(isAdmin ? ["Email", "Program"] : []),
                    "Task Points",
                    "Tasks Completed",
                    "Tasks Assigned",
                    "Question Bank Points",
                    "Questions Solved",
                    "Late Penalty",
                    "Total Points",
                  ],
                  entries.map((r) => [
                    r.rank,
                    r.fullName,
                    ...(isAdmin ? [r.email, r.programName] : []),
                    r.taskPoints,
                    r.completedCount,
                    r.assignedCount,
                    r.questionPoints,
                    r.solvedQuestions,
                    r.totalPenalty,
                    r.totalPoints,
                  ])
                )
              }
            >
              ⬇ Export CSV
            </button>
          )}
          <button className="btn secondary small" onClick={loadLeaderboard} disabled={loading}>
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div style={{ color: "var(--rose)", fontSize: 13, marginBottom: 10 }}>{errorMsg}</div>
      )}

      {loading && entries.length === 0 ? (
        <div style={{ display: "grid", gap: 10 }} aria-busy="true" aria-label="Loading rankings">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="skeleton skeleton-row" />
            ))}
          </div>
      ) : entries.length === 0 ? (
        <div className="empty">No ranked candidates yet.</div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid var(--line)" }}>
                <th style={{ padding: "10px 8px", width: 64 }}>Rank</th>
                <th style={{ padding: "10px 8px" }}>Candidate</th>
                {isAdmin && <th style={{ padding: "10px 8px" }}>Program</th>}
                <th style={{ padding: "10px 8px" }}>Tasks</th>
                <th style={{ padding: "10px 8px" }}>Question Bank</th>
                <th style={{ padding: "10px 8px" }}>Late Penalty</th>
                <th style={{ padding: "10px 8px", textAlign: "right" }}>Total Points</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((row) => (
                <tr key={row.candidateId} style={{ borderBottom: "1px solid var(--line)" }}>
                  <td style={{ padding: "10px 8px", fontWeight: 700 }}>
                    {row.rank === 1
                      ? "🥇 #1"
                      : row.rank === 2
                      ? "🥈 #2"
                      : row.rank === 3
                      ? "🥉 #3"
                      : `#${row.rank}`}
                  </td>
                  <td style={{ padding: "10px 8px" }}>
                    <div style={{ fontWeight: 600 }}>{row.fullName}</div>
                    {isAdmin && row.email && <small className="muted">{row.email}</small>}
                  </td>
                  {isAdmin && (
                    <td style={{ padding: "10px 8px" }}>
                      <span className="pill">{row.programName}</span>
                    </td>
                  )}
                  <td style={{ padding: "10px 8px" }}>
                    {row.taskPoints} pts{" "}
                    <small className="muted">
                      ({row.completedCount}/{row.assignedCount})
                    </small>
                  </td>
                  <td style={{ padding: "10px 8px" }}>
                    {row.questionPoints} pts{" "}
                    <small className="muted">({row.solvedQuestions} solved)</small>
                  </td>
                  <td style={{ padding: "10px 8px", color: row.totalPenalty > 0 ? "#fda4af" : "inherit" }}>
                    {row.totalPenalty > 0 ? `-${row.totalPenalty} pts` : "0"}
                  </td>
                  <td style={{ padding: "10px 8px", textAlign: "right", fontWeight: 700, fontSize: 15 }}>
                    {row.totalPoints} pts
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
