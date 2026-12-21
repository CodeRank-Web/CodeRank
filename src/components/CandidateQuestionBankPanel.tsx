"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import {
  SUPPORTED_LANGUAGES,
  getDefaultTemplate,
  isAnyDefaultTemplate,
  normalizeLanguageId,
} from "@/lib/languages";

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

const POPULAR_LANGS = SUPPORTED_LANGUAGES.filter((l) => l.group === "popular");
const OTHER_LANGS = SUPPORTED_LANGUAGES.filter((l) => l.group === "other");

export default function CandidateQuestionBankPanel() {
  const [questions, setQuestions] = useState<BankQuestion[]>([]);
  const [totalQuestionPoints, setTotalQuestionPoints] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [difficultyFilter, setDifficultyFilter] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [language, setLanguage] = useState("javascript");
  const [code, setCode] = useState(() => getDefaultTemplate("javascript"));
  const [customInput, setCustomInput] = useState("");
  const [running, setRunning] = useState<"run" | "submit" | null>(null);

  const [runError, setRunError] = useState<string | null>(null);
  const [execView, setExecView] = useState<ExecutionView | null>(null);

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
        const initLang = normalizeLanguageId(first.savedLanguage || first.language || "javascript");
        setLanguage(initLang);
        setCode(first.savedCode || first.starterCode || getDefaultTemplate(initLang));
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

  function selectQuestion(q: BankQuestion) {
    setSelectedId(q.id);
    const lang = normalizeLanguageId(q.savedLanguage || q.language || "javascript");
    setLanguage(lang);
    setCode(q.savedCode || q.starterCode || getDefaultTemplate(lang));
    setCustomInput("");
    setRunError(null);
    setExecView(null);
  }

  function handleLanguageChange(nextLang: string) {
    setLanguage(nextLang);
    if (isAnyDefaultTemplate(code)) {
      setCode(getDefaultTemplate(nextLang));
    }
  }

  async function execute(mode: "run" | "submit") {
    if (!selectedQuestion) return;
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
        setExecView({
          mode: "submit",
          correct: Boolean(data.correct),
          verdict: data.correct ? "Correct" : "Incorrect",
          passedTests: Number(data.passedTests ?? 0),
          totalTests: Number(data.totalTests ?? 0),
          stdout: data.stdout || "",
          stderr: data.stderr || "",
          newlyEarnedPoints: Number(data.newlyEarnedPoints ?? 0) || 0,
        });
        await loadQuestions();
      }
    } catch {
      setRunError("Network error while running code.");
    } finally {
      setRunning(null);
    }
  }

  const filteredQuestions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return questions.filter((item) => {
      if (difficultyFilter !== "all" && item.difficulty.toLowerCase() !== difficultyFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [questions, search, difficultyFilter]);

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

      {/* Top Filter & Points Bar */}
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
              background: "#080d18",
              color: "var(--text)",
              border: "1px solid var(--line)",
              borderRadius: 8,
              padding: "7px 11px",
              fontSize: 13,
              minWidth: 200,
            }}
          />
          <select
            aria-label="Filter difficulty"
            value={difficultyFilter}
            onChange={(e) => setDifficultyFilter(e.target.value)}
            style={{
              background: "#080d18",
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
        </div>

        <div className="actions" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span className="pill">{SUPPORTED_LANGUAGES.length} Languages</span>
          <span className="pill">
            Solved: {solvedCount} / {questions.length}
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
          <div className="empty">Loading question bank...</div>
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
              maxHeight: 720,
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
                      background: active ? "rgba(59, 130, 246, 0.16)" : "#080d18",
                      border: active
                        ? "1px solid rgba(59, 130, 246, 0.55)"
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

          {/* Right: Problem Statement + Multi-Language Editor + Output Console */}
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
                  <div className="actions" style={{ gap: 6 }}>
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
                      >
                        ✓ Solved
                      </span>
                    )}
                  </div>
                </div>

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
                      background: "#080d18",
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
                          background: "#080d18",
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

              {/* Code Editor & Output Console */}
              <div className="panel">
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
                        background: "#080d18",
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
                      onClick={() => setCode(getDefaultTemplate(language))}
                      title="Reset editor to language starter template"
                    >
                      Reset Template
                    </button>
                  </div>

                  <div className="actions" style={{ gap: 8 }}>
                    <button
                      type="button"
                      className="btn secondary small"
                      disabled={running !== null}
                      onClick={() => execute("run")}
                    >
                      {running === "run" ? "Running..." : "▶ Run Code"}
                    </button>
                    <button
                      type="button"
                      className="btn success small"
                      disabled={running !== null}
                      onClick={() => execute("submit")}
                    >
                      {running === "submit" ? "Running Tests..." : "✓ Submit"}
                    </button>
                  </div>
                </div>

                <textarea
                  rows={14}
                  spellCheck={false}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Write your solution here..."
                  style={{
                    width: "100%",
                    background: "#060a12",
                    color: "#e6edf7",
                    border: "1px solid var(--line)",
                    borderRadius: 10,
                    padding: 12,
                    fontSize: 13,
                    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                    lineHeight: 1.5,
                    boxSizing: "border-box",
                    resize: "vertical",
                  }}
                />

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
                      background: "#080d18",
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

                {/* RESULT PANEL: Correct / Incorrect + Passed Test Count + Visible Code Output */}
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
                        background: "#080d18",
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
