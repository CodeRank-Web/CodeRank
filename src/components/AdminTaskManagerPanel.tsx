"use client";

import { useState, useEffect, useCallback, useRef, type FormEvent } from "react";
import ConfirmModal from "@/components/ConfirmModal";
import { fetchAndCacheJson, getCachedJson } from "@/lib/clientCache";

interface ProgramOption {
  id: string;
  name: string;
}

interface CandidateOption {
  id: string;
  full_name: string | null;
  email: string | null;
  program_id: string | null;
}

interface TaskAssignmentItem {
  id: string;
  candidate_id: string;
  candidateName: string;
  candidateEmail: string;
  status: "scheduled" | "in_progress" | "completed" | "cancelled";
  allocated_at: string;
  completed_at: string | null;
  delay_minutes: number;
  penalty_points: number;
  awarded_points: number;
  livePenaltyPoints: number;
  livePotentialPoints: number;
  isOverdue: boolean;
  submission_file_name: string | null;
  submission_file_path: string | null;
  submission_file_size: number | null;
}

interface ManagedTask {
  id: string;
  program_id: string;
  programName: string;
  title: string;
  description: string;
  points: number;
  starts_at: string;
  due_at: string;
  assign_scope: "all" | "selected";
  requires_zip: boolean;
  expected_zip_name: string | null;
  created_at: string;
  assignments: TaskAssignmentItem[];
}

function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

interface TaskManagerPayload {
  programs?: ProgramOption[];
  candidates?: CandidateOption[];
  tasks?: ManagedTask[];
}

