"use client";

import { useState, useEffect, useCallback, useMemo, useRef, type CSSProperties } from "react";
import { fetchAndCacheJson, getCachedJson } from "@/lib/clientCache";

interface WorldviewProgram {
  id: string;
  name: string;
  slug: string;
}

interface WorldviewUser {
  id: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  role: string;
  programId: string | null;
  programName: string;
  rankTitle: string;
  totalPoints: number;
  taskPoints: number;
  questionPoints: number;
  solvedQuestions: number;
  completedTasks: number;
  globalRank: number | null;
  joinedAt: string | null;
}

interface WorldviewResponse {
  currentUserId: string;
  programs: WorldviewProgram[];
  stats: {
    totalUsers: number;
    totalCandidates: number;
    totalAdmins: number;
    totalPrograms: number;
  };
  users: WorldviewUser[];
}

const WORLDVIEW_ENDPOINT = "/api/worldview";

function initials(name: string): string {
  return (
    name
      .split(" ")
      .filter(Boolean)
      .map((part) => part[0]?.toUpperCase())
      .slice(0, 2)
      .join("") || "U"
  );
}

function roleLabel(role: string): string {
  if (role === "superadmin") return "Superadmin";
  if (role === "admin") return "Admin";
  return "Candidate";
}

function roleBadgeStyle(role: string): CSSProperties {
  if (role === "superadmin") {
    return {
      background: "rgba(245, 158, 11, 0.16)",
      color: "#fbbf24",
      border: "1px solid rgba(245, 158, 11, 0.35)",
    };
  }
  if (role === "admin") {
    return {
      background: "rgba(56, 189, 248, 0.16)",
      color: "#38bdf8",
      border: "1px solid rgba(56, 189, 248, 0.35)",
    };
  }
  return {
    background: "rgba(34, 197, 94, 0.14)",
    color: "#4ade80",
    border: "1px solid rgba(34, 197, 94, 0.3)",
  };
}

