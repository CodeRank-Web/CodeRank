"use client";

import { useState } from "react";
import type { Question } from "@/lib/types";

interface EditTestCase {
  stdin: string;
  expected_stdout: string;
  weight: number;
  is_hidden: boolean;
}

interface EditQuestionModalProps {
  question: Question;
  onClose: () => void;
  onSaved: () => void;
  notify: (text: string, isError?: boolean) => void;
}

export default function EditQuestionModal({
  question,
  onClose,
  onSaved,
  notify,
}: EditQuestionModalProps) {
  const [title, setTitle] = useState(question.title || "");
  const [difficulty, setDifficulty] = useState<"Easy" | "Medium" | "Hard">(
    question.difficulty === "Easy" || question.difficulty === "Hard"
      ? question.difficulty
      : "Medium"
  );
  const [points, setPoints] = useState<number>(question.points || 10);
  const [statement, setStatement] = useState(question.statement || "");
  const [sampleIn, setSampleIn] = useState(question.sample_input || "");
  const [sampleOut, setSampleOut] = useState(question.sample_output || "");
  const [testCases, setTestCases] = useState<EditTestCase[]>(() => {
    const existing = question.test_cases ?? [];
    if (existing.length === 0) {
      return [{ stdin: "", expected_stdout: "", weight: 1, is_hidden: true }];
    }
    return existing.map((tc) => ({
      stdin: tc.stdin ?? "",
      expected_stdout: tc.expected_stdout ?? "",
      weight: Number(tc.weight ?? 1) || 1,
      is_hidden: tc.is_hidden !== false,
    }));
  });
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    if (!title.trim()) return notify("Question title is required.", true);
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/questions/${question.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          difficulty,
          points,
          statement,
          sample_input: sampleIn,
          sample_output: sampleOut,
          allowed_languages:
            question.allowed_languages?.length > 0 ? question.allowed_languages : ["All"],
          test_cases: testCases,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        return notify(data.error || "Failed to update question.", true);
      }
      notify("Question updated.");
      onSaved();
      onClose();
    } catch {
      notify("Network error while saving question.", true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <div
        className="modal"
        style={{ maxWidth: 720, maxHeight: "90vh", overflowY: "auto" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h3 style={{ margin: 0 }}>Edit question</h3>
          <button className="close" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="form-grid">
          <div className="field full">
            <label>Title</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>

          <div className="field">
            <label>Difficulty</label>
            <select
              value={difficulty}
              onChange={(e) => {
                const next = e.target.value as "Easy" | "Medium" | "Hard";
                setDifficulty(next);
                setPoints(next === "Easy" ? 5 : next === "Hard" ? 15 : 10);
              }}
            >
              <option value="Easy">Easy</option>
              <option value="Medium">Medium</option>
              <option value="Hard">Hard</option>
            </select>
          </div>

          <div className="field">
            <label>Points</label>
            <input
              type="number"
              min={1}
              value={points}
              onChange={(e) => setPoints(Number(e.target.value))}
            />
          </div>

          <div className="field full">
            <label>Problem statement</label>
            <textarea
              rows={5}
              value={statement}
              onChange={(e) => setStatement(e.target.value)}
            />
          </div>

          <div className="field">
            <label>Sample input</label>
            <textarea
              rows={2}
              value={sampleIn}
              onChange={(e) => setSampleIn(e.target.value)}
            />
          </div>

          <div className="field">
            <label>Sample output</label>
            <textarea
              rows={2}
              value={sampleOut}
              onChange={(e) => setSampleOut(e.target.value)}
            />
          </div>

          <div className="field full">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 8,
              }}
            >
              <label style={{ margin: 0 }}>Test cases ({testCases.length})</label>
              <button
                type="button"
                className="btn secondary small"
                onClick={() =>
                  setTestCases((prev) => [
                    ...prev,
                    { stdin: "", expected_stdout: "", weight: 1, is_hidden: true },
                  ])
                }
              >
                ＋ Add test case
              </button>
            </div>

            <div style={{ display: "grid", gap: 8 }}>
              {testCases.map((tc, idx) => (
                <div
                  key={idx}
                  style={{
                    padding: 10,
                    borderRadius: 8,
                    background: "#080d18",
                    border: "1px solid var(--line)",
                    display: "grid",
                    gap: 8,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      fontSize: 12,
                    }}
                  >
                    <strong>Case #{idx + 1}</strong>
                    <div className="actions" style={{ gap: 8 }}>
                      <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12 }}>
                        <input
                          type="checkbox"
                          checked={tc.is_hidden}
                          onChange={(e) =>
                            setTestCases((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, is_hidden: e.target.checked } : item
                              )
                            )
                          }
                        />
                        Hidden
                      </label>
                      {testCases.length > 1 && (
                        <button
                          type="button"
                          className="btn danger small"
                          onClick={() =>
                            setTestCases((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    <textarea
                      rows={2}
                      placeholder="stdin"
                      value={tc.stdin}
                      onChange={(e) =>
                        setTestCases((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, stdin: e.target.value } : item
                          )
                        )
                      }
                    />
                    <textarea
                      rows={2}
                      placeholder="expected stdout"
                      value={tc.expected_stdout}
                      onChange={(e) =>
                        setTestCases((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, expected_stdout: e.target.value } : item
                          )
                        )
                      }
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="actions" style={{ marginTop: 18 }}>
          <button className="btn" disabled={saving} onClick={handleSave}>
            {saving ? "Saving..." : "Save changes"}
          </button>
          <button className="btn secondary" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
