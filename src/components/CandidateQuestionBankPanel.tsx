"use client";

import { useState, useEffect, useCallback, useMemo } from "react";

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

interface TestResult {
  index: number;
  passed: boolean;
  hidden: boolean;
  input: string;
  expectedOutput: string;
  actualOutput: string;
  stderr: string;
}

const DEFAULT_TEMPLATES: Record<string, string> = {
  javascript: "// Read input with readline() or full string INPUT\n// Output with console.log(...)\nconsole.log(INPUT.trim());\n",
  python: "import sys\ndata = sys.stdin.read().strip()\nprint(data)\n",
  cpp: "#include <iostream>\nusing namespace std;\nint main() {\n    // Write your solution here\n    return 0;\n}\n",
  c: "#include <stdio.h>\nint main() {\n    // Write your solution here\n    return 0;\n}\n",
  java: "import java.util.*;\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n    }\n}\n",
};

export default function CandidateQuestionBankPanel() {
  const [questions, setQuestions] = useState<BankQuestion[]>([]);
  const [totalQuestionPoints, setTotalQuestionPoints] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [difficultyFilter, setDifficultyFilter] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [language, setLanguage] = useState("javascript");
  const [code, setCode] = useState("");
  const [customInput, setCustomInput] = useState("");
  const [running, setRunning] = useState<"run" | "submit" | null>(null);

  const [runSummary, setRunSummary] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [customOutput, setCustomOutput] = useState<{ stdout: string; stderr: string } | null>(null);
  const [testResults, setTestResults] = useState<TestResult[]>([]);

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
        const initLang = (first.savedLanguage || first.language || "javascript").toLowerCase();
        setLanguage(initLang in DEFAULT_TEMPLATES ? initLang : "javascript");
        setCode(
          first.savedCode ||
            first.starterCode ||
            DEFAULT_TEMPLATES[initLang] ||
            DEFAULT_TEMPLATES.javascript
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

  function selectQuestion(q: BankQuestion) {
    setSelectedId(q.id);
    const lang = (q.savedLanguage || q.language || "javascript").toLowerCase();
    const safeLang = lang in DEFAULT_TEMPLATES ? lang : "javascript";
    setLanguage(safeLang);
    setCode(q.savedCode || q.starterCode || DEFAULT_TEMPLATES[safeLang]);
    setCustomInput("");
    setRunSummary(null);
    setRunError(null);
    setCustomOutput(null);
    setTestResults([]);
  }

  function handleLanguageChange(nextLang: string) {
    setLanguage(nextLang);
    if (!code.trim() || Object.values(DEFAULT_TEMPLATES).includes(code)) {
      setCode(DEFAULT_TEMPLATES[nextLang] || "");
    }
  }

  async function execute(mode: "run" | "submit") {
    if (!selectedQuestion) return;
    setRunning(mode);
    setRunSummary(null);
    setRunError(null);
    setCustomOutput(null);
    setTestResults([]);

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

      const earnedText =
        data.newlyEarnedPoints > 0
          ? ` (+${data.newlyEarnedPoints} pts added to your leaderboard score!)`
          : data.solved
          ? ` (Already earned ${data.awardedPoints} pts)`
          : "";

      if (
        data.mode === "custom" ||
        (data.totalTests === 0 && (data.stdout !== undefined || data.stderr !== undefined))
      ) {
        setCustomOutput({ stdout: data.stdout || "", stderr: data.stderr || "" });
        if (data.solved) {
          setRunSummary(`Solution saved and marked as solved!${earnedText}`);
          await loadQuestions();
        }
      } else {
        setTestResults(data.results || []);
        const summary = `${data.passedTests} / ${data.totalTests} test cases passed${
          data.solved ? ` — Solved!${earnedText}` : ""
        }`;
        setRunSummary(summary);
        if (mode === "submit") {
          await loadQuestions();
        }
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

      {/* Top Bar */}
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
            placeholder="Search questions..."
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
          <div className="empty">No questions available in your program&apos;s question bank yet.</div>
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(240px, 310px) minmax(0, 1fr)",
            gap: 16,
            alignItems: "start",
          }}
        >
          {/* Left: Read-Only Question List */}
          <div
            className="panel"
            style={{
              padding: 12,
              display: "grid",
              gap: 8,
              maxHeight: 680,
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

          {/* Right: Read-Only Problem Statement & Code Solver */}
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
                    <span className="pill">Read-only</span>
                    {selectedQuestion.solved && (
                      <span
                        className="pill"
                        style={{
                          background: "rgba(34, 197, 94, 0.16)",
                          color: "#86efac",
                          borderColor: "rgba(34, 197, 94, 0.4)",
                        }}
                      >
                        ✓ Solved (+{selectedQuestion.awardedPoints} pts)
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
                    <strong style={{ fontSize: 12, color: "#94a3b8" }}>Sample Test Cases</strong>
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

              {/* Code Editor & Runner */}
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
                  <div className="actions" style={{ gap: 8, alignItems: "center" }}>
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
                      }}
                    >
                      <option value="javascript">JavaScript (Node Sandbox)</option>
                      <option value="python">Python 3</option>
                      <option value="cpp">C++ (GCC)</option>
                      <option value="c">C (GCC)</option>
                      <option value="java">Java</option>
                    </select>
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
                      {running === "submit" ? "Submitting..." : "✓ Submit Solution"}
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
                  <label style={{ display: "block", fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>
                    Custom stdin (optional — used when clicking Run Code)
                  </label>
                  <textarea
                    rows={2}
                    value={customInput}
                    onChange={(e) => setCustomInput(e.target.value)}
                    placeholder="Leave blank to run against sample test cases..."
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

                {runSummary && (
                  <div
                    style={{
                      marginTop: 12,
                      padding: "10px 12px",
                      borderRadius: 8,
                      background: "rgba(34, 197, 94, 0.12)",
                      border: "1px solid rgba(34, 197, 94, 0.35)",
                      color: "#86efac",
                      fontSize: 13,
                      fontWeight: 600,
                    }}
                  >
                    {runSummary}
                  </div>
                )}

                {customOutput && (
                  <div
                    style={{
                      marginTop: 12,
                      padding: 12,
                      borderRadius: 8,
                      background: "#080d18",
                      border: "1px solid var(--line)",
                      fontSize: 12,
                    }}
                  >
                    <div className="muted" style={{ marginBottom: 4 }}>
                      Output:
                    </div>
                    <pre style={{ margin: 0, whiteSpace: "pre-wrap" }}>
                      {customOutput.stdout || "(no stdout)"}
                    </pre>
                    {customOutput.stderr && (
                      <pre style={{ margin: "8px 0 0", color: "#fda4af", whiteSpace: "pre-wrap" }}>
                        {customOutput.stderr}
                      </pre>
                    )}
                  </div>
                )}

                {testResults.length > 0 && (
                  <div style={{ marginTop: 12, display: "grid", gap: 8 }}>
                    {testResults.map((tr) => (
                      <div
                        key={tr.index}
                        style={{
                          padding: 10,
                          borderRadius: 8,
                          background: "#080d18",
                          border: tr.passed
                            ? "1px solid rgba(34, 197, 94, 0.35)"
                            : "1px solid rgba(244, 63, 94, 0.35)",
                          fontSize: 12,
                        }}
                      >
                        <div style={{ fontWeight: 700, color: tr.passed ? "#86efac" : "#fda4af" }}>
                          Test #{tr.index}: {tr.passed ? "Passed" : "Failed"}
                        </div>
                        {!tr.hidden && (
                          <div style={{ marginTop: 6, display: "grid", gap: 4 }}>
                            <div>
                              <span className="muted">Expected:</span> <code>{tr.expectedOutput}</code>
                            </div>
                            <div>
                              <span className="muted">Actual:</span> <code>{tr.actualOutput}</code>
                            </div>
                          </div>
                        )}
                        {tr.stderr && (
                          <pre style={{ margin: "6px 0 0", color: "#fda4af", whiteSpace: "pre-wrap" }}>
                            {tr.stderr}
                          </pre>
                        )}
                      </div>
                    ))}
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
