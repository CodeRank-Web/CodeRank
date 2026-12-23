"use client";

import type { Dispatch, SetStateAction } from "react";
import QuestionBankUploadBox from "@/components/QuestionBankUploadBox";
import type { Program, Question } from "@/lib/types";
import {
  ALL_LANGUAGE_OPTIONS,
  isLanguageChecked,
  toggleLanguageSelection,
  type DraftTestCase,
} from "./types";

interface AdminQuestionsTabProps {
  programs: Program[];
  activeProgramId: string;
  questions: Question[];
  busyAction: string | null;
  qTitle: string;
  setQTitle: Dispatch<SetStateAction<string>>;
  qDifficulty: "Easy" | "Medium" | "Hard";
  setQDifficulty: Dispatch<SetStateAction<"Easy" | "Medium" | "Hard">>;
  qStatement: string;
  setQStatement: Dispatch<SetStateAction<string>>;
  qLanguages: string[];
  setQLanguages: Dispatch<SetStateAction<string[]>>;
  qPoints: number;
  setQPoints: Dispatch<SetStateAction<number>>;
  qSampleIn: string;
  setQSampleIn: Dispatch<SetStateAction<string>>;
  qSampleOut: string;
  setQSampleOut: Dispatch<SetStateAction<string>>;
  qTestCases: DraftTestCase[];
  setQTestCases: Dispatch<SetStateAction<DraftTestCase[]>>;
  onRefreshQuestions: () => void | Promise<void>;
  onCreateQuestion: () => void | Promise<void>;
  onEditQuestion: (q: Question) => void;
  onDeleteQuestion: (id: string) => void | Promise<void>;
}

