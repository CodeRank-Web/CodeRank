"use client";

import { useState, useEffect, useCallback, useMemo } from "react";

interface ProgramOption {
  id: string;
  name: string;
}

interface CodeSubmissionItem {
  id: string;
  questionId: string;
  questionTitle: string;
  questionDifficulty: string;
  candidateId: string;
  candidateName: string;
  candidateEmail: string;
  programId: string;
  programName: string;
  language: string;
  code: string;
  stdout: string;
  stderr: string;
  passedTests: number;
  totalTests: number;
  isCorrect: boolean;
  verdict: string;
  aiProvider: string;
  aiQualityScore: number | null;
  aiAnalysis: string;
  aiCached: boolean;
  awardedPoints: number;
  createdAt: string;
}

export default function AdminCodeSubmissionsPanel({
  defaultProgramId = "",
}: {
  defaultProgramId?: string;
}) {
  const [programs, setPrograms] = useState<ProgramOption[]>([]);
  const [selectedProgramId, setSelectedProgramId] = useState(defaultProgramId);
  const [submissions, setSubmissions] = useState<CodeSubmissionItem[]>([]);
  const [verdictFilter, setVerdictFilter] = useState<"all" | "correct" | "incorrect">("all");
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [rescanningId, setRescanningId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setSelectedProgramId(defaultProgramId);
  }, [defaultProgramId]);

  const loadSubmissions = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const qs = selectedProgramId
        ? `?programId=${encodeURIComponent(selectedProgramId)}`
        : "";
      const res = await fetch(`/api/admin/code-submissions${qs}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to load code submissions.");
        return;
      }
      setPrograms(data.programs || []);
      setSubmissions(data.submissions || []);
    } catch {
      setErrorMsg("Network error while loading submissions.");
    } finally {
      setLoading(false);
    }
  }, [selectedProgramId]);

  useEffect(() => {
    loadSubmissions();
  }, [loadSubmissions]);

  async function handleRescan(submissionId: string) {
    setRescanningId(submissionId);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/code-submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ submissionId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to re-run AI scan.");
        return;
      }
      await loadSubmissions();
    } catch {
      setErrorMsg("Network error while re-running AI scan.");
    } finally {
      setRescanningId(null);
    }
  }

  async function handleCopyCode(id: string, code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Ignore clipboard permission errors
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return submissions.filter((s) => {
      if (verdictFilter === "correct" && !s.isCorrect) return false;
      if (verdictFilter === "incorrect" && s.isCorrect) return false;
      if (!q) return true;
      return (
        s.candidateName.toLowerCase().includes(q) ||
        s.candidateEmail.toLowerCase().includes(q) ||
        s.questionTitle.toLowerCase().includes(q) ||
        s.language.toLowerCase().includes(q) ||
        s.programName.toLowerCase().includes(q)
      );
    });
  }, [submissions, verdictFilter, search]);

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {/* Filters */}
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
        <div className="actions" style={{ gap: 8, flexWrap: "wrap" }}>
          <select
            aria-label="Filter by program"
            value={selectedProgramId}
            onChange={(e) => setSelectedProgramId(e.target.value)}
            style={{
              background: "#080d18",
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

          <select
            aria-label="Filter by verdict"
            value={verdictFilter}
            onChange={(e) => setVerdictFilter(e.target.value as "all" | "correct" | "incorrect")}
            style={{
              background: "#080d18",
              color: "var(--text)",
              border: "1px solid var(--line)",
              borderRadius: 8,
              padding: "7px 10px",
              fontSize: 13,
            }}
          >
            <option value="all">All Verdicts</option>
            <option value="correct">Correct Only</option>
            <option value="incorrect">Incorrect Only</option>
          </select>

          <input
            type="search"
            placeholder="Search candidate, question, language..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{
              background: "#080d18",
              color: "var(--text)",
              border: "1px solid var(--line)",
              borderRadius: 8,
              padding: "7px 11px",
              fontSize: 13,
              minWidth: 220,
            }}
          />
        </div>

        <button className="btn secondary small" onClick={loadSubmissions} disabled={loading}>
          {loading ? "Refreshing..." : "Refresh"}
        </button>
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

      {/* Submissions Table */}
      <div className="panel">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 12,
          }}
        >
          <div>
            <h3 style={{ margin: 0 }}>Question Bank Code Submissions ({filtered.length})</h3>
            <small className="muted">
              Click <strong>View Code</strong> to inspect the submitted code, output, and private AI analysis.
            </small>
          </div>
          <span className="pill">● Module 3 AI Judge</span>
        </div>

        {loading && submissions.length === 0 ? (
          <div className="empty">Loading submitted codes...</div>
        ) : filtered.length === 0 ? (
          <div className="empty">No Question Bank submissions recorded yet.</div>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {filtered.map((s) => {
              const isOpen = expandedId === s.id;
              return (
                <div
                  key={s.id}
                  style={{
                    borderRadius: 12,
                    background: "#080d18",
                    border: "1px solid var(--line)",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "minmax(150px, 1.4fr) minmax(140px, 1.4fr) 90px 110px 80px 100px 110px",
                      gap: 10,
                      alignItems: "center",
                      padding: "12px 14px",
                      fontSize: 13,
                      overflowX: "auto",
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600 }}>{s.candidateName}</div>
                      <small className="muted">{s.programName}</small>
                    </div>

                    <div>
                      <div style={{ fontWeight: 600 }}>{s.questionTitle}</div>
                      <small className="muted">
                        {s.questionDifficulty} · {new Date(s.createdAt).toLocaleString()}
                      </small>
                    </div>

                    <div>
                      <span className="pill">{s.language}</span>
                    </div>

                    <div>
                      <div style={{ fontWeight: 600 }}>
                        {s.aiQualityScore !== null ? `${s.aiQualityScore}/100` : "—"}
                      </div>
                      <small className="muted">
                        {s.aiCached ? "Cached" : s.aiProvider.split(" ")[0]}
                      </small>
                    </div>

                    <div style={{ fontWeight: 700 }}>
                      {s.awardedPoints > 0 ? `+${s.awardedPoints} pts` : "0 pts"}
                    </div>

                    <div>
                      <span
                        className="pill"
                        style={
                          s.isCorrect
                            ? {
                                background: "rgba(34, 197, 94, 0.16)",
                                color: "#86efac",
                                borderColor: "rgba(34, 197, 94, 0.4)",
                              }
                            : {
                                background: "rgba(244, 63, 94, 0.16)",
                                color: "#fda4af",
                                borderColor: "rgba(244, 63, 94, 0.4)",
                              }
                        }
                      >
                        {s.isCorrect ? "✓ Correct" : "✕ Incorrect"}
                      </span>
                    </div>

                    <div style={{ textAlign: "right" }}>
                      <button
                        type="button"
                        className="btn secondary small"
                        onClick={() => setExpandedId(isOpen ? null : s.id)}
                      >
                        {isOpen ? "Hide Code" : "View Code"}
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div
                      style={{
                        borderTop: "1px solid var(--line)",
                        padding: 14,
                        background: "#060a12",
                        display: "grid",
                        gap: 12,
                      }}
                    >
                      {/* Private Admin AI Review */}
                      <div
                        style={{
                          padding: "10px 12px",
                          borderRadius: 8,
                          background: "#0c1425",
                          border: "1px solid rgba(59, 130, 246, 0.35)",
                          fontSize: 12,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: 8,
                            marginBottom: 6,
                          }}
                        >
                          <strong style={{ color: "#93c5fd" }}>
                            AI Judge Analysis ({s.aiProvider}
                            {s.aiCached ? " · Cached" : ""}) — Admin Only
                          </strong>
                          <button
                            type="button"
                            className="btn secondary small"
                            disabled={rescanningId === s.id}
                            onClick={() => handleRescan(s.id)}
                          >
                            {rescanningId === s.id ? "Re-scanning..." : "↻ Re-run AI Scan"}
                          </button>
                        </div>
                        <div style={{ color: "#cbd5e1", lineHeight: 1.5 }}>
                          {s.aiAnalysis || "No AI analysis text stored."}
                        </div>
                        {s.totalTests > 0 && (
                          <div className="muted" style={{ marginTop: 6 }}>
                            Automated Tests Passed: {s.passedTests} / {s.totalTests}
                          </div>
                        )}
                      </div>

                      {/* Submitted Source Code */}
                      <div>
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            marginBottom: 6,
                          }}
                        >
                          <strong style={{ fontSize: 12, color: "#94a3b8" }}>
                            Submitted Source Code ({s.language})
                          </strong>
                          <button
                            type="button"
                            className="btn secondary small"
                            onClick={() => handleCopyCode(s.id, s.code)}
                          >
                            {copiedId === s.id ? "Copied!" : "Copy Code"}
                          </button>
                        </div>
                        <pre
                          style={{
                            margin: 0,
                            padding: 12,
                            borderRadius: 8,
                            background: "#080d18",
                            border: "1px solid var(--line)",
                            color: "#e6edf7",
                            fontSize: 12,
                            overflowX: "auto",
                            whiteSpace: "pre-wrap",
                            fontFamily:
                              "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                          }}
                        >
                          {s.code}
                        </pre>
                      </div>

                      {/* Candidate Code Output */}
                      <div
                        style={{
                          padding: 10,
                          borderRadius: 8,
                          background: "#080d18",
                          border: "1px solid var(--line)",
                          fontSize: 12,
                        }}
                      >
                        <strong style={{ color: "#94a3b8", display: "block", marginBottom: 4 }}>
                          Captured Program Output
                        </strong>
                        <pre style={{ margin: 0, whiteSpace: "pre-wrap", color: "#e6edf7" }}>
                          {s.stdout || "(no stdout)"}
                        </pre>
                        {s.stderr && (
                          <pre
                            style={{ margin: "6px 0 0", whiteSpace: "pre-wrap", color: "#fda4af" }}
                          >
                            {s.stderr}
                          </pre>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