export default function WorldviewPanel() {
  const initial = getCachedJson<WorldviewResponse>(WORLDVIEW_ENDPOINT, 120_000);

  const [data, setData] = useState<WorldviewResponse | null>(initial);
  const [loading, setLoading] = useState<boolean>(!initial);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [programFilter, setProgramFilter] = useState<string>("all");
  const [roleFilter, setRoleFilter] = useState<"all" | "candidate" | "staff">("all");
  const [sortBy, setSortBy] = useState<"points" | "name" | "solved" | "newest">("points");

  const silentNextRef = useRef(false);

  const loadWorldview = useCallback(async (force = false) => {
    const isSilent = silentNextRef.current;
    silentNextRef.current = false;

    const cached = getCachedJson<WorldviewResponse>(WORLDVIEW_ENDPOINT, 120_000);
    if (cached && !isSilent && !force) {
      setData(cached);
      setLoading(false);
    } else if (!cached && !isSilent) {
      setLoading(true);
    }

    if (force) setRefreshing(true);
    setErrorMsg(null);

    try {
      const next = await fetchAndCacheJson<WorldviewResponse>(WORLDVIEW_ENDPOINT, {
        force: force || isSilent,
        freshMs: 15_000,
      });
      setData(next);
    } catch (err) {
      if (!cached) {
        setErrorMsg(err instanceof Error ? err.message : "Could not load Worldview directory.");
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadWorldview(false);
  }, [loadWorldview]);

  useEffect(() => {
    const onRefresh = (e: Event) => {
      const scopes = (e as CustomEvent<{ scopes?: string[] }>).detail?.scopes;
      if (!scopes || scopes.includes("worldview") || scopes.includes("leaderboard")) {
        silentNextRef.current = true;
        void loadWorldview(true);
      }
    };
    window.addEventListener("coderank:refresh", onRefresh);
    return () => window.removeEventListener("coderank:refresh", onRefresh);
  }, [loadWorldview]);

  const filteredUsers = useMemo(() => {
    const list = data?.users ?? [];
    const q = search.trim().toLowerCase();

    const matched = list.filter((u) => {
      if (roleFilter === "candidate" && u.role !== "candidate") return false;
      if (roleFilter === "staff" && u.role !== "admin" && u.role !== "superadmin") return false;

      if (programFilter === "__none__") {
        if (u.programId) return false;
      } else if (programFilter !== "all") {
        if (u.programId !== programFilter) return false;
      }

      if (q) {
        const hay = `${u.fullName} ${u.email} ${u.programName} ${u.rankTitle} ${u.role}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    const sorted = [...matched];
    sorted.sort((a, b) => {
      if (sortBy === "points") {
        if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
        if (b.solvedQuestions !== a.solvedQuestions) return b.solvedQuestions - a.solvedQuestions;
        return a.fullName.localeCompare(b.fullName);
      }
      if (sortBy === "solved") {
        if (b.solvedQuestions !== a.solvedQuestions) return b.solvedQuestions - a.solvedQuestions;
        if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
        return a.fullName.localeCompare(b.fullName);
      }
      if (sortBy === "newest") {
        return (b.joinedAt || "").localeCompare(a.joinedAt || "");
      }
      return a.fullName.localeCompare(b.fullName);
    });

    return sorted;
  }, [data?.users, search, programFilter, roleFilter, sortBy]);

  const stats = data?.stats;
  const programs = data?.programs ?? [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Global Stats Strip */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
          gap: 12,
        }}
      >
        <div className="panel" style={{ padding: "14px 16px" }}>
          <div className="muted" style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.6 }}>
            Total Members
          </div>
          <div style={{ fontSize: 24, fontWeight: 700, marginTop: 4 }}>
            {stats ? stats.totalUsers : "—"}
          </div>
        </div>
        <div className="panel" style={{ padding: "14px 16px" }}>
          <div className="muted" style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.6 }}>
            Candidates
          </div>
          <div style={{ fontSize: 24, fontWeight: 700, marginTop: 4, color: "#4ade80" }}>
            {stats ? stats.totalCandidates : "—"}
          </div>
        </div>
        <div className="panel" style={{ padding: "14px 16px" }}>
          <div className="muted" style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.6 }}>
            Admins &amp; Staff
          </div>
          <div style={{ fontSize: 24, fontWeight: 700, marginTop: 4, color: "#38bdf8" }}>
            {stats ? stats.totalAdmins : "—"}
          </div>
        </div>
        <div className="panel" style={{ padding: "14px 16px" }}>
          <div className="muted" style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.6 }}>
            Programs
          </div>
          <div style={{ fontSize: 24, fontWeight: 700, marginTop: 4 }}>
            {stats ? stats.totalPrograms : "—"}
          </div>
        </div>
      </div>

      {/* Filters & Controls */}
      <div className="panel">
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 10,
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 14,
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, flex: 1, minWidth: 240 }}>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, program, or rank..."
              style={{ flex: "1 1 220px", minWidth: 180 }}
            />
            <select
              value={programFilter}
              onChange={(e) => setProgramFilter(e.target.value)}
              style={{ minWidth: 170 }}
            >
              <option value="all">All programs</option>
              {programs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
              <option value="__none__">All Programs / Unassigned</option>
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as "points" | "name" | "solved" | "newest")}
              style={{ minWidth: 150 }}
            >
              <option value="points">Sort: Top Points</option>
              <option value="solved">Sort: Most Solved</option>
              <option value="name">Sort: Name (A–Z)</option>
              <option value="newest">Sort: Newest</option>
            </select>
          </div>

          <div className="actions" style={{ gap: 6, flexWrap: "wrap" }}>
            <button
              type="button"
              className={`btn small ${roleFilter === "all" ? "" : "secondary"}`}
              onClick={() => setRoleFilter("all")}
            >
              All
            </button>
            <button
              type="button"
              className={`btn small ${roleFilter === "candidate" ? "" : "secondary"}`}
              onClick={() => setRoleFilter("candidate")}
            >
              Candidates
            </button>
            <button
              type="button"
              className={`btn small ${roleFilter === "staff" ? "" : "secondary"}`}
              onClick={() => setRoleFilter("staff")}
            >
              Admins
            </button>
            <button
              type="button"
              className="btn secondary small"
              disabled={refreshing}
              onClick={() => void loadWorldview(true)}
            >
              {refreshing ? "Refreshing..." : "↻ Refresh"}
            </button>
          </div>
        </div>

        {errorMsg && (
          <div
            style={{
              padding: "10px 12px",
              borderRadius: 10,
              background: "rgba(239, 68, 68, 0.12)",
              border: "1px solid rgba(239, 68, 68, 0.35)",
              color: "#fca5a5",
              marginBottom: 12,
              fontSize: 13,
            }}
          >
            {errorMsg}
          </div>
        )}

        {loading && !data ? (
          <div style={{ display: "grid", gap: 10 }} aria-busy="true" aria-label="Loading directory">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="skeleton skeleton-row" />
            ))}
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="empty">No members match your current filters.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr
                  style={{
                    textAlign: "left",
                    borderBottom: "1px solid var(--line)",
                    color: "#94a3b8",
                    fontSize: 11,
                    textTransform: "uppercase",
                    letterSpacing: 0.5,
                  }}
                >
                  <th style={{ padding: "10px 8px" }}>Member</th>
                  <th style={{ padding: "10px 8px" }}>Role</th>
                  <th style={{ padding: "10px 8px" }}>Program</th>
                  <th style={{ padding: "10px 8px" }}>Rank</th>
                  <th style={{ padding: "10px 8px", textAlign: "right" }}>Solved</th>
                  <th style={{ padding: "10px 8px", textAlign: "right" }}>Tasks</th>
                  <th style={{ padding: "10px 8px", textAlign: "right" }}>Points</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((u) => {
                  const isMe = u.id === data?.currentUserId;
                  return (
                    <tr
                      key={u.id}
                      style={{
                        borderBottom: "1px solid rgba(148, 163, 184, 0.12)",
                        background: isMe ? "rgba(56, 189, 248, 0.06)" : "transparent",
                      }}
                    >
                      <td style={{ padding: "10px 8px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          {u.avatarUrl ? (
                            <img
                              src={u.avatarUrl}
                              alt={u.fullName}
                              style={{
                                width: 32,
                                height: 32,
                                borderRadius: "50%",
                                objectFit: "cover",
                                flexShrink: 0,
                                border: "1px solid var(--line)",
                              }}
                            />
                          ) : (
                            <div
                              className="avatar"
                              style={{ width: 32, height: 32, fontSize: 12, flexShrink: 0 }}
                            >
                              {initials(u.fullName)}
                            </div>
                          )}
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                              <strong style={{ fontSize: 13 }}>{u.fullName}</strong>
                              {isMe && (
                                <span
                                  style={{
                                    fontSize: 10,
                                    padding: "1px 6px",
                                    borderRadius: 999,
                                    background: "rgba(56, 189, 248, 0.18)",
                                    color: "#38bdf8",
                                    fontWeight: 600,
                                  }}
                                >
                                  You
                                </span>
                              )}
                            </div>
                            <div className="muted" style={{ fontSize: 11 }}>
                              {u.email}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td style={{ padding: "10px 8px" }}>
                        <span
                          style={{
                            ...roleBadgeStyle(u.role),
                            fontSize: 11,
                            fontWeight: 600,
                            padding: "2px 8px",
                            borderRadius: 999,
                            whiteSpace: "nowrap",
                          }}
                        >
                          {roleLabel(u.role)}
                        </span>
                      </td>
                      <td style={{ padding: "10px 8px" }}>
                        <span className="pill" style={{ fontSize: 11 }}>
                          {u.programName}
                        </span>
                      </td>
                      <td style={{ padding: "10px 8px" }}>
                        <span>{u.rankTitle}</span>
                        {u.globalRank ? (
                          <small className="muted" style={{ marginLeft: 6 }}>
                            #{u.globalRank}
                          </small>
                        ) : null}
                      </td>
                      <td style={{ padding: "10px 8px", textAlign: "right" }}>
                        {u.role === "candidate" ? u.solvedQuestions : "—"}
                      </td>
                      <td style={{ padding: "10px 8px", textAlign: "right" }}>
                        {u.role === "candidate" ? u.completedTasks : "—"}
                      </td>
                      <td style={{ padding: "10px 8px", textAlign: "right", fontWeight: 700 }}>
                        {u.role === "candidate" ? `${u.totalPoints} pts` : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
