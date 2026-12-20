"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { CandidateWindow, Question, Submission } from "@/lib/types";

const STARTER_CODE: Record<string, string> = {
  Python: `# Read from stdin and print answer to stdout
import sys

def solve():
    data = sys.stdin.read().split()
    if not data:
        return
    # Write your solution here

if __name__ == "__main__":
    solve()
`,
  "C++": `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    // Write your solution here
    return 0;
}
`,
  C: `#include <stdio.h>

int main(void) {
    // Write your solution here
    return 0;
}
`,
  Java: `import java.io.*;
import java.util.*;

public class Main {
    public static void main(String[] args) throws Exception {
        Scanner sc = new Scanner(System.in);
        // Write your solution here
    }
}
`,
};

interface TestVerdict {
  id: string;
  is_hidden: boolean;
  passed: boolean;
  verdict: string;
  time_ms: number;
  stdin?: string;
  expected_stdout?: string;
  actual_stdout?: string;
  stderr?: string;
}

export default function AssessmentIDE({ windowId }: { windowId: string }) {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [win, setWin] = useState<CandidateWindow | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);

  const [codeMap, setCodeMap] = useState<Record<string, { language: string; code: string }>>({});
  const [customInput, setCustomInput] = useState("");
  const [consoleTab, setConsoleTab] = useState<"output" | "input" | "verdicts">("output");
  const [runOutput, setRunOutput] = useState("");
  const [runError, setRunError] = useState("");
  const [verdicts, setVerdicts] = useState<TestVerdict[]>([]);
  const [lastAiFeedback, setLastAiFeedback] = useState<string | null>(null);

  const [running, setRunning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [saveState, setSaveState] = useState("Saved");
  const [remainingSec, setRemainingSec] = useState<number | null>(null);

  const autoFinishedRef = useRef(false);
  const clockOffsetRef = useRef(0);

  const fetchAssessment = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const res = await fetch(`/api/portal/assessments/${windowId}`);
      const data = await res.json();
      if (!res.ok) {
        setLoadError(data.error || "Unable to open assessment.");
        setLoading(false);
        return;
      }

      const w = data.window as CandidateWindow;
      const qs = (data.questions ?? []) as Question[];
      setWin(w);
      setQuestions(qs);
      setSubmissions(data.submissions ?? []);

      if (data.serverTime) {
        clockOffsetRef.current = new Date(data.serverTime).getTime() - Date.now();
      }

      const initMap: Record<string, { language: string; code: string }> = {};
      for (const q of qs) {
        const draft = w.drafts?.[q.id];
        const defaultLang = q.allowed_languages?.[0] || "Python";
        initMap[q.id] = {
          language: draft?.language || defaultLang,
          code: draft?.code ?? STARTER_CODE[defaultLang] ?? "",
        };
      }
      setCodeMap(initMap);
      if (qs[0]) setCustomInput(qs[0].sample_input || "");
    } catch {
      setLoadError("Network error while loading assessment.");
    } finally {
      setLoading(false);
    }
  }, [windowId]);

  useEffect(() => {
    fetchAssessment();
  }, [fetchAssessment]);

  const currentQuestion = questions[activeIdx];
  const currentEditor = currentQuestion
    ? codeMap[currentQuestion.id] || {
        language: currentQuestion.allowed_languages[0] || "Python",
        code: "",
      }
    : null;

  const isClosed =
    win?.status === "Submitted" || (remainingSec !== null && remainingSec <= 0);

  const handleFinish = useCallback(
    async (silent = false) => {
      if (finishing) return;
      if (!silent && !confirm("Finalize and submit your entire assessment? You won't be able to edit code afterward.")) {
        return;
      }
      setFinishing(true);
      try {
        await fetch(`/api/portal/assessments/${windowId}/finish`, { method: "POST" });
        router.push("/portal");
        router.refresh();
      } finally {
        setFinishing(false);
      }
    },
    [finishing, router, windowId]
  );

  // Server-synced countdown timer
  useEffect(() => {
    if (!win || win.status === "Submitted") return;
    const endsMs = new Date(win.ends_at).getTime();

    const tick = () => {
      const approxServerNow = Date.now() + clockOffsetRef.current;
      const sec = Math.max(0, Math.floor((endsMs - approxServerNow) / 1000));
      setRemainingSec(sec);
      if (sec === 0 && !autoFinishedRef.current) {
        autoFinishedRef.current = true;
        handleFinish(true);
      }
    };

    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [win, handleFinish]);

  // Debounced autosave every 6 seconds after edits
  useEffect(() => {
    if (!currentQuestion || !currentEditor || isClosed) return;
    setSaveState("Unsaved changes...");
    const t = setTimeout(async () => {
      setSaveState("Saving...");
      try {
        const res = await fetch(`/api/portal/assessments/${windowId}/draft`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            question_id: currentQuestion.id,
            language: currentEditor.language,
            code: currentEditor.code,
          }),
        });
        setSaveState(res.ok ? "Autosaved" : "Save failed");
      } catch {
        setSaveState("Save failed");
      }
    }, 3500);

    return () => clearTimeout(t);
  }, [currentQuestion?.id, currentEditor?.code, currentEditor?.language, isClosed, windowId]);

  function updateEditor(patch: Partial<{ language: string; code: string }>) {
    if (!currentQuestion) return;
    setCodeMap((prev) => {
      const cur = prev[currentQuestion.id] || { language: "Python", code: "" };
      return { ...prev, [currentQuestion.id]: { ...cur, ...patch } };
    });
  }

  function handleLanguageSwitch(nextLang: string) {
    if (!currentEditor) return;
    const isUntouchedTemplate = Object.values(STARTER_CODE).includes(currentEditor.code) || !currentEditor.code.trim();
    updateEditor({
      language: nextLang,
      code: isUntouchedTemplate ? STARTER_CODE[nextLang] ?? "" : currentEditor.code,
    });
  }

  async function handleRun() {
    if (!currentQuestion || !currentEditor || isClosed) return;
    setRunning(true);
    setConsoleTab("output");
    setRunOutput("Running in isolated sandbox...");
    setRunError("");
    try {
      const res = await fetch("/api/portal/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          window_id: windowId,
          question_id: currentQuestion.id,
          language: currentEditor.language,
          code: currentEditor.code,
          custom_input: customInput,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRunOutput("");
        setRunError(data.error || "Execution error");
        return;
      }
      const r = data.result;
      setRunOutput(
        `${r.output || "(no stdout)"}

[Exit code: ${r.exit_code} · Time: ${r.time_ms} ms]`
      );
      setRunError(r.error || "");
    } catch {
      setRunOutput("");
      setRunError("Network error while running code.");
    } finally {
      setRunning(false);
    }
  }

  async function handleSubmit() {
    if (!currentQuestion || !currentEditor || isClosed) return;
    setSubmitting(true);
    setConsoleTab("verdicts");
    setLastAiFeedback(null);
    try {
      const res = await fetch("/api/portal/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          window_id: windowId,
          question_id: currentQuestion.id,
          language: currentEditor.language,
          code: currentEditor.code,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setConsoleTab("output");
        setRunError(data.error || "Submission failed");
        return;
      }
      setVerdicts(data.testResults ?? []);
      if (data.submission) {
        setSubmissions((prev) => [data.submission, ...prev]);
        if (data.submission.ai_feedback) {
          setLastAiFeedback(
            `AI Code Review (${data.submission.ai_score ?? "—"}%): ${data.submission.ai_feedback}`
          );
        }
      }
    } catch {
      setConsoleTab("output");
      setRunError("Network error while grading submission.");
    } finally {
      setSubmitting(false);
    }
  }

  function formatTimer(sec: number | null) {
    if (sec === null) return "--:--";
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const pad = (n: number) => String(n).padStart(2, "0");
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  }

  if (loading) {
    return (
      <div className="auth-wrap">
        <div className="auth-card" style={{ textAlign: "center" }}>
          <p className="muted">Loading assessment workspace...</p>
        </div>
      </div>
    );
  }

  if (loadError || !win) {
    return (
      <div className="auth-wrap">
        <div className="auth-card">
          <h1>Cannot open assessment</h1>
          <div className="notice">{loadError || "Window unavailable."}</div>
          <Link href="/portal" className="btn">← Back to Portal</Link>
        </div>
      </div>
    );
  }

  const questionSubs = currentQuestion
    ? submissions.filter((s) => s.question_id === currentQuestion.id)
    : [];

  return (
    <div className="ide-shell">
      <header className="ide-bar">
        <div className="actions">
          <Link href="/portal" className="btn secondary small">← Portal</Link>
          <strong>{win.assessments?.name ?? "Assessment"}</strong>
          <span className="pill">{saveState}</span>
        </div>

        <div className="actions">
          {win.status === "Submitted" ? (
            <span className="status approved">SUBMITTED</span>
          ) : (
            <>
              <div
                className={`ide-timer ${
                  remainingSec !== null && remainingSec < 60
                    ? "danger"
                    : remainingSec !== null && remainingSec < 300
                    ? "warn"
                    : ""
                }`}
              >
                ◷ {formatTimer(remainingSec)}
              </div>
              <button className="btn danger small" onClick={() => handleFinish(false)} disabled={finishing}>
                {finishing ? "Finalizing..." : "Finish assessment"}
              </button>
            </>
          )}
        </div>
      </header>

      <div className="ide-main">
        {/* LEFT PANE: Problem Statement & Submissions */}
        <div className="ide-left">
          <div className="q-tabs">
            {questions.map((q, idx) => {
              const solved = submissions.some(
                (s) => s.question_id === q.id && s.verdict === "Accepted"
              );
              return (
                <button
                  key={q.id}
                  className={`q-tab ${idx === activeIdx ? "active" : ""}`}
                  onClick={() => {
                    setActiveIdx(idx);
                    setCustomInput(q.sample_input || "");
                    setVerdicts([]);
                    setLastAiFeedback(null);
                  }}
                >
                  Q{idx + 1}: {q.title} {solved ? "✓" : ""}
                </button>
              );
            })}
          </div>

          {currentQuestion ? (
            <>
              <div className="actions" style={{ marginBottom: 10 }}>
                <span className="pill">{currentQuestion.difficulty}</span>
                <span className="pill">{currentQuestion.points} pts</span>
              </div>
              <h2 style={{ margin: "4px 0 12px" }}>{currentQuestion.title}</h2>
              <div style={{ whiteSpace: "pre-wrap", color: "#d7e2f7", lineHeight: 1.65, marginBottom: 18 }}>
                {currentQuestion.statement}
              </div>

              {currentQuestion.sample_input && (
                <>
                  <strong style={{ fontSize: 12, color: "var(--muted)" }}>Sample Input</strong>
                  <pre className="code-block">{currentQuestion.sample_input}</pre>
                </>
              )}
              {currentQuestion.sample_output && (
                <>
                  <strong style={{ fontSize: 12, color: "var(--muted)" }}>Sample Output</strong>
                  <pre className="code-block">{currentQuestion.sample_output}</pre>
                </>
              )}

              {questionSubs.length > 0 && (
                <div style={{ marginTop: 22 }}>
                  <h3 style={{ fontSize: 14, marginBottom: 8 }}>Your submissions for this problem</h3>
                  <div className="list">
                    {questionSubs.map((s) => (
                      <div className="card" style={{ padding: 12 }} key={s.id}>
                        <div className="actions" style={{ justifyContent: "space-between" }}>
                          <div>
                            <span
                              className={`status ${
                                s.verdict === "Accepted"
                                  ? "approved"
                                  : s.verdict === "Partial"
                                  ? "pending"
                                  : "rejected"
                              }`}
                            >
                              {s.verdict}
                            </span>{" "}
                            <strong style={{ marginLeft: 6, fontSize: 12 }}>
                              {s.passed_tests}/{s.total_tests} tests · {s.final_points} pts
                            </strong>
                          </div>
                          <small className="muted">
                            {s.language} · {new Date(s.created_at).toLocaleTimeString()}
                          </small>
                        </div>
                        {s.ai_feedback && (
                          <div style={{ marginTop: 8, fontSize: 12, color: "#b9c8e4" }}>
                            <strong>AI Review ({s.ai_score}%):</strong> {s.ai_feedback}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="empty">No questions attached to this assessment.</div>
          )}
        </div>

        {/* RIGHT PANE: Code Editor & Execution Console */}
        <div className="ide-right">
          <div className="editor-toolbar">
            <div className="actions">
              <select
                style={{
                  background: "#0c1425",
                  color: "var(--text)",
                  border: "1px solid var(--line)",
                  borderRadius: 8,
                  padding: "7px 10px",
                  fontSize: 13,
                }}
                value={currentEditor?.language || "Python"}
                disabled={isClosed}
                onChange={(e) => handleLanguageSwitch(e.target.value)}
              >
                {(currentQuestion?.allowed_languages ?? ["C", "C++", "Python", "Java"]).map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>
              <span className="muted" style={{ fontSize: 11 }}>
                Ctrl+Enter to run
              </span>
            </div>

            <div className="actions">
              <button
                className="btn secondary small"
                onClick={handleRun}
                disabled={running || submitting || isClosed}
              >
                {running ? "Running..." : "▶ Run"}
              </button>
              <button
                className="btn success small"
                onClick={handleSubmit}
                disabled={running || submitting || isClosed}
              >
                {submitting ? "Grading..." : "✓ Submit solution"}
              </button>
            </div>
          </div>

          <textarea
            className="code-area"
            spellCheck={false}
            disabled={isClosed}
            value={currentEditor?.code ?? ""}
            onChange={(e) => updateEditor({ code: e.target.value })}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                handleRun();
                return;
              }
              if (e.key === "Tab") {
                e.preventDefault();
                const target = e.currentTarget;
                const start = target.selectionStart;
                const end = target.selectionEnd;
                const val = currentEditor?.code ?? "";
                updateEditor({ code: val.slice(0, start) + "    " + val.slice(end) });
                requestAnimationFrame(() => {
                  target.selectionStart = target.selectionEnd = start + 4;
                });
              }
            }}
          />

          <div className="console-box">
            <div className="console-tabs">
              <button
                className={consoleTab === "output" ? "active" : ""}
                onClick={() => setConsoleTab("output")}
              >
                Console Output
              </button>
              <button
                className={consoleTab === "input" ? "active" : ""}
                onClick={() => setConsoleTab("input")}
              >
                Custom Stdin
              </button>
              <button
                className={consoleTab === "verdicts" ? "active" : ""}
                onClick={() => setConsoleTab("verdicts")}
              >
                Test Verdicts ({verdicts.length})
              </button>
            </div>

            <div className="console-body">
              {consoleTab === "input" && (
                <textarea
                  style={{
                    width: "100%",
                    height: "100%",
                    background: "#080d1a",
                    color: "var(--text)",
                    border: "1px solid var(--line)",
                    borderRadius: 8,
                    padding: 10,
                    resize: "none",
                  }}
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                  placeholder="Enter stdin for Run..."
                />
              )}

              {consoleTab === "output" && (
                <>
                  {runError && (
                    <div style={{ color: "var(--red)", whiteSpace: "pre-wrap", marginBottom: 8 }}>
                      {runError}
                    </div>
                  )}
                  <div style={{ whiteSpace: "pre-wrap", color: "#d5e4ff" }}>
                    {runOutput || "Click ▶ Run to execute against sample or custom stdin."}
                  </div>
                </>
              )}

              {consoleTab === "verdicts" && (
                <>
                  {lastAiFeedback && (
                    <div className="notice" style={{ marginTop: 0 }}>
                      {lastAiFeedback}
                    </div>
                  )}
                  {verdicts.length === 0 ? (
                    <div className="muted">Submit your solution to run all sample and hidden test cases.</div>
                  ) : (
                    verdicts.map((v, idx) => (
                      <div
                        key={v.id}
                        style={{
                          padding: "8px 10px",
                          borderBottom: "1px solid var(--line)",
                          display: "flex",
                          flexDirection: "column",
                          gap: 4,
                        }}
                      >
                        <div className="actions" style={{ justifyContent: "space-between" }}>
                          <strong>
                            Test #{idx + 1} {v.is_hidden ? "(Hidden)" : "(Sample)"}
                          </strong>
                          <span className={`status ${v.passed ? "approved" : "rejected"}`}>
                            {v.verdict} · {v.time_ms}ms
                          </span>
                        </div>
                        {!v.is_hidden && !v.passed && (
                          <div style={{ color: "var(--muted)" }}>
                            Expected: <code>{v.expected_stdout}</code> | Got:{" "}
                            <code>{v.actual_stdout?.trim() || "(empty)"}</code>
                            {v.stderr ? ` | Err: ${v.stderr}` : ""}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
