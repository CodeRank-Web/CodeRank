"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { fetchAndCacheJson, getCachedJson } from "@/lib/clientCache";
import { downloadCsv } from "@/lib/csvExport";

interface ProgramOption {
  id: string;
  name: string;
}

interface SubmissionDetail {
  code: string;
  stdout: string;
  stderr: string;
  summary: string;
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
  summary: string;
  detailsLoaded?: boolean;
  awardedPoints: number;
  createdAt: string;
}

export default function AdminCodeSubmissionsPanel({
  defaultProgramId = "",
}: {
  defaultProgramId?: string;
}) {
  const [selectedProgramId, setSelectedProgramId] = useState(defaultProgramId);
  const endpoint = selectedProgramId
    ? `/api/admin/code-submissions?programId=${encodeURIComponent(selectedProgramId)}`
    : "/api/admin/code-submissions";

  const [programs, setPrograms] = useState<ProgramOption[]>(() => {
    const cached = getCachedJson<{ programs?: ProgramOption[] }>(endpoint, 120_000);
    return cached?.programs ?? [];
  });
  const [submissions, setSubmissions] = useState<CodeSubmissionItem[]>(() => {
    const cached = getCachedJson<{ submissions?: CodeSubmissionItem[] }>(endpoint, 120_000);
    return cached?.submissions ?? [];
  });
  const [verdictFilter, setVerdictFilter] = useState<"all" | "correct" | "incorrect">("all");
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [detailsById, setDetailsById] = useState<Record<string, SubmissionDetail>>({});
  const [detailErrors, setDetailErrors] = useState<Record<string, string>>({});
  const [loadingDetailId, setLoadingDetailId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(() => {
    const cached = getCachedJson<{ submissions?: CodeSubmissionItem[] }>(endpoint, 120_000);
    return !cached;
  });
  const [refreshing, setRefreshing] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState<boolean>(() => {
    const cached = getCachedJson<{ pagination?: { hasMore?: boolean } }>(endpoint, 120_000);
    return Boolean(cached?.pagination?.hasMore);
  });
  const [loadingMore, setLoadingMore] = useState(false);
  const pageRef = useRef(1);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setSelectedProgramId(defaultProgramId);
  }, [defaultProgramId]);

  const silentNextRef = useRef(false);
  const loadSubmissions = useCallback(
    async (opts?: { force?: boolean; silent?: boolean }) => {
      const isForce = Boolean(opts?.force);
      const isSilent = isForce ? false : Boolean(opts?.silent) || silentNextRef.current;
      silentNextRef.current = false;

      const cached = getCachedJson<{
        pagination?: { hasMore?: boolean };
        programs?: ProgramOption[];
        submissions?: CodeSubmissionItem[];
      }>(endpoint, 120_000);
      if (cached && !isSilent && !isForce) {
        setPrograms(cached.programs || []);
        setSubmissions(cached.submissions || []);
        setPage(1);
        pageRef.current = 1;
        setHasMore(Boolean(cached.pagination?.hasMore));
        setLoading(false);
      } else if (!isSilent && !isForce) {
        setLoading(true);
      }

      setErrorMsg(null);
      try {
        const data = await fetchAndCacheJson<{
          pagination?: { hasMore?: boolean };
          programs?: ProgramOption[];
          submissions?: CodeSubmissionItem[];
        }>(endpoint, {
          force: isForce || isSilent,
          freshMs: 12_000,
        });
        setPrograms(data.programs || []);
        const freshRows = data.submissions || [];
        if (isSilent && pageRef.current > 1) {
          setSubmissions((prev) => {
            const freshIds = new Set(freshRows.map((r) => r.id));
            return [...freshRows, ...prev.filter((r) => !freshIds.has(r.id))];
          });
        } else {
          setSubmissions(freshRows);
          setPage(1);
          pageRef.current = 1;
          setHasMore(Boolean(data.pagination?.hasMore));
        }
      } catch (err) {
        if (!cached || isForce) {
          setErrorMsg(
            err instanceof Error ? err.message : "Network error while loading submissions."
          );
        }
      } finally {
        setLoading(false);
      }
    },
    [endpoint]
  );

  useEffect(() => {
    void loadSubmissions();
  }, [loadSubmissions]);

  useEffect(() => {
    const onRefresh = (e: Event) => {
      const scopes = (e as CustomEvent<{ scopes?: string[] }>).detail?.scopes;
      if (!scopes || scopes.includes("submissions")) {
        silentNextRef.current = true;
        void loadSubmissions({ silent: true });
      }
    };
    window.addEventListener("coderank:refresh", onRefresh);
    return () => window.removeEventListener("coderank:refresh", onRefresh);
  }, [loadSubmissions]);

  const fetchSubmissionDetail = useCallback(async (id: string, force = false) => {
    const detailUrl = `/api/admin/code-submissions?id=${encodeURIComponent(id)}`;
    if (!force) {
      const cachedDetail = getCachedJson<{ detail?: SubmissionDetail }>(detailUrl, 300_000);
      const cached = cachedDetail?.detail;
      if (cached) {
        setDetailsById((prev) => ({
          ...prev,
          [id]: {
            code: cached.code || "",
            stdout: cached.stdout || "",
            stderr: cached.stderr || "",
            summary: cached.summary || "",
          },
        }));
        setDetailErrors((prev) => {
          if (!prev[id]) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });
        return;
      }
    }

    setLoadingDetailId(id);
    setDetailErrors((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });

    try {
      const res = await fetchAndCacheJson<{ detail?: SubmissionDetail }>(detailUrl, {
        force,
        freshMs: 300_000,
      });
      if (!res.detail) {
        throw new Error("Submission details were empty.");
      }
      const d = res.detail;
      setDetailsById((prev) => ({
        ...prev,
        [id]: {
          code: d.code || "",
          stdout: d.stdout || "",
          stderr: d.stderr || "",
          summary: d.summary || "",
        },
      }));
    } catch (err) {
      setDetailErrors((prev) => ({
        ...prev,
        [id]: err instanceof Error ? err.message : "Could not load submitted code.",
      }));
    } finally {
      setLoadingDetailId((prev) => (prev === id ? null : prev));
    }
  }, []);

  const handleToggleExpand = useCallback(
    async (item: CodeSubmissionItem) => {
      if (expandedId === item.id) {
        setExpandedId(null);
        return;
      }
      setExpandedId(item.id);

      if (detailsById[item.id] || item.detailsLoaded || item.code) return;
      await fetchSubmissionDetail(item.id);
    },
    [expandedId, detailsById, fetchSubmissionDetail]
  );

  const handleLoadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    const nextPage = page + 1;
    const sep = endpoint.includes("?") ? "&" : "?";
    const nextUrl = `${endpoint}${sep}page=${nextPage}`;
    setLoadingMore(true);
    setErrorMsg(null);
    try {
      const data = await fetchAndCacheJson<{
        pagination?: { hasMore?: boolean };
        submissions?: CodeSubmissionItem[];
      }>(nextUrl, { freshMs: 30_000 });
      const incoming = data.submissions || [];
      setSubmissions((prev) => {
        const seen = new Set(prev.map((r) => r.id));
        const merged = [...prev];
        for (const row of incoming) {
          if (!seen.has(row.id)) {
            seen.add(row.id);
            merged.push(row);
          }
        }
        return merged;
      });
      setPage(nextPage);
      pageRef.current = nextPage;
      setHasMore(Boolean(data.pagination?.hasMore));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error while loading older submissions."
      );
    } finally {
      setLoadingMore(false);
    }
  }, [endpoint, hasMore, loadingMore, page]);

  const handleManualRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        loadSubmissions({ force: true }),
        expandedId ? fetchSubmissionDetail(expandedId, true) : Promise.resolve(),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, [loadSubmissions, expandedId, fetchSubmissionDetail]);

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

  const handleExportCsv = useCallback(() => {
    if (filtered.length === 0) return;
    const headers = [
      "Candidate",
      "Email",
      "Program",
      "Question",
      "Difficulty",
      "Language",
      "Passed Tests",
      "Total Tests",
      "Verdict",
      "Awarded Points",
      "Submitted At",
    ];
    const rows = filtered.map((s) => [
      s.candidateName,
      s.candidateEmail,
      s.programName,
      s.questionTitle,
      s.questionDifficulty,
      s.language,
      s.passedTests,
      s.totalTests,
      s.isCorrect ? "Correct" : "Incorrect",
      s.awardedPoints,
      s.createdAt,
    ]);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadCsv(`coderank-submissions-${stamp}.csv`, headers, rows);
  }, [filtered]);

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

        <div className="actions" style={{ gap: 8 }}>
          <button
            type="button"
            className="btn secondary small"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
          >
            Export CSV
          </button>
          <button
            type="button"
            className="btn secondary small"
            onClick={() => void handleManualRefresh()}
            disabled={loading || refreshing}
          >
            {loading || refreshing ? "Refreshing..." : "Refresh"}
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
              Click <strong>View Code</strong> to inspect the submitted code, test-case score, and captured output.
            </small>
          </div>
          <span className="pill">● Test-Case Judge</span>
        </div>

        {loading && submissions.length === 0 ? (
          <div style={{ display: "grid", gap: 10 }} aria-busy="true" aria-label="Loading submissions">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="skeleton skeleton-row" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="empty">No Question Bank submissions recorded yet.</div>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {filtered.map((s) => {
              const isOpen = expandedId === s.id;
              const detail = detailsById[s.id];
              const hasDetail = Boolean(detail || s.detailsLoaded || s.code);
              const codeText = detail ? detail.code : s.code;
              const stdoutText = detail ? detail.stdout : s.stdout;
              const stderrText = detail ? detail.stderr : s.stderr;
              const summaryText = detail ? detail.summary : s.summary;
              const detailError = detailErrors[s.id];
              const isDetailLoading = loadingDetailId === s.id && !hasDetail;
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
                        "minmax(150px, 1.4fr) minmax(140px, 1.4fr) 90px 100px 80px 105px 110px",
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
                        {s.passedTests} / {s.totalTests}
                      </div>
                      <small className="muted">tests passed</small>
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
                        onClick={() => void handleToggleExpand(s)}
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
                      {isDetailLoading ? (
                        <div className="muted" style={{ fontSize: 12 }}>
                          Loading submitted code &amp; output...
                        </div>
                      ) : detailError && !hasDetail ? (
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: 10,
                            padding: "10px 12px",
                            borderRadius: 8,
                            background: "rgba(244, 63, 94, 0.12)",
                            border: "1px solid rgba(244, 63, 94, 0.35)",
                            color: "#fda4af",
                            fontSize: 12,
                          }}
                        >
                          <span>{detailError}</span>
                          <button
                            type="button"
                            className="btn secondary small"
                            onClick={() => void fetchSubmissionDetail(s.id, true)}
                          >
                            Retry
                          </button>
                        </div>
                      ) : (
                        <>
                          {summaryText && (
                            <div
                              style={{
                                padding: "8px 12px",
                                borderRadius: 8,
                                background: "#0c1425",
                                border: "1px solid var(--line)",
                                fontSize: 12,
                                color: "#cbd5e1",
                              }}
                            >
                              {summaryText}
                            </div>
                          )}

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
                                disabled={!codeText}
                                onClick={() => handleCopyCode(s.id, codeText)}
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
                                color: codeText ? "#e6edf7" : "#94a3b8",
                                fontSize: 12,
                                overflowX: "auto",
                                whiteSpace: "pre-wrap",
                                fontFamily:
                                  "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                              }}
                            >
                              {codeText || "(no source code recorded)"}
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
                              Captured Program Output (Visible Cases)
                            </strong>
                            <pre style={{ margin: 0, whiteSpace: "pre-wrap", color: "#e6edf7" }}>
                              {stdoutText || "(no stdout)"}
                            </pre>
                            {stderrText && (
                              <pre
                                style={{ margin: "6px 0 0", whiteSpace: "pre-wrap", color: "#fda4af" }}
                              >
                                {stderrText}
                              </pre>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {hasMore && (
              <div style={{ display: "flex", justifyContent: "center", paddingTop: 6 }}>
                <button
                  type="button"
                  className="btn secondary small"
                  disabled={loadingMore}
                  onClick={() => void handleLoadMore()}
                >
                  {loadingMore ? "Loading older submissions..." : "Load older submissions"}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
