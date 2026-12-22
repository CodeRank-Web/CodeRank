"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { oneDark } from "@codemirror/theme-one-dark";
import { cpp } from "@codemirror/lang-cpp";
import { python } from "@codemirror/lang-python";
import { javascript } from "@codemirror/lang-javascript";
import { java } from "@codemirror/lang-java";
import { rust } from "@codemirror/lang-rust";
import { go } from "@codemirror/lang-go";
import { sql } from "@codemirror/lang-sql";
import type { Extension } from "@codemirror/state";
import {
  SUPPORTED_LANGUAGES,
  getDefaultTemplate,
  isAnyDefaultTemplate,
  normalizeLanguageId,
} from "@/lib/languages";

const DRAFT_PREFIX = "coderank:draft:v1:";
const DRAFT_LANG_PREFIX = "coderank:draft-lang:v1:";

function readLocalDraft(questionId: string, lang: string): string | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(`${DRAFT_PREFIX}${questionId}:${lang}`);
  } catch {
    return null;
  }
}

function writeLocalDraft(questionId: string, lang: string, value: string): void {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(`${DRAFT_PREFIX}${questionId}:${lang}`, value);
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

function clearLocalDraft(questionId: string, lang: string): void {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.removeItem(`${DRAFT_PREFIX}${questionId}:${lang}`);
  } catch {
    // Ignore storage errors
  }
}

function readLocalDraftLang(questionId: string): string | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(`${DRAFT_LANG_PREFIX}${questionId}`);
  } catch {
    return null;
  }
}

function writeLocalDraftLang(questionId: string, lang: string): void {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(`${DRAFT_LANG_PREFIX}${questionId}`, lang);
  } catch {
    // Ignore storage errors
  }
}

interface SampleCase {
  input: string;
  expectedOutput: string;
}

interface BankQuestion {
  id: string;
  title: string;
  description: string;
  difficulty: string;
  language: string;
  points: number;
  awardedPoints: number;
  starterCode: string;
  constraints: string;
  sampleCases: SampleCase[];
  totalTestCases: number;
  solved: boolean;
  savedCode: string;
  savedLanguage: string;
  passedTests: number;
}

interface ExecutionView {
  mode: "run" | "submit";
  correct?: boolean;
  verdict?: "Correct" | "Incorrect";
  passedTests?: number;
  totalTests?: number;
  stdout: string;
  stderr: string;
  newlyEarnedPoints?: number;
}

interface PastSubmission {
  id: string;
  language: string;
  code: string;
  passed_tests: number;
  total_tests: number;
  is_correct: boolean;
  verdict: string;
  awarded_points: number;
  created_at: string;
}

const POPULAR_LANGS = SUPPORTED_LANGUAGES.filter((l) => l.group === "popular");
const OTHER_LANGS = SUPPORTED_LANGUAGES.filter((l) => l.group === "other");

function getEditorExtensions(langId: string): Extension[] {
  const id = langId.toLowerCase();
  if (id === "c" || id === "cpp" || id === "c++" || id === "csharp" || id === "c#") {
    return [cpp()];
  }
  if (id === "python" || id === "python3" || id === "py") {
    return [python()];
  }
  if (id === "typescript" || id === "ts") {
    return [javascript({ typescript: true, jsx: true })];
  }
  if (id === "javascript" || id === "js" || id === "node") {
    return [javascript({ jsx: true })];
  }
  if (id === "java" || id === "kotlin" || id === "scala") {
    return [java()];
  }
  if (id === "rust" || id === "rs") {
    return [rust()];
  }
  if (id === "go" || id === "golang") {
    return [go()];
  }
  if (id === "sql" || id === "sqlite" || id === "postgres") {
    return [sql()];
  }
  return [];
}