export function AdminQuestionsTab({
  programs,
  activeProgramId,
  questions,
  busyAction,
  qTitle,
  setQTitle,
  qDifficulty,
  setQDifficulty,
  qStatement,
  setQStatement,
  qLanguages,
  setQLanguages,
  qPoints,
  setQPoints,
  qSampleIn,
  setQSampleIn,
  qSampleOut,
  setQSampleOut,
  qTestCases,
  setQTestCases,
  onRefreshQuestions,
  onCreateQuestion,
  onEditQuestion,
  onDeleteQuestion,
}: AdminQuestionsTabProps) {
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">CONTENT LIBRARY</div>
          <h1>Question bank</h1>
          <p className="sub">Upload CSV/PDF question sets or author questions with hidden test cases.</p>
        </div>
      </div>
      <QuestionBankUploadBox
        programs={programs}
        defaultProgramId={activeProgramId}
        onUploaded={() => { void onRefreshQuestions(); }}
      />

      <div className="panel">
        <h3>Create question manually</h3>
        <p className="hint">Define the statement, languages, sample I/O, and hidden grading test cases.</p>
        <div className="form-grid">
          <div className="field">
            <label>Question title</label>
            <input value={qTitle} onChange={(e) => setQTitle(e.target.value)} placeholder="e.g. Valid Parentheses" />
          </div>
          <div className="field">
            <label>Difficulty</label>
            <select value={qDifficulty} onChange={(e) => setQDifficulty(e.target.value as "Easy" | "Medium" | "Hard")}>
              <option>Easy</option>
              <option>Medium</option>
              <option>Hard</option>
            </select>
          </div>
          <div className="field full">
            <label>Problem statement (describe stdin / stdout format clearly)</label>
            <textarea value={qStatement} onChange={(e) => setQStatement(e.target.value)} placeholder="Describe the problem, input format, and expected stdout..." />
          </div>
          <div className="field">
            <label>Allowed languages</label>
            <div className="actions">
              {ALL_LANGUAGE_OPTIONS.map((lang) => (
                <label className="checkbox-pill" key={lang}>
                  <input
                    type="checkbox"
                    checked={isLanguageChecked(qLanguages, lang)}
                    onChange={(e) =>
                      setQLanguages((prev) =>
                        toggleLanguageSelection(prev, lang, e.target.checked)
                      )
                    }
                  />
                  {lang}
                </label>
              ))}
            </div>
          </div>
          <div className="field">
            <label>Points</label>
            <input type="number" min={1} value={qPoints} onChange={(e) => setQPoints(Number(e.target.value))} />
          </div>
          <div className="field">
            <label>Sample stdin (visible to candidates)</label>
            <textarea value={qSampleIn} onChange={(e) => setQSampleIn(e.target.value)} placeholder={"4 9\n2 7 11 15"} />
          </div>
          <div className="field">
            <label>Sample expected stdout</label>
            <textarea value={qSampleOut} onChange={(e) => setQSampleOut(e.target.value)} placeholder="0 1" />
          </div>

          <div className="field full">
            <label>Hidden / additional grading test cases</label>
            {qTestCases.map((tc, idx) => (
              <div className="tc-row" key={idx}>
                <textarea
                  style={{ minHeight: 54 }}
                  placeholder="stdin"
                  value={tc.stdin}
                  onChange={(e) => {
                    const next = [...qTestCases];
                    next[idx] = { ...tc, stdin: e.target.value };
                    setQTestCases(next);
                  }}
                />
                <textarea
                  style={{ minHeight: 54 }}
                  placeholder="expected stdout"
                  value={tc.expected_stdout}
                  onChange={(e) => {
                    const next = [...qTestCases];
                    next[idx] = { ...tc, expected_stdout: e.target.value };
                    setQTestCases(next);
                  }}
                />
                <input
                  type="number"
                  min={1}
                  title="Weight"
                  value={tc.weight}
                  onChange={(e) => {
                    const next = [...qTestCases];
                    next[idx] = { ...tc, weight: Number(e.target.value) || 1 };
                    setQTestCases(next);
                  }}
                />
                <select
                  value={tc.is_hidden ? "hidden" : "visible"}
                  onChange={(e) => {
                    const next = [...qTestCases];
                    next[idx] = { ...tc, is_hidden: e.target.value === "hidden" };
                    setQTestCases(next);
                  }}
                >
                  <option value="hidden">Hidden</option>
                  <option value="visible">Sample</option>
                </select>
                <button
                  className="btn danger small"
                  onClick={() => setQTestCases((prev) => prev.filter((_, i) => i !== idx))}
                >
                  ×
                </button>
              </div>
            ))}
            <div>
              <button
                className="btn secondary small"
                onClick={() =>
                  setQTestCases((prev) => [
                    ...prev,
                    { stdin: "", expected_stdout: "", weight: 2, is_hidden: true },
                  ])
                }
              >
                ＋ Add test case
              </button>
            </div>
          </div>
        </div>
        <div style={{ marginTop: 14 }}>
          <button
            className="btn"
            onClick={onCreateQuestion}
            type="button"
            disabled={busyAction === "create-question"}
          >
            {busyAction === "create-question" ? "Saving..." : "Save question"}
          </button>
        </div>
      </div>

      <div className="panel">
        <h3>
          Saved questions <span className="pill">{questions.length} questions</span>
        </h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>QUESTION</th><th>DIFFICULTY</th><th>LANGUAGES</th><th>TEST CASES</th><th>POINTS</th><th>ACTION</th></tr>
            </thead>
            <tbody>
              {questions.map((q) => (
                <tr key={q.id}>
                  <td><strong>{q.title}</strong></td>
                  <td>{q.difficulty}</td>
                  <td className="muted">{q.allowed_languages.includes("All") ? "All" : q.allowed_languages.join(", ")}</td>
                  <td className="muted">{q.test_cases?.length ?? 0} cases</td>
                  <td>{q.points}</td>
                  <td>
                    <div className="actions" style={{ gap: 6 }}>
                      <button
                        className="btn secondary small"
                        onClick={() => onEditQuestion(q)}
                      >
                        Edit
                      </button>
                      <button
                        className="btn danger small"
                        onClick={() => onDeleteQuestion(q.id)}
                        type="button"
                        disabled={busyAction === `del-q:${q.id}`}
                      >
                        {busyAction === `del-q:${q.id}` ? "Deleting..." : "Delete"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {questions.length === 0 && (
                <tr><td colSpan={6} className="empty">No questions in bank yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
