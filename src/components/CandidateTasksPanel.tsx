"use client";

import { useState, useEffect, useCallback, useMemo } from "react";

interface CandidateTaskItem {
  assignmentId: string;
  taskId: string;
  title: string;
  description: string;
  points: number;
  startsAt: string;
  dueAt: string;
  requiresZip: boolean;
  expectedZipName: string | null;
  allocatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
  status: "scheduled" | "in_progress" | "completed";
  delayMinutes: number;
  penaltyPoints: number;
  currentPoints: number;
  awardedPoints: number;
  submissionFileName: string | null;
  submissionUploadedAt: string | null;
  isNotStartedYet: boolean;
  isOverdue: boolean;
}

type SortBy = "allocated_at" | "points";
type SortOrder = "desc" | "asc";
type StatusFilter = "all" | "pending" | "completed";

export default function CandidateTasksPanel() {
  const [tasks, setTasks] = useState<CandidateTaskItem[]>([]);
  const [totalPoints, setTotalPoints] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<Record<string, File | null>>({});

  const [sortBy, setSortBy] = useState<SortBy>("allocated_at");
  const [sortOrder, setSortOrder] = useState<SortOrder>("desc");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const loadTasks = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/candidate/tasks", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to load your allocated tasks.");
        return;
      }
      setTasks(data.tasks || []);
      setTotalPoints(data.totalPoints || 0);
    } catch {
      setErrorMsg("Network error while loading tasks.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  async function handleAction(item: CandidateTaskItem, action: "start" | "complete") {
    setBusyId(`${action}-${item.assignmentId}`);
    setErrorMsg(null);
    setNoticeMsg(null);

    try {
      let res: Response;

      if (action === "complete" && item.requiresZip) {
        const file = selectedFiles[item.assignmentId];
        if (!file) {
          setErrorMsg(
            item.expectedZipName
              ? `Please select "${item.expectedZipName}" before completing this task.`
              : "Please select a .zip file before completing this task."
          );
          setBusyId(null);
          return;
        }
        const formData = new FormData();
        formData.append("assignmentId", item.assignmentId);
        formData.append("action", "complete");
        formData.append("file", file);

        res = await fetch("/api/candidate/tasks", {
          method: "POST",
          body: formData,
        });
      } else {
        res = await fetch("/api/candidate/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ assignmentId: item.assignmentId, action }),
        });
      }

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not update task.");
        return;
      }

      if (action === "complete") {
        setSelectedFiles((prev) => ({ ...prev, [item.assignmentId]: null }));
        setNoticeMsg(
          data.penaltyPoints > 0
            ? `Completed "${item.title}"! Awarded ${data.awardedPoints} pts (-${data.penaltyPoints} late penalty).`
            : `Completed "${item.title}" on time! Awarded ${data.awardedPoints} pts.`
        );
      } else {
        setNoticeMsg(`Started "${item.title}".`);
      }
      await loadTasks();
    } catch {
      setErrorMsg("Network error while updating task.");
    } finally {
      setBusyId(null);
    }
  }

  const visibleTasks = useMemo(() => {
    const filtered = tasks.filter((t) => {
      if (statusFilter === "pending") return t.status !== "completed";
      if (statusFilter === "completed") return t.status === "completed";
      return true;
    });

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortBy === "points") {
        cmp = a.points - b.points;
      } else {
        cmp = new Date(a.allocatedAt).getTime() - new Date(b.allocatedAt).getTime();
      }
      return sortOrder === "asc" ? cmp : -cmp;
    });
  }, [tasks, sortBy, sortOrder, statusFilter]);

  const completedCount = tasks.filter((t) => t.status === "completed").length;
  const pendingCount = tasks.length - completedCount;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {/* Summary Stats */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
          gap: 12,
        }}
      >
        <div className="panel" style={{ padding: 14 }}>
          <small className="muted">Total Points Earned</small>
          <div style={{ fontSize: 24, fontWeight: 700, marginTop: 4 }}>{totalPoints} pts</div>
        </div>
        <div className="panel" style={{ padding: 14 }}>
          <small className="muted">Pending Tasks</small>
          <div style={{ fontSize: 24, fontWeight: 700, marginTop: 4 }}>{pendingCount}</div>
        </div>
        <div className="panel" style={{ padding: 14 }}>
          <small className="muted">Completed Tasks</small>
          <div style={{ fontSize: 24, fontWeight: 700, marginTop: 4 }}>{completedCount}</div>
        </div>
      </div>

      {noticeMsg && (
        <div
          style={{
            padding: "10px 14px",
            borderRadius: 10,
            background: "rgba(34, 197, 94, 0.12)",
            border: "1px solid rgba(34, 197, 94, 0.35)",
            color: "#86efac",
            fontSize: 13,
          }}
        >
          {noticeMsg}
        </div>
      )}

      {errorMsg && (
        <div
          style={{
            padding: "10px 14px",
            borderRadius: 10,
            background: "rgba(244, 63, 94, 0.12)",
            border: "1px solid rgba(244, 63, 94, 0.35)",
            color: "#fda4af",
            fontSize: 13,
          }}
        >
          {errorMsg}
        </div>
      )}

      {/* Sort & Filter Controls */}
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
          <div className="actions" style={{ gap: 8, flexWrap: "wrap" }}>
            <select
              aria-label="Sort tasks by"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortBy)}
              style={{
                background: "#080d18",
                color: "var(--text)",
                border: "1px solid var(--line)",
                borderRadius: 8,
                padding: "7px 10px",
                fontSize: 13,
              }}
            >
              <option value="allocated_at">Sort by: Time of allocation</option>
              <option value="points">Sort by: Points</option>
            </select>

            <select
              aria-label="Sort direction"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as SortOrder)}
              style={{
                background: "#080d18",
                color: "var(--text)",
                border: "1px solid var(--line)",
                borderRadius: 8,
                padding: "7px 10px",
                fontSize: 13,
              }}
            >
              <option value="desc">
                {sortBy === "points" ? "Highest points first" : "Newest allocated first"}
              </option>
              <option value="asc">
                {sortBy === "points" ? "Lowest points first" : "Oldest allocated first"}
              </option>
            </select>

            <select
              aria-label="Filter status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              style={{
                background: "#080d18",
                color: "var(--text)",
                border: "1px solid var(--line)",
                borderRadius: 8,
                padding: "7px 10px",
                fontSize: 13,
              }}
            >
              <option value="all">All tasks</option>
              <option value="pending">Pending only</option>
              <option value="completed">Completed only</option>
            </select>
          </div>

          <button className="btn secondary small" onClick={loadTasks} disabled={loading}>
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>

        {loading && tasks.length === 0 ? (
          <div className="empty">Loading your tasks...</div>
        ) : visibleTasks.length === 0 ? (
          <div className="empty">No tasks allocated to you yet.</div>
        ) : (
          <div style={{ display: "grid", gap: 12 }}>
            {visibleTasks.map((t) => {
              const pickedFile = selectedFiles[t.assignmentId] ?? null;
              return (
                <div
                  key={t.assignmentId}
                  style={{
                    padding: 16,
                    borderRadius: 12,
                    background: "#080d18",
                    border: t.isOverdue
                      ? "1px solid rgba(244, 63, 94, 0.45)"
                      : "1px solid var(--line)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: 12,
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 240 }}>
                      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                        <strong style={{ fontSize: 16 }}>{t.title}</strong>
                        <span className="pill" style={{ fontWeight: 700 }}>
                          {t.status === "completed"
                            ? `Earned ${t.awardedPoints} / ${t.points} pts`
                            : `${t.points} pts`}
                        </span>
                        <span
                          className="pill"
                          style={
                            t.isOverdue
                              ? {
                                  background: "rgba(244, 63, 94, 0.16)",
                                  color: "#fda4af",
                                  borderColor: "rgba(244, 63, 94, 0.4)",
                                }
                              : undefined
                          }
                        >
                          {t.status === "completed"
                            ? "Completed"
                            : t.isOverdue
                            ? `Overdue (${t.delayMinutes}m late)`
                            : t.isNotStartedYet
                            ? "Upcoming"
                            : t.status === "in_progress"
                            ? "In Progress"
                            : "Assigned"}
                        </span>
                        {t.requiresZip && (
                          <span
                            className="pill"
                            style={{
                              background: "rgba(59, 130, 246, 0.16)",
                              color: "#93c5fd",
                              borderColor: "rgba(59, 130, 246, 0.4)",
                            }}
                          >
                            📦 Upload {t.expectedZipName || ".zip"} required
                          </span>
                        )}
                      </div>

                      <p
                        style={{
                          margin: "10px 0",
                          fontSize: 13,
                          color: "#cbd5e1",
                          lineHeight: 1.55,
                          whiteSpace: "pre-wrap",
                        }}
                      >
                        {t.description}
                      </p>

                      <div style={{ fontSize: 12, color: "#94a3b8", display: "grid", gap: 3 }}>
                        <div>Allocated: {new Date(t.allocatedAt).toLocaleString()}</div>
                        <div>
                          Time Slot: {new Date(t.startsAt).toLocaleString()} →{" "}
                          <strong style={{ color: "#e6edf7" }}>
                            {new Date(t.dueAt).toLocaleString()}
                          </strong>
                        </div>
                        {t.status !== "completed" && t.isOverdue && (
                          <div style={{ color: "#fda4af" }}>
                            Late penalty active (-1 pt / 15 mins): currently -{t.penaltyPoints} pts (
                            <strong>{t.currentPoints} pts</strong> if completed now)
                          </div>
                        )}
                        {t.status === "completed" && t.completedAt && (
                          <div>
                            Completed: {new Date(t.completedAt).toLocaleString()}
                            {t.penaltyPoints > 0
                              ? ` (-${t.penaltyPoints} late penalty)`
                              : " (On time)"}
                            {t.submissionFileName ? ` · Uploaded: ${t.submissionFileName}` : ""}
                          </div>
                        )}
                      </div>
                    </div>

                    {t.status !== "completed" && (
                      <div
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 8,
                          alignItems: "flex-end",
                          minWidth: t.requiresZip ? 240 : undefined,
                        }}
                      >
                        {t.requiresZip && (
                          <div style={{ width: "100%" }}>
                            <label
                              style={{
                                display: "block",
                                fontSize: 12,
                                color: "#93c5fd",
                                marginBottom: 4,
                              }}
                            >
                              {t.expectedZipName
                                ? `Upload "${t.expectedZipName}" to complete:`
                                : "Upload .zip file to complete:"}
                            </label>
                            <input
                              type="file"
                              accept=".zip,application/zip,application/x-zip-compressed"
                              disabled={t.isNotStartedYet || busyId !== null}
                              onChange={(e) => {
                                const file = e.target.files?.[0] ?? null;
                                setSelectedFiles((prev) => ({
                                  ...prev,
                                  [t.assignmentId]: file,
                                }));
                              }}
                              style={{
                                fontSize: 12,
                                color: "#cbd5e1",
                                maxWidth: 240,
                              }}
                            />
                          </div>
                        )}

                        <div className="actions" style={{ gap: 8, flexWrap: "wrap" }}>
                          {t.status === "scheduled" && (
                            <button
                              type="button"
                              className="btn secondary small"
                              disabled={t.isNotStartedYet || busyId !== null}
                              onClick={() => handleAction(t, "start")}
                            >
                              {busyId === `start-${t.assignmentId}` ? "Starting..." : "Start Task"}
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn success small"
                            disabled={
                              t.isNotStartedYet ||
                              busyId !== null ||
                              (t.requiresZip && !pickedFile)
                            }
                            onClick={() => handleAction(t, "complete")}
                          >
                            {busyId === `complete-${t.assignmentId}`
                              ? t.requiresZip
                                ? "Uploading..."
                                : "Submitting..."
                              : t.requiresZip
                              ? "Upload .zip & Complete"
                              : "Mark Completed"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