export default function AdminTaskManagerPanel({
  defaultProgramId = "",
}: {
  defaultProgramId?: string;
}) {
  const endpoint = defaultProgramId
    ? `/api/admin/tasks?programId=${encodeURIComponent(defaultProgramId)}`
    : "/api/admin/tasks";

  const [programs, setPrograms] = useState<ProgramOption[]>(() => {
    const cached = getCachedJson<TaskManagerPayload>(endpoint, 120_000);
    return cached?.programs ?? [];
  });
  const [candidates, setCandidates] = useState<CandidateOption[]>(() => {
    const cached = getCachedJson<TaskManagerPayload>(endpoint, 120_000);
    return cached?.candidates ?? [];
  });
  const [tasks, setTasks] = useState<ManagedTask[]>(() => {
    const cached = getCachedJson<TaskManagerPayload>(endpoint, 120_000);
    return cached?.tasks ?? [];
  });
  const [loading, setLoading] = useState<boolean>(() => {
    const cached = getCachedJson<TaskManagerPayload>(endpoint, 120_000);
    return !cached;
  });
  const [submitting, setSubmitting] = useState(false);
  const [deleteTaskTarget, setDeleteTaskTarget] = useState<ManagedTask | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Create form state
  const [programId, setProgramId] = useState(defaultProgramId);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [points, setPoints] = useState("20");
  const [startsAt, setStartsAt] = useState(() => toLocalDateTimeInput(new Date()));
  const [dueAt, setDueAt] = useState(() =>
    toLocalDateTimeInput(new Date(Date.now() + 2 * 60 * 60 * 1000))
  );
  const [assignScope, setAssignScope] = useState<"all" | "selected">("all");
  const [selectedCandidateIds, setSelectedCandidateIds] = useState<string[]>([]);
  const [requiresZip, setRequiresZip] = useState(false);
  const [expectedZipName, setExpectedZipName] = useState("");
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);

  useEffect(() => {
    if (defaultProgramId) {
      setProgramId(defaultProgramId);
    }
  }, [defaultProgramId]);

  const forceNextRef = useRef(false);
  const silentNextRef = useRef(false);

  const loadData = useCallback(async () => {
    const force = forceNextRef.current;
    const isSilent = silentNextRef.current;
    forceNextRef.current = false;
    silentNextRef.current = false;

    const cached = getCachedJson<TaskManagerPayload>(endpoint, 120_000);
    if (cached && !isSilent && !force) {
      const progList = cached.programs || [];
      setPrograms(progList);
      setCandidates(cached.candidates || []);
      setTasks(cached.tasks || []);
      setProgramId((prev) => prev || defaultProgramId || (progList[0]?.id ?? ""));
      setLoading(false);
    } else if (!isSilent) {
      setLoading(true);
    }

    setErrorMsg(null);
    try {
      const data = await fetchAndCacheJson<TaskManagerPayload>(endpoint, {
        force: force || isSilent,
        freshMs: 12_000,
      });
      const progList: ProgramOption[] = data.programs || [];
      setPrograms(progList);
      setCandidates(data.candidates || []);
      setTasks(data.tasks || []);
      setProgramId((prev) => prev || defaultProgramId || (progList[0]?.id ?? ""));
    } catch (err) {
      if (!cached) {
        setErrorMsg(
          err instanceof Error ? err.message : "Network error while loading tasks."
        );
      }
    } finally {
      setLoading(false);
    }
  }, [endpoint, defaultProgramId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const onRefresh = (e: Event) => {
      const scopes = (e as CustomEvent<{ scopes?: string[] }>).detail?.scopes;
      if (!scopes || scopes.includes("tasks")) {
        silentNextRef.current = true;
        forceNextRef.current = true;
        void loadData();
      }
    };
    window.addEventListener("coderank:refresh", onRefresh);
    return () => window.removeEventListener("coderank:refresh", onRefresh);
  }, [loadData]);

  const programCandidates = candidates.filter((c) => c.program_id === programId);

  function toggleCandidate(id: string) {
    setSelectedCandidateIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  async function handleCreateTask(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    setNoticeMsg(null);

    try {
      const res = await fetch("/api/admin/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          programId,
          title,
          description,
          points: Number(points),
          startsAt: new Date(startsAt).toISOString(),
          dueAt: new Date(dueAt).toISOString(),
          assignScope,
          candidateIds: assignScope === "selected" ? selectedCandidateIds : [],
          requiresZip,
          expectedZipName: requiresZip ? expectedZipName.trim() : "",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not create task.");
        return;
      }
      setNoticeMsg(`Task "${title}" assigned to ${data.assignedCount} candidate(s).`);
      setTitle("");
      setDescription("");
      setSelectedCandidateIds([]);
      setRequiresZip(false);
      setExpectedZipName("");
      forceNextRef.current = true;
      await loadData();
    } catch {
      setErrorMsg("Network error while creating task.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleExtendDue(taskId: string, minutes: number) {
    setBusyId(`ext-${taskId}`);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await fetch("/api/admin/tasks", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "extend_due", taskId, extendMinutes: minutes }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not extend deadline.");
        return;
      }
      setNoticeMsg(`Extended deadline by +${minutes} minutes.`);
      forceNextRef.current = true;
      await loadData();
    } catch {
      setErrorMsg("Network error while extending deadline.");
    } finally {
      setBusyId(null);
    }
  }

  function handleDeleteTask(task: ManagedTask) {
    setDeleteTaskTarget(task);
  }

  async function confirmDeleteTask(task: ManagedTask) {
    setDeleteTaskTarget(null);
    setBusyId(`del-${task.id}`);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await fetch(`/api/admin/tasks?taskId=${encodeURIComponent(task.id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to delete task.");
        return;
      }
      setNoticeMsg(`Deleted task "${task.title}".`);
      forceNextRef.current = true;
      await loadData();
    } catch {
      setErrorMsg("Network error while deleting task.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleCancelAssignment(assignment: TaskAssignmentItem) {
    const action = assignment.status === "cancelled" ? "restore_assignment" : "cancel_assignment";
    setBusyId(`asg-${assignment.id}`);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/tasks", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, assignmentId: assignment.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not update assignment.");
        return;
      }
      forceNextRef.current = true;
      await loadData();
    } catch {
      setErrorMsg("Network error while updating assignment.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div style={{ display: "grid", gap: 18 }}>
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

      {/* Create & Allocate Task Form */}
      <div className="panel">
        <h3 style={{ marginTop: 0 }}>Create &amp; Allocate Task</h3>
        <p className="hint">
          Assign tasks with descriptions, time slots, and points to all or specific candidates in a program. Late completions lose <strong>1 point per 15 minutes</strong> of delay.
        </p>

        <form onSubmit={handleCreateTask} className="form-grid" style={{ marginTop: 14 }}>
          <div className="field">
            <label>Program</label>
            <select
              required
              value={programId}
              onChange={(e) => {
                setProgramId(e.target.value);
                setSelectedCandidateIds([]);
              }}
            >
              <option value="">Select program...</option>
              {programs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>Points</label>
            <input
              type="number"
              min={0}
              max={10000}
              required
              value={points}
              onChange={(e) => setPoints(e.target.value)}
            />
          </div>

          <div className="field full">
            <label>Task Title</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Build REST API Pagination & Unit Tests"
            />
          </div>

          <div className="field full">
            <label>Task Description</label>
            <textarea
              rows={3}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Detailed requirements, deliverables, and submission notes..."
              style={{
                width: "100%",
                background: "#080e0b",
                color: "var(--text)",
                border: "1px solid var(--line)",
                borderRadius: 8,
                padding: "10px 12px",
                fontSize: 13,
                resize: "vertical",
                boxSizing: "border-box",
              }}
            />
          </div>

          <div className="field">
            <label>Time Slot Start</label>
            <input
              type="datetime-local"
              required
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
            />
          </div>

          <div className="field">
            <label>Time Slot Deadline (Penalty starts after this)</label>
            <input
              type="datetime-local"
              required
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
            />
          </div>

          {/* .zip Submission Requirement */}
          <div className="field full">
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                cursor: "pointer",
                padding: "10px 12px",
                borderRadius: 10,
                background: "#080e0b",
                border: "1px solid var(--line)",
              }}
            >
              <input
                type="checkbox"
                checked={requiresZip}
                onChange={(e) => setRequiresZip(e.target.checked)}
              />
              <span>
                <strong>Require .zip file upload to complete this task</strong>
                <br />
                <small className="muted">
                  If unchecked, candidates can mark the task completed without uploading any file.
                </small>
              </span>
            </label>
          </div>

          {requiresZip && (
            <div className="field full">
              <label>Required .zip filename (optional)</label>
              <input
                value={expectedZipName}
                onChange={(e) => setExpectedZipName(e.target.value)}
                placeholder="e.g. task1-submission.zip (leave blank to allow any .zip file)"
              />
            </div>
          )}

          <div className="field full">
            <label>Assign To</label>
            <div className="actions" style={{ gap: 10, marginTop: 4 }}>
              <button
                type="button"
                className={`btn small ${assignScope === "all" ? "" : "secondary"}`}
                onClick={() => setAssignScope("all")}
              >
                All candidates in program ({programCandidates.length})
              </button>
              <button
                type="button"
                className={`btn small ${assignScope === "selected" ? "" : "secondary"}`}
                onClick={() => setAssignScope("selected")}
              >
                Select specific candidates
              </button>
            </div>
          </div>

          {assignScope === "selected" && (
            <div className="field full">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 6,
                }}
              >
                <label style={{ margin: 0 }}>
                  Choose candidates ({selectedCandidateIds.length} selected)
                </label>
                <div className="actions" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className="btn secondary small"
                    onClick={() => setSelectedCandidateIds(programCandidates.map((c) => c.id))}
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    className="btn secondary small"
                    onClick={() => setSelectedCandidateIds([])}
                  >
                    Clear
                  </button>
                </div>
              </div>
              {programCandidates.length === 0 ? (
                <div className="empty">No candidates assigned to this program yet.</div>
              ) : (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
                    gap: 8,
                    maxHeight: 200,
                    overflowY: "auto",
                    padding: 10,
                    background: "#080e0b",
                    border: "1px solid var(--line)",
                    borderRadius: 10,
                  }}
                >
                  {programCandidates.map((cand) => {
                    const checked = selectedCandidateIds.includes(cand.id);
                    return (
                      <label
                        key={cand.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          fontSize: 13,
                          cursor: "pointer",
                          padding: "6px 8px",
                          borderRadius: 8,
                          background: checked ? "rgba(59, 130, 246, 0.14)" : "transparent",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCandidate(cand.id)}
                        />
                        <span>
                          <strong>{cand.full_name || "Unnamed"}</strong>
                          <br />
                          <small className="muted">{cand.email}</small>
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="actions" style={{ gridColumn: "1 / -1", marginTop: 4 }}>
            <button type="submit" className="btn" disabled={submitting}>
              {submitting ? "Allocating Task..." : "Allocate Task"}
            </button>
          </div>
        </form>
      </div>

      {/* Existing Tasks & Candidate Progress */}
      <div className="panel">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 12,
          }}
        >
          <h3 style={{ margin: 0 }}>Allocated Tasks ({tasks.length})</h3>
          <button className="btn secondary small" onClick={() => { forceNextRef.current = true; void loadData(); }} disabled={loading}>
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>

        {loading && tasks.length === 0 ? (
          <div style={{ display: "grid", gap: 10 }} aria-busy="true" aria-label="Loading tasks">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="skeleton skeleton-row" />
            ))}
          </div>
        ) : tasks.length === 0 ? (
          <div className="empty">No tasks allocated yet.</div>
        ) : (
          <div style={{ display: "grid", gap: 12 }}>
            {tasks.map((task) => {
              const completedCount = task.assignments.filter((a) => a.status === "completed").length;
              const isExpanded = expandedTaskId === task.id;
              return (
                <div
                  key={task.id}
                  style={{
                    padding: 14,
                    borderRadius: 12,
                    background: "#080e0b",
                    border: "1px solid var(--line)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: 10,
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                    }}
                  >
                    <div>
                      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                        <strong style={{ fontSize: 15 }}>{task.title}</strong>
                        <span className="pill">{task.points} pts</span>
                        <span className="pill">{task.programName}</span>
                        <span className="pill">
                          {completedCount}/{task.assignments.length} completed
                        </span>
                        {task.requires_zip && (
                          <span
                            className="pill"
                            style={{
                              background: "rgba(59, 130, 246, 0.16)",
                              color: "#93c5fd",
                              borderColor: "rgba(59, 130, 246, 0.4)",
                            }}
                          >
                            📦 Requires {task.expected_zip_name || ".zip"}
                          </span>
                        )}
                      </div>
                      <p style={{ margin: "6px 0", fontSize: 13, color: "#cbd5e1", whiteSpace: "pre-wrap" }}>
                        {task.description}
                      </p>
                      <small className="muted">
                        Slot: {new Date(task.starts_at).toLocaleString()} →{" "}
                        <strong>{new Date(task.due_at).toLocaleString()}</strong>
                      </small>
                    </div>

                    <div className="actions" style={{ gap: 8, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn secondary small"
                        onClick={() => setExpandedTaskId(isExpanded ? null : task.id)}
                      >
                        {isExpanded ? "Hide candidates" : "View candidates"}
                      </button>
                      <button
                        type="button"
                        className="btn secondary small"
                        disabled={busyId === `ext-${task.id}`}
                        onClick={() => handleExtendDue(task.id, 15)}
                      >
                        +15m Grace
                      </button>
                      <button
                        type="button"
                        className="btn danger small"
                        disabled={busyId === `del-${task.id}`}
                        onClick={() => handleDeleteTask(task)}
                      >
                        Delete
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div style={{ marginTop: 12, overflowX: "auto" }}>
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                        <thead>
                          <tr style={{ textAlign: "left", borderBottom: "1px solid var(--line)" }}>
                            <th style={{ padding: "8px 6px" }}>Candidate</th>
                            <th style={{ padding: "8px 6px" }}>Status</th>
                            <th style={{ padding: "8px 6px" }}>Submission</th>
                            <th style={{ padding: "8px 6px" }}>Penalty</th>
                            <th style={{ padding: "8px 6px" }}>Points</th>
                            <th style={{ padding: "8px 6px" }}>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {task.assignments.map((a) => (
                            <tr key={a.id} style={{ borderBottom: "1px solid var(--line)" }}>
                              <td style={{ padding: "8px 6px" }}>
                                <strong>{a.candidateName}</strong>
                                {a.candidateEmail && (
                                  <div className="muted">{a.candidateEmail}</div>
                                )}
                              </td>
                              <td style={{ padding: "8px 6px" }}>
                                <span className="pill">
                                  {a.status === "completed"
                                    ? "Completed"
                                    : a.status === "cancelled"
                                    ? "Cancelled"
                                    : a.isOverdue
                                    ? "Overdue"
                                    : a.status === "in_progress"
                                    ? "In Progress"
                                    : "Scheduled"}
                                </span>
                              </td>
                              <td style={{ padding: "8px 6px" }}>
                                {a.submission_file_path ? (
                                  <a
                                    href={`/api/admin/tasks/download?assignmentId=${encodeURIComponent(a.id)}`}
                                    className="btn secondary small"
                                    style={{ textDecoration: "none", display: "inline-block" }}
                                  >
                                    ⬇ {a.submission_file_name || "submission.zip"}
                                  </a>
                                ) : (
                                  <span className="muted">
                                    {task.requires_zip ? "Pending .zip" : "No file required"}
                                  </span>
                                )}
                              </td>
                              <td style={{ padding: "8px 6px", color: a.livePenaltyPoints > 0 ? "#fda4af" : "inherit" }}>
                                {a.livePenaltyPoints > 0 ? `-${a.livePenaltyPoints} pts` : "0"}
                              </td>
                              <td style={{ padding: "8px 6px", fontWeight: 600 }}>
                                {a.status === "completed"
                                  ? `${a.awarded_points} / ${task.points} pts`
                                  : `Up to ${a.livePotentialPoints} pts`}
                              </td>
                              <td style={{ padding: "8px 6px" }}>
                                {a.status !== "completed" && (
                                  <button
                                    type="button"
                                    className="btn secondary small"
                                    disabled={busyId === `asg-${a.id}`}
                                    onClick={() => handleToggleCancelAssignment(a)}
                                  >
                                    {a.status === "cancelled" ? "Restore" : "Cancel"}
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <ConfirmModal
        open={Boolean(deleteTaskTarget)}
        title="Delete task?"
        message={
          deleteTaskTarget ? (
            <>
              Delete task <strong>{deleteTaskTarget.title}</strong> and all of its candidate
              allocations? This action cannot be undone.
            </>
          ) : null
        }
        confirmLabel="Delete Task"
        danger
        busy={Boolean(deleteTaskTarget && busyId === `del-${deleteTaskTarget.id}`)}
        onCancel={() => setDeleteTaskTarget(null)}
        onConfirm={() => {
          if (deleteTaskTarget) {
            void confirmDeleteTask(deleteTaskTarget);
          }
        }}
      />
    </div>
  );
}
