"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { fetchAndCacheJson, getCachedJson } from "@/lib/clientCache";
import { downloadCsv } from "@/lib/csvExport";

interface ProgramOption {
  id: string;
  name: string;
}

interface CandidateSummary {
  rank: number;
  candidateId: string;
  fullName: string;
  email: string;
  programId: string;
  programName: string;
  taskPoints: number;
  questionPoints: number;
  totalPoints: number;
  totalPenalty: number;
  completedTasks: number;
  assignedTasks: number;
  solvedQuestions: number;
  zipCount: number;
}

interface SubmissionItem {
  assignmentId: string;
  candidateId: string;
  candidateName: string;
  candidateEmail: string;
  programId: string;
  programName: string;
  taskId: string;
  taskTitle: string;
  taskPoints: number;
  requiresZip: boolean;
  dueAt: string;
  status: string;
  completedAt: string | null;
  delayMinutes: number;
  penaltyPoints: number;
  awardedPoints: number;
  fileName: string | null;
  filePath: string | null;
  fileSize: number | null;
  uploadedAt: string | null;
}

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function AdminSubmissionsPointsPanel({
  defaultProgramId = "",
}: {
  defaultProgramId?: string;
}) {
  const [programs, setPrograms] = useState<ProgramOption[]>([]);
  const [selectedProgramId, setSelectedProgramId] = useState(defaultProgramId);
  const [candidates, setCandidates] = useState<CandidateSummary[]>([]);
  const [submissions, setSubmissions] = useState<SubmissionItem[]>([]);
  const [summary, setSummary] = useState({
    totalCandidates: 0,
    totalZipSubmissions: 0,
    totalPointsAwarded: 0,
  });

  const [search, setSearch] = useState("");
  const [onlyZips, setOnlyZips] = useState(true);
  const [candidateFilterId, setCandidateFilterId] = useState("");
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setSelectedProgramId(defaultProgramId);
  }, [defaultProgramId]);

  const silentNextRef = useRef(false);
  const loadOverview = useCallback(
    async (arg?: unknown) => {
      const isClickEvent = Boolean(arg && typeof arg === "object" && "nativeEvent" in arg);
      const opts =
        !isClickEvent && arg && typeof arg === "object"
          ? (arg as { force?: boolean; silent?: boolean })
          : undefined;
      const isForce = isClickEvent || Boolean(opts?.force);
      const isSilent = isForce ? false : Boolean(opts?.silent) || silentNextRef.current;
      silentNextRef.current = false;

      const qs = selectedProgramId
        ? `?programId=${encodeURIComponent(selectedProgramId)}`
        : "";
      const endpoint = `/api/admin/submissions-overview${qs}`;

      type OverviewPayload = {
        programs?: ProgramOption[];
        candidates?: CandidateSummary[];
        submissions?: typeof submissions;
        summary?: {
          totalCandidates: number;
          totalZipSubmissions: number;
          totalPointsAwarded: number;
        };
      };

      const cached = getCachedJson<OverviewPayload>(endpoint, 120_000);
      if (cached && !isSilent && !isForce) {
        setPrograms(cached.programs || []);
        setCandidates(cached.candidates || []);
        setSubmissions(cached.submissions || []);
        setSummary(
          cached.summary || {
            totalCandidates: 0,
            totalZipSubmissions: 0,
            totalPointsAwarded: 0,
          }
        );
        setLoading(false);
      } else if (!isSilent) {
        setLoading(true);
      }

      setErrorMsg(null);
      try {
        const data = await fetchAndCacheJson<OverviewPayload>(endpoint, {
          force: isForce || isSilent,
          freshMs: 12_000,
        });
        setPrograms(data.programs || []);
        setCandidates(data.candidates || []);
        setSubmissions(data.submissions || []);
        setSummary(
          data.summary || {
            totalCandidates: 0,
            totalZipSubmissions: 0,
            totalPointsAwarded: 0,
          }
        );
      } catch (err) {
        if (!cached || isForce) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : "Network error while loading submissions and points."
          );
        }
      } finally {
        setLoading(false);
      }
    },
    [selectedProgramId]
  );

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    const onRefresh = (e: Event) => {
      const scopes = (e as CustomEvent<{ scopes?: string[] }>).detail?.scopes;
      if (!scopes || scopes.includes("zip_submissions")) {
        silentNextRef.current = true;
        void loadOverview();
      }
    };
    window.addEventListener("coderank:refresh", onRefresh);
    return () => window.removeEventListener("coderank:refresh", onRefresh);
  }, [loadOverview]);

  const filteredCandidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return candidates.filter((c) => {
      if (!q) return true;
      return (
        c.fullName.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.programName.toLowerCase().includes(q)
      );
    });
  }, [candidates, search]);

  const filteredSubmissions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return submissions.filter((s) => {
      if (onlyZips && !s.filePath) return false;
      if (candidateFilterId && s.candidateId !== candidateFilterId) return false;
      if (!q) return true;
      return (
        s.candidateName.toLowerCase().includes(q) ||
        s.candidateEmail.toLowerCase().includes(q) ||
        s.programName.toLowerCase().includes(q) ||
        s.taskTitle.toLowerCase().includes(q) ||
        (s.fileName || "").toLowerCase().includes(q)
      );
    });
  }, [submissions, onlyZips, candidateFilterId, search]);

  const activeCandidateName = useMemo(() => {
    if (!candidateFilterId) return "";
    return (
      candidates.find((c) => c.candidateId === candidateFilterId)?.fullName ||
      "Selected candidate"
    );
  }, [candidateFilterId, candidates]);

  return (
    <div style={{ display: "grid", gap: 18 }}>
      {/* Top KPI Cards */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
          gap: 12,
        }}
      >
        <div className="panel" style={{ padding: 14 }}>
          <small className="muted">Candidates in Scope</small>
          <div style={{ fontSize: 24, fontWeight: 700, marginTop: 4 }}>
            {summary.totalCandidates}
          </div>
        </div>
        <div className="panel" style={{ padding: 14 }}>
          <small className="muted">Uploaded .zip Files</small>
          <div style={{ fontSize: 24, fontWeight: 700, marginTop: 4, color: "#93c5fd" }}>
            {summary.totalZipSubmissions}
          </div>
        </div>
        <div className="panel" style={{ padding: 14 }}>
          <small className="muted">Total Points Earned</small>
          <div style={{ fontSize: 24, fontWeight: 700, marginTop: 4, color: "#86efac" }}>
            {summary.totalPointsAwarded} pts
          </div>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div
        className="panel"
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 10,
          alignItems: "center",
          justifyContent: "space-between",
          padding: "12px 16px",
        }}
      >
        <div className="actions" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <select
            aria-label="Filter by program"
            value={selectedProgramId}
            onChange={(e) => {
              setSelectedProgramId(e.target.value);
              setCandidateFilterId("");
            }}
            style={{
              background: "#080e0b",
              color: "var(--text)",
              border: "1px solid var(--line)",
              borderRadius: 8,
              padding: "7px 10px",
              fontSize: 13,
            }}
          >
            <option value="">All Programs</option>
            {programs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <input
            type="search"
            placeholder="Search candidate, task, .zip file..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{
              background: "#080e0b",
              color: "var(--text)",
              border: "1px solid var(--line)",
              borderRadius: 8,
              padding: "7px 11px",
              fontSize: 13,
              minWidth: 230,
            }}
          />

          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              fontSize: 13,
              cursor: "pointer",
              color: "#cbd5e1",
            }}
          >
            <input
              type="checkbox"
              checked={onlyZips}
              onChange={(e) => setOnlyZips(e.target.checked)}
            />
            Show only uploaded .zip files
          </label>
        </div>

        <div className="actions" style={{ gap: 8 }}>
          {candidates.length > 0 && (
            <button
              type="button"
              className="btn secondary small"
              onClick={() =>
                downloadCsv(
                  `coderank-grades-${new Date().toISOString().slice(0, 10)}.csv`,
                  [
                    "Rank",
                    "Candidate",
                    "Email",
                    "Program",
                    "Task Points",
                    "Completed Tasks",
                    "Assigned Tasks",
                    "Question Points",
                    "Solved Questions",
                    "Zip Submissions",
                    "Late Penalty",
                    "Total Points",
                  ],
                  candidates.map((c) => [
                    c.rank,
                    c.fullName,
                    c.email,
                    c.programName,
                    c.taskPoints,
                    c.completedTasks,
                    c.assignedTasks,
                    c.questionPoints,
                    c.solvedQuestions,
                    c.zipCount,
                    c.totalPenalty,
                    c.totalPoints,
                  ])
                )
              }
            >
              ⬇ Export Grades CSV
            </button>
          )}
          <button className="btn secondary small" onClick={loadOverview} disabled={loading}>
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>
      </div>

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

      {/* Section 1: Uploaded .zip Submissions */}
      <div className="panel">
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 10,
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 12,
          }}
        >
          <div>
            <h3 style={{ margin: 0 }}>
              Candidate .zip Submissions ({filteredSubmissions.length})
            </h3>
            <small className="muted">
              Download any candidate&apos;s uploaded .zip archive and inspect awarded task points.
            </small>
          </div>
          {candidateFilterId && (
            <button
              type="button"
              className="btn secondary small"
              onClick={() => setCandidateFilterId("")}
            >
              Showing: {activeCandidateName} ✕
            </button>
          )}
        </div>

        {loading && submissions.length === 0 ? (
          <div style={{ display: "grid", gap: 10 }} aria-busy="true" aria-label="Loading submissions">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="skeleton skeleton-row" />
            ))}
          </div>
        ) : filteredSubmissions.length === 0 ? (
          <div className="empty">
            {onlyZips
              ? "No .zip files uploaded matching your filters yet."
              : "No task assignments found matching your filters."}
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid var(--line)" }}>
                  <th style={{ padding: "10px 8px" }}>Candidate</th>
                  <th style={{ padding: "10px 8px" }}>Program</th>
                  <th style={{ padding: "10px 8px" }}>Task</th>
                  <th style={{ padding: "10px 8px" }}>Status &amp; Points</th>
                  <th style={{ padding: "10px 8px" }}>.zip File</th>
                </tr>
              </thead>
              <tbody>
                {filteredSubmissions.map((s) => (
                  <tr key={s.assignmentId} style={{ borderBottom: "1px solid var(--line)" }}>
                    <td style={{ padding: "10px 8px" }}>
                      <div style={{ fontWeight: 600 }}>{s.candidateName}</div>
                      {s.candidateEmail && <small className="muted">{s.candidateEmail}</small>}
                    </td>
                    <td style={{ padding: "10px 8px" }}>
                      <span className="pill">{s.programName}</span>
                    </td>
                    <td style={{ padding: "10px 8px" }}>
                      <div style={{ fontWeight: 600 }}>{s.taskTitle}</div>
                      <small className="muted">
                        Max {s.taskPoints} pts · Due {new Date(s.dueAt).toLocaleString()}
                      </small>
                    </td>
                    <td style={{ padding: "10px 8px" }}>
                      <span className="pill">{s.status}</span>
                      <div style={{ fontSize: 12, marginTop: 4 }}>
                        {s.status === "completed" ? (
                          <>
                            <strong>{s.awardedPoints} pts</strong>
                            {s.penaltyPoints > 0 && (
                              <span style={{ color: "#fda4af" }}>
                                {" "}
                                (-{s.penaltyPoints} late)
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="muted">Pending</span>
                        )}
                      </div>
                    </td>
                    <td style={{ padding: "10px 8px" }}>
                      {s.filePath ? (
                        <div style={{ display: "grid", gap: 4 }}>
                          <a
                            href={`/api/admin/tasks/download?assignmentId=${encodeURIComponent(
                              s.assignmentId
                            )}`}
                            className="btn small"
                            style={{
                              textDecoration: "none",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 6,
                              width: "fit-content",
                            }}
                          >
                            ⬇ {s.fileName || "submission.zip"}
                          </a>
                          <small className="muted">
                            {formatBytes(s.fileSize)}
                            {s.uploadedAt
                              ? ` · ${new Date(s.uploadedAt).toLocaleString()}`
                              : ""}
                          </small>
                        </div>
                      ) : (
                        <span className="muted">
                          {s.requiresZip ? "Not uploaded yet" : "No .zip required"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Section 2: Candidate Points Across Programs */}
      <div className="panel">
        <h3 style={{ marginTop: 0, marginBottom: 4 }}>
          Candidate Points by Program ({filteredCandidates.length})
        </h3>
        <small className="muted" style={{ display: "block", marginBottom: 12 }}>
          Click a candidate&apos;s .zip count to filter their uploaded files above.
        </small>

        {loading && candidates.length === 0 ? (
          <div style={{ display: "grid", gap: 10 }} aria-busy="true" aria-label="Loading candidate points">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="skeleton skeleton-row" />
            ))}
          </div>
        ) : filteredCandidates.length === 0 ? (
          <div className="empty">No candidates found for this filter.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid var(--line)" }}>
                  <th style={{ padding: "10px 8px", width: 56 }}>#</th>
                  <th style={{ padding: "10px 8px" }}>Candidate</th>
                  <th style={{ padding: "10px 8px" }}>Program</th>
                  <th style={{ padding: "10px 8px" }}>.zip Uploads</th>
                  <th style={{ padding: "10px 8px" }}>Task Points</th>
                  <th style={{ padding: "10px 8px" }}>Q-Bank Points</th>
                  <th style={{ padding: "10px 8px" }}>Late Penalty</th>
                  <th style={{ padding: "10px 8px", textAlign: "right" }}>Total Points</th>
                </tr>
              </thead>
              <tbody>
                {filteredCandidates.map((c) => (
                  <tr key={c.candidateId} style={{ borderBottom: "1px solid var(--line)" }}>
                    <td style={{ padding: "10px 8px", fontWeight: 700 }}>#{c.rank}</td>
                    <td style={{ padding: "10px 8px" }}>
                      <div style={{ fontWeight: 600 }}>{c.fullName}</div>
                      {c.email && <small className="muted">{c.email}</small>}
                    </td>
                    <td style={{ padding: "10px 8px" }}>
                      <span className="pill">{c.programName}</span>
                    </td>
                    <td style={{ padding: "10px 8px" }}>
                      <button
                        type="button"
                        className="btn secondary small"
                        onClick={() => {
                          setCandidateFilterId(
                            candidateFilterId === c.candidateId ? "" : c.candidateId
                          );
                          setOnlyZips(true);
                        }}
                      >
                        📦 {c.zipCount} .zip
                      </button>
                    </td>
                    <td style={{ padding: "10px 8px" }}>
                      {c.taskPoints} pts{" "}
                      <small className="muted">
                        ({c.completedTasks}/{c.assignedTasks})
                      </small>
                    </td>
                    <td style={{ padding: "10px 8px" }}>
                      {c.questionPoints} pts{" "}
                      <small className="muted">({c.solvedQuestions} solved)</small>
                    </td>
                    <td
                      style={{
                        padding: "10px 8px",
                        color: c.totalPenalty > 0 ? "#fda4af" : "inherit",
                      }}
                    >
                      {c.totalPenalty > 0 ? `-${c.totalPenalty} pts` : "0"}
                    </td>
                    <td
                      style={{
                        padding: "10px 8px",
                        textAlign: "right",
                        fontWeight: 700,
                        fontSize: 15,
                      }}
                    >
                      {c.totalPoints} pts
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
