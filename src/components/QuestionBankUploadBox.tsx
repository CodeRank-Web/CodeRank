"use client";

import { useState, useEffect, useRef } from "react";
import type { Program } from "@/lib/types";

interface QuestionBankUploadBoxProps {
  programs?: Program[];
  defaultProgramId?: string;
  onUploaded?: () => void;
}

const SAMPLE_CSV = [
  "title,description,difficulty,language,points,constraints,sample_input,sample_output,starter_code,test_cases",
  '"Sum of Even Numbers","Given a single line of space-separated integers, compute and print the sum of all even integers. If there are no even integers, print 0.",easy,javascript,5,"1 <= count <= 100000","1 2 3 4 5",6,"// Read from INPUT and print with console.log()","[{""input"":""1 2 3 4 5"",""expected_output"":""6"",""is_hidden"":false},{""input"":""1 3 5 7"",""expected_output"":""0"",""is_hidden"":false}]"',
].join("\n");

export default function QuestionBankUploadBox({
  programs = [],
  defaultProgramId = "",
  onUploaded,
}: QuestionBankUploadBoxProps) {
  const [programId, setProgramId] = useState(defaultProgramId);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setProgramId(defaultProgramId);
  }, [defaultProgramId]);

  async function handleFileChange(file: File | null) {
    if (!file) return;
    setUploading(true);
    setNotice(null);
    setErrorMsg(null);

    try {
      const formData = new FormData();
      formData.append("file", file);
      if (programId) {
        formData.append("programId", programId);
      }

      const res = await fetch("/api/admin/questions/upload", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();

      if (!res.ok) {
        setErrorMsg(data.error || "Failed to upload questions to database.");
        return;
      }

      const titles = Array.isArray(data.questions)
        ? (data.questions as Array<{ title?: string }>)
            .map((q) => q.title)
            .filter(Boolean)
            .slice(0, 5)
            .join(", ")
        : "";

      setNotice(
        `${data.message || `Uploaded ${data.insertedCount || 1} question(s) directly to database.`}${
          titles ? ` (${titles})` : ""
        }`
      );

      if (onUploaded) {
        onUploaded();
      }
    } catch {
      setErrorMsg("Network error while uploading question file.");
    } finally {
      setUploading(false);
      if (inputRef.current) {
        inputRef.current.value = "";
      }
    }
  }

  function downloadTemplate() {
    const blob = new Blob([SAMPLE_CSV], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "coderank_question_template.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="panel" style={{ marginBottom: 18 }}>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 12,
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div>
          <h3 style={{ margin: 0 }}>Direct Question Upload (.CSV / .JSON)</h3>
          <small className="muted">
            Upload a .csv or .json question file to insert directly into the Question Bank database immediately.
          </small>
        </div>

        <div className="actions" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          {programs.length > 0 && (
            <select
              aria-label="Target program for uploaded questions"
              value={programId}
              onChange={(e) => setProgramId(e.target.value)}
              disabled={uploading}
              style={{
                background: "#080d18",
                color: "var(--text)",
                border: "1px solid var(--line)",
                borderRadius: 8,
                padding: "7px 10px",
                fontSize: 13,
              }}
            >
              <option value="">Global (All Programs)</option>
              {programs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}

          <input
            ref={inputRef}
            type="file"
            accept=".csv,.json,.txt,.md,text/csv,application/json"
            style={{ display: "none" }}
            onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
          />

          <button
            type="button"
            className="btn small"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
          >
            {uploading ? "Uploading to Database..." : "⬆ Upload CSV / JSON"}
          </button>

          <button
            type="button"
            className="btn secondary small"
            onClick={downloadTemplate}
          >
            ⬇ Sample CSV
          </button>
        </div>
      </div>

      {notice && (
        <div
          style={{
            marginTop: 12,
            padding: "10px 12px",
            borderRadius: 8,
            background: "rgba(34, 197, 94, 0.12)",
            border: "1px solid rgba(34, 197, 94, 0.35)",
            color: "#86efac",
            fontSize: 13,
          }}
        >
          {notice}
        </div>
      )}

      {errorMsg && (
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
          {errorMsg}
        </div>
      )}
    </div>
  );
}