export default function CandidateQuestionBankPanel() {
  const [questions, setQuestions] = useState<BankQuestion[]>([]);
  const [totalQuestionPoints, setTotalQuestionPoints] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [difficultyFilter, setDifficultyFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "solved" | "unsolved">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [language, setLanguage] = useState("javascript");
  const [code, setCode] = useState(() => getDefaultTemplate("javascript"));
  const [draftSaved, setDraftSaved] = useState(false);
  const [customInput, setCustomInput] = useState("");
  const [running, setRunning] = useState<"run" | "submit" | null>(null);

  const [runError, setRunError] = useState<string | null>(null);
  const [execView, setExecView] = useState<ExecutionView | null>(null);

  // Per-question submission history
  const [showHistory, setShowHistory] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyItems, setHistoryItems] = useState<PastSubmission[]>([]);

  const loadQuestions = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/candidate/questions", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to load question bank.");
        return;
      }
      const list: BankQuestion[] = data.questions || [];
      setQuestions(list);
      setTotalQuestionPoints(Number(data.totalQuestionPoints ?? 0) || 0);
      if (list.length > 0 && !selectedId) {
        const first = list[0];
        setSelectedId(first.id);
        const savedLangPref = readLocalDraftLang(first.id);
        const initLang = normalizeLanguageId(
          savedLangPref || first.savedLanguage || first.language || "javascript"
        );
        const localDraft = readLocalDraft(first.id, initLang);
        setLanguage(initLang);
        setCode(
          localDraft !== null
            ? localDraft
            : first.savedCode || first.starterCode || getDefaultTemplate(initLang)
        );
      }
    } catch {
      setErrorMsg("Network error while loading question bank.");
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    loadQuestions();
  }, [loadQuestions]);

  const selectedQuestion = useMemo(
    () => questions.find((q) => q.id === selectedId) ?? null,
    [questions, selectedId]
  );

  const loadHistory = useCallback(async (questionId: string) => {
    setHistoryLoading(true);
    try {
      const res = await fetch(
        `/api/candidate/questions/submissions?questionId=${encodeURIComponent(questionId)}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = await res.json();
        setHistoryItems(data.submissions ?? []);
      }
    } catch {
      // ignore transient history errors
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (showHistory && selectedId) {
      loadHistory(selectedId);
    }
  }, [showHistory, selectedId, loadHistory]);

  function selectQuestion(q: BankQuestion) {
    setSelectedId(q.id);
    const savedLangPref = readLocalDraftLang(q.id);
    const lang = normalizeLanguageId(savedLangPref || q.savedLanguage || q.language || "javascript");
    const localDraft = readLocalDraft(q.id, lang);
    setLanguage(lang);
    setCode(
      localDraft !== null ? localDraft : q.savedCode || q.starterCode || getDefaultTemplate(lang)
    );
    setCustomInput("");
    setRunError(null);
    setExecView(null);
    if (showHistory) {
      loadHistory(q.id);
    }
  }

  function handleLanguageChange(nextLang: string) {
    if (selectedId) {
      // Save current language's work before switching so nothing is lost
      writeLocalDraft(selectedId, language, code);
      writeLocalDraftLang(selectedId, nextLang);
    }
    setLanguage(nextLang);
    if (selectedId) {
      const localDraft = readLocalDraft(selectedId, nextLang);
      if (localDraft !== null) {
        setCode(localDraft);
        return;
      }
      if (
        selectedQuestion &&
        selectedQuestion.savedCode &&
        normalizeLanguageId(selectedQuestion.savedLanguage || "") === nextLang
      ) {
        setCode(selectedQuestion.savedCode);
        return;
      }
      // Switching to a fresh language (e.g. re-solving in another language): load clean template
      setCode(getDefaultTemplate(nextLang));
      return;
    }
    if (isAnyDefaultTemplate(code)) {
      setCode(getDefaultTemplate(nextLang));
    }
  }

  // Debounced localStorage draft auto-save per (questionId, language)
  useEffect(() => {
    if (!selectedId) return;
    setDraftSaved(false);
    const timer = setTimeout(() => {
      writeLocalDraft(selectedId, language, code);
      writeLocalDraftLang(selectedId, language);
      setDraftSaved(true);
    }, 400);
    return () => clearTimeout(timer);
  }, [selectedId, language, code]);

  const execute = useCallback(
    async (mode: "run" | "submit") => {
      if (!selectedQuestion || running !== null) return;
      setRunning(mode);
      setRunError(null);
      setExecView(null);

      try {
        const res = await fetch("/api/candidate/questions/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            questionId: selectedQuestion.id,
            language,
            code,
            mode,
            customInput: mode === "run" ? customInput : "",
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setRunError(data.error || "Execution failed.");
          return;
        }

        if (mode === "run") {
          setExecView({
            mode: "run",
            stdout: data.stdout || "",
            stderr: data.stderr || "",
          });
        } else {
          const newlyEarned = Number(data.newlyEarnedPoints ?? 0) || 0;
          if (data.correct) {
            clearLocalDraft(selectedQuestion.id, language);
          }
          setExecView({
            mode: "submit",
            correct: Boolean(data.correct),
            verdict: data.correct ? "Correct" : "Incorrect",
            passedTests: Number(data.passedTests ?? 0),
            totalTests: Number(data.totalTests ?? 0),
            stdout: data.stdout || "",
            stderr: data.stderr || "",
            newlyEarnedPoints: newlyEarned,
          });
          // Patch submitted question locally instead of refetching the entire question bank
          setQuestions((prev) =>
            prev.map((q) =>
              q.id === selectedQuestion.id
                ? {
                    ...q,
                    solved: q.solved || Boolean(data.correct),
                    awardedPoints: data.correct
                      ? Math.max(q.awardedPoints, q.points)
                      : q.awardedPoints,
                    savedCode: code,
                    savedLanguage: language,
                  }
                : q
            )
          );
          if (newlyEarned > 0) {
            setTotalQuestionPoints((prev) => prev + newlyEarned);
          }
          if (showHistory) {
            await loadHistory(selectedQuestion.id);
          }
        }
      } catch {
        setRunError("Network error while running code.");
      } finally {
        setRunning(null);
      }
    },
    [selectedQuestion, running, language, code, customInput, loadQuestions, showHistory, loadHistory]
  );

  // Keyboard shortcuts: Ctrl/Cmd+Enter -> Run, Ctrl/Cmd+Shift+Enter -> Submit
  const executeRef = useRef(execute);
  executeRef.current = execute;

  const handleEditorKeyDown = useCallback((e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      executeRef.current(e.shiftKey ? "submit" : "run");
    }
  }, []);

  const editorExtensions = useMemo(() => getEditorExtensions(language), [language]);

  const filteredQuestions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return questions.filter((item) => {
      if (difficultyFilter !== "all" && item.difficulty.toLowerCase() !== difficultyFilter) {
        return false;
      }
      if (statusFilter === "solved" && !item.solved) return false;
      if (statusFilter === "unsolved" && item.solved) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [questions, search, difficultyFilter, statusFilter]);

  const difficultyStats = useMemo(() => {
    const counts = {
      easy: { solved: 0, total: 0 },
      medium: { solved: 0, total: 0 },
      hard: { solved: 0, total: 0 },
    };
    for (const q of questions) {
      const d = q.difficulty.toLowerCase();
      if (d === "easy" || d === "medium" || d === "hard") {
        counts[d].total += 1;
        if (q.solved) counts[d].solved += 1;
      }
    }
    return counts;
  }, [questions]);

  const solvedCount = questions.filter((q) => q.solved).length;

  return (
    <div style={{ display: "grid", gap: 16 }}>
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

      {/* Top Filter & Breakdown Bar */}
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
          <input
            type="search"
            placeholder="Search problems..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{
              background: "#080e0b",
              color: "var(--text)",
              border: "1px solid var(--line)",
              borderRadius: 8,
              padding: "7px 11px",
              fontSize: 13,
              minWidth: 185,
            }}
          />
          <select
            aria-label="Filter difficulty"
            value={difficultyFilter}
            onChange={(e) => setDifficultyFilter(e.target.value)}
            style={{
              background: "#080e0b",
              color: "var(--text)",
              border: "1px solid var(--line)",
              borderRadius: 8,
              padding: "7px 10px",
              fontSize: 13,
            }}
          >
            <option value="all">All difficulties</option>
            <option value="easy">Easy (5 pts)</option>
            <option value="medium">Medium (10 pts)</option>
            <option value="hard">Hard (15 pts)</option>
          </select>
          <select
            aria-label="Filter status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "all" | "solved" | "unsolved")}
            style={{
              background: "#080e0b",
              color: "var(--text)",
              border: "1px solid var(--line)",
              borderRadius: 8,
              padding: "7px 10px",
              fontSize: 13,
            }}
          >
            <option value="all">All status</option>
            <option value="unsolved">Unsolved only</option>
            <option value="solved">Solved only</option>
          </select>
        </div>

        <div className="actions" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span className="pill" style={{ color: "#86efac", fontSize: 11 }}>
            Easy {difficultyStats.easy.solved}/{difficultyStats.easy.total}
          </span>
          <span className="pill" style={{ color: "#fcd34d", fontSize: 11 }}>
            Med {difficultyStats.medium.solved}/{difficultyStats.medium.total}
          </span>
          <span className="pill" style={{ color: "#fda4af", fontSize: 11 }}>
            Hard {difficultyStats.hard.solved}/{difficultyStats.hard.total}
          </span>
          <span className="pill">
            Solved: {solvedCount}/{questions.length}
          </span>
          <span
            className="pill"
            style={{
              background: "rgba(34, 197, 94, 0.14)",
              color: "#86efac",
              borderColor: "rgba(34, 197, 94, 0.35)",
              fontWeight: 700,
            }}
          >
            Earned: {totalQuestionPoints} pts
          </span>
          <button className="btn secondary small" onClick={loadQuestions} disabled={loading}>
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>
      </div>

      {loading && questions.length === 0 ? (
        <div className="panel">
          <div style={{ display: "grid", gap: 10 }} aria-busy="true" aria-label="Loading question bank">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="skeleton skeleton-row" />
            ))}
          </div>
        </div>
      ) : questions.length === 0 ? (
        <div className="panel">
          <div className="empty">
            No questions available in your program&apos;s question bank yet.
          </div>
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(230px, 290px) minmax(0, 1fr)",
            gap: 16,
            alignItems: "start",
          }}
        >
          {/* Left: Problem List */}
          <div
            className="panel"
            style={{
              padding: 12,
              display: "grid",
              gap: 8,
              maxHeight: 760,
              overflowY: "auto",
            }}
          >
            {filteredQuestions.length === 0 ? (
              <div className="empty">No matching questions.</div>
            ) : (
              filteredQuestions.map((q) => {
                const active = q.id === selectedId;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => selectQuestion(q)}
                    style={{
                      textAlign: "left",
                      padding: "10px 12px",
                      borderRadius: 10,
                      cursor: "pointer",
                      background: active ? "rgba(59, 130, 246, 0.16)" : "#080e0b",
                      border: active
                        ? "1px solid rgba(16, 185, 129, 0.55)"
                        : "1px solid var(--line)",
                      color: "var(--text)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 6,
                      }}
                    >
                      <strong style={{ fontSize: 13 }}>{q.title}</strong>
                      {q.solved && (
                        <span style={{ color: "#4ade80", fontSize: 12, fontWeight: 700 }}>
                          ✓ +{q.awardedPoints}
                        </span>
                      )}
                    </div>
                    <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                      <span className="pill" style={{ fontSize: 11 }}>
                        {q.difficulty}
                      </span>
                      <span className="pill" style={{ fontSize: 11 }}>
                        {q.points} pts
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Right: Problem Statement + CodeMirror Editor + Output Console */}
          {selectedQuestion && (
            <div style={{ display: "grid", gap: 14 }}>
              <div className="panel">
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                    marginBottom: 10,
                  }}
                >
                  <h3 style={{ margin: 0 }}>{selectedQuestion.title}</h3>
                  <div className="actions" style={{ gap: 6, flexWrap: "wrap" }}>
                    <span className="pill">{selectedQuestion.difficulty}</span>
                    <span className="pill">{selectedQuestion.points} pts</span>
                    {selectedQuestion.totalTestCases > 0 && (
                      <span className="pill">{selectedQuestion.totalTestCases} Test Cases</span>
                    )}
                    {selectedQuestion.solved && (
                      <span
                        className="pill"
                        style={{
                          background: "rgba(34, 197, 94, 0.16)",
                          color: "#86efac",
                          borderColor: "rgba(34, 197, 94, 0.4)",
                        }}
                        title="You already earned points for this question. You can re-solve it in any language for practice (0 pts)."
                      >
                        ✓ Solved · Practice Mode (0 pts)
                      </span>
                    )}
                    <button
                      type="button"
                      className="btn secondary small"
                      onClick={() => setShowHistory((v) => !v)}
                    >
                      {showHistory ? "Hide Submissions" : "My Submissions"}
                    </button>
                  </div>
                </div>

                {showHistory && (
                  <div
                    style={{
                      marginBottom: 14,
                      padding: 12,
                      borderRadius: 10,
                      background: "#080e0b",
                      border: "1px solid var(--line)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginBottom: 8,
                      }}
                    >
                      <strong style={{ fontSize: 12, color: "#94a3b8" }}>
                        Your Past Submissions ({historyItems.length})
                      </strong>
                      <button
                        type="button"
                        className="btn secondary small"
                        onClick={() => loadHistory(selectedQuestion.id)}
                        disabled={historyLoading}
                      >
                        {historyLoading ? "Loading..." : "↻ Refresh"}
                      </button>
                    </div>
                    {historyLoading && historyItems.length === 0 ? (
                      <div className="muted" style={{ fontSize: 12 }}>
                        Loading submission history...
                      </div>
                    ) : historyItems.length === 0 ? (
                      <div className="muted" style={{ fontSize: 12 }}>
                        No submissions for this problem yet.
                      </div>
                    ) : (
                      <div style={{ display: "grid", gap: 6, maxHeight: 220, overflowY: "auto" }}>
                        {historyItems.map((sub) => (
                          <div
                            key={sub.id}
                            style={{
                              display: "flex",
                              flexWrap: "wrap",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 8,
                              padding: "8px 10px",
                              borderRadius: 8,
                              background: "#0d1511",
                              border: "1px solid var(--line)",
                              fontSize: 12,
                            }}
                          >
                            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                              <span
                                style={{
                                  fontWeight: 700,
                                  color: sub.is_correct ? "#86efac" : "#fda4af",
                                }}
                              >
                                {sub.is_correct ? "✓ Correct" : "✕ Incorrect"}
                              </span>
                              <span className="pill" style={{ fontSize: 11 }}>
                                {sub.language}
                              </span>
                              <span className="muted">
                                {sub.passed_tests}/{sub.total_tests} tests
                              </span>
                              <span className="muted">
                                {new Date(sub.created_at).toLocaleString()}
                              </span>
                            </div>
                            <button
                              type="button"
                              className="btn secondary small"
                              onClick={() => {
                                setLanguage(normalizeLanguageId(sub.language));
                                setCode(sub.code);
                              }}
                            >
                              Load in Editor
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <p
                  style={{
                    margin: "0 0 12px",
                    fontSize: 14,
                    color: "#cbd5e1",
                    lineHeight: 1.6,
                    whiteSpace: "pre-wrap",
                  }}
                >
                  {selectedQuestion.description}
                </p>

                {selectedQuestion.constraints && (
                  <div
                    style={{
                      padding: "8px 12px",
                      borderRadius: 8,
                      background: "#080e0b",
                      border: "1px solid var(--line)",
                      fontSize: 12,
                      color: "#94a3b8",
                      marginBottom: 12,
                      whiteSpace: "pre-wrap",
                    }}
                  >
                    <strong>Constraints:</strong> {selectedQuestion.constraints}
                  </div>
                )}

                {selectedQuestion.sampleCases.length > 0 && (
                  <div style={{ display: "grid", gap: 8 }}>
                    <strong style={{ fontSize: 12, color: "#94a3b8" }}>Examples</strong>
                    {selectedQuestion.sampleCases.map((tc, idx) => (
                      <div
                        key={idx}
                        style={{
                          display: "grid",
                          gridTemplateColumns: "1fr 1fr",
                          gap: 10,
                          padding: 10,
                          borderRadius: 8,
                          background: "#080e0b",
                          border: "1px solid var(--line)",
                          fontSize: 12,
                        }}
                      >
                        <div>
                          <div className="muted" style={{ marginBottom: 4 }}>
                            Input #{idx + 1}
                          </div>
                          <pre style={{ margin: 0, whiteSpace: "pre-wrap" }}>
                            {tc.input || "(empty)"}
                          </pre>
                        </div>
                        <div>
                          <div className="muted" style={{ marginBottom: 4 }}>
                            Expected Output #{idx + 1}
                          </div>
                          <pre style={{ margin: 0, whiteSpace: "pre-wrap" }}>
                            {tc.expectedOutput || "(empty)"}
                          </pre>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* CodeMirror 6 Editor & Output Console */}
              <div className="panel" onKeyDown={handleEditorKeyDown}>
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 10,
                    marginBottom: 10,
                  }}
                >
                  <div className="actions" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <label htmlFor="qb-lang" style={{ fontSize: 12, color: "#94a3b8" }}>
                      Language:
                    </label>
                    <select
                      id="qb-lang"
                      value={language}
                      onChange={(e) => handleLanguageChange(e.target.value)}
                      style={{
                        background: "#080e0b",
                        color: "var(--text)",
                        border: "1px solid var(--line)",
                        borderRadius: 8,
                        padding: "6px 10px",
                        fontSize: 13,
                        minWidth: 200,
                      }}
                    >
                      <optgroup label="Popular Languages">
                        {POPULAR_LANGS.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.label}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="More Languages">
                        {OTHER_LANGS.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.label}
                          </option>
                        ))}
                      </optgroup>
                    </select>

                    <button
                      type="button"
                      className="btn secondary small"
                      onClick={() => {
                        if (selectedId) clearLocalDraft(selectedId, language);
                        setCode(selectedQuestion?.starterCode || getDefaultTemplate(language));
                        setDraftSaved(false);
                      }}
                      title="Reset editor to starter template and clear local draft"
                    >
                      Reset Template
                    </button>
                    {draftSaved && (
                      <span
                        style={{
                          fontSize: 11,
                          color: "#86efac",
                          background: "rgba(34, 197, 94, 0.12)",
                          border: "1px solid rgba(34, 197, 94, 0.3)",
                          borderRadius: 999,
                          padding: "2px 8px",
                        }}
                      >
                        ✓ Draft saved
                      </span>
                    )}
                  </div>

                  <div className="actions" style={{ gap: 8 }}>
                    <button
                      type="button"
                      className="btn secondary small"
                      disabled={running !== null}
                      onClick={() => execute("run")}
                      title="Shortcut: Ctrl+Enter"
                    >
                      {running === "run" ? "Running..." : "▶ Run Code"}
                    </button>
                    <button
                      type="button"
                      className="btn success small"
                      disabled={running !== null}
                      onClick={() => execute("submit")}
                      title={
                        selectedQuestion.solved
                          ? "Practice re-solve in any language (0 pts) · Ctrl+Shift+Enter"
                          : "Shortcut: Ctrl+Shift+Enter"
                      }
                    >
                      {running === "submit"
                        ? "Running Tests..."
                        : selectedQuestion.solved
                        ? "✓ Submit Practice (0 pts)"
                        : "✓ Submit"}
                    </button>
                  </div>
                </div>

                <div
                  style={{
                    borderRadius: 10,
                    overflow: "hidden",
                    border: "1px solid var(--line)",
                    fontSize: 13,
                  }}
                >
                  <CodeMirror
                    value={code}
                    height="360px"
                    theme={oneDark}
                    extensions={editorExtensions}
                    onChange={(val) => setCode(val)}
                    basicSetup={{
                      lineNumbers: true,
                      highlightActiveLineGutter: true,
                      foldGutter: true,
                      autocompletion: true,
                      bracketMatching: true,
                      closeBrackets: true,
                      indentOnInput: true,
                    }}
                  />
                </div>
                <div className="muted" style={{ fontSize: 11, marginTop: 6 }}>
                  Shortcuts: <code>Ctrl+Enter</code> to Run · <code>Ctrl+Shift+Enter</code> to Submit
                </div>

                <div style={{ marginTop: 10 }}>
                  <label
                    style={{ display: "block", fontSize: 12, color: "#94a3b8", marginBottom: 4 }}
                  >
                    Custom Input (optional — used with Run Code)
                  </label>
                  <textarea
                    rows={2}
                    value={customInput}
                    onChange={(e) => setCustomInput(e.target.value)}
                    placeholder="Leave blank to use sample input..."
                    style={{
                      width: "100%",
                      background: "#080e0b",
                      color: "var(--text)",
                      border: "1px solid var(--line)",
                      borderRadius: 8,
                      padding: "8px 10px",
                      fontSize: 12,
                      fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                      boxSizing: "border-box",
                    }}
                  />
                </div>

                {runError && (
                  <div
                    style={{
                      marginTop: 12,
                      padding: "10px 12px",
                      borderRadius: 8,
                      background: "rgba(244, 63, 94, 0.12)",
                      border: "1px solid rgba(244, 63, 94, 0.35)",
                      color: "#fda4af",
                      fontSize: 13,
                    }}
                  >
                    {runError}
                  </div>
                )}

                {execView && (
                  <div style={{ marginTop: 14, display: "grid", gap: 10 }}>
                    {execView.mode === "submit" && (
                      <div
                        style={{
                          padding: "12px 14px",
                          borderRadius: 10,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          flexWrap: "wrap",
                          gap: 8,
                          background: execView.correct
                            ? "rgba(34, 197, 94, 0.14)"
                            : "rgba(244, 63, 94, 0.14)",
                          border: execView.correct
                            ? "1px solid rgba(34, 197, 94, 0.45)"
                            : "1px solid rgba(244, 63, 94, 0.45)",
                          color: execView.correct ? "#86efac" : "#fda4af",
                          fontWeight: 700,
                          fontSize: 15,
                        }}
                      >
                        <span>
                          {execView.correct ? "✓ Correct" : "✕ Incorrect"}
                          {(execView.totalTests ?? 0) > 0
                            ? ` (${execView.passedTests ?? 0}/${execView.totalTests} test cases passed)`
                            : ""}
                        </span>
                        {execView.correct && (execView.newlyEarnedPoints ?? 0) > 0 && (
                          <span className="pill" style={{ color: "#86efac" }}>
                            +{execView.newlyEarnedPoints} pts
                          </span>
                        )}
                      </div>
                    )}

                    <div
                      style={{
                        padding: 12,
                        borderRadius: 10,
                        background: "#080e0b",
                        border: "1px solid var(--line)",
                        fontSize: 12,
                      }}
                    >
                      <div className="muted" style={{ marginBottom: 6, fontWeight: 600 }}>
                        Your Code Output
                      </div>
                      <pre
                        style={{
                          margin: 0,
                          whiteSpace: "pre-wrap",
                          color: "#e6edf7",
                          fontFamily:
                            "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                        }}
                      >
                        {execView.stdout || (execView.stderr ? "" : "(no output)")}
                      </pre>
                      {execView.stderr && (
                        <pre
                          style={{
                            margin: execView.stdout ? "8px 0 0" : 0,
                            whiteSpace: "pre-wrap",
                            color: "#fda4af",
                            fontFamily:
                              "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                          }}
                        >
                          {execView.stderr}
                        </pre>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
