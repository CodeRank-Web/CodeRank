"use client";

import type { Dispatch, SetStateAction } from "react";
import type { Program } from "@/lib/types";
import type { AdminTab } from "./types";

interface AdminProgramsTabProps {
  programs: Program[];
  activeProgram: Program | null | undefined;
  activeProgramId: string;
  isSuperAdmin: boolean;
  newProgName: string;
  setNewProgName: Dispatch<SetStateAction<string>>;
  newProgDesc: string;
  setNewProgDesc: Dispatch<SetStateAction<string>>;
  busyAction: string | null;
  onSetActiveProgramId: (id: string) => void;
  onSetTab: (tab: AdminTab) => void;
  onCreateProgram: () => void | Promise<void>;
  onDeleteProgram: (id: string, name: string) => void;
  notify: (text: string, isError?: boolean) => void;
}

export function AdminProgramsTab({
  programs,
  activeProgram,
  activeProgramId,
  isSuperAdmin,
  newProgName,
  setNewProgName,
  newProgDesc,
  setNewProgDesc,
  busyAction,
  onSetActiveProgramId,
  onSetTab,
  onCreateProgram,
  onDeleteProgram,
  notify,
}: AdminProgramsTabProps) {
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">MULTI-PROGRAM ARCHITECTURE</div>
          <h1>Programs</h1>
          <p className="sub">
            Each program has isolated candidates, tasks, question banks, and leaderboards. All admins can access every program.
          </p>
        </div>
        {activeProgram && (
          <button className="btn secondary" onClick={() => onSetActiveProgramId("")}>
            Show all programs
          </button>
        )}
      </div>

      {isSuperAdmin && (
        <div className="panel">
          <h3>Create new program</h3>
          <p className="hint">Only superadmin can create or delete isolated programs.</p>
          <div className="form-grid">
            <div className="field">
              <label>Program name</label>
              <input
                value={newProgName}
                onChange={(e) => setNewProgName(e.target.value)}
                placeholder="e.g. DSA Cohort 2027"
              />
            </div>
            <div className="field">
              <label>Description</label>
              <input
                value={newProgDesc}
                onChange={(e) => setNewProgDesc(e.target.value)}
                placeholder="Short summary of this program"
              />
            </div>
          </div>
          <div style={{ marginTop: 12 }}>
            <button
              className="btn"
              onClick={onCreateProgram}
              type="button"
              disabled={busyAction === "create-program"}
            >
              {busyAction === "create-program" ? "Creating..." : "＋ Create program"}
            </button>
          </div>
        </div>
      )}

      <div className="panel">
        <h3>Active programs ({programs.length})</h3>
        <div className="list">
          {programs.map((p) => (
            <div className="list-item" key={p.id}>
              <div>
                <strong>
                  {p.name}{" "}
                  {activeProgramId === p.id && <span className="pill">Selected</span>}
                </strong>
                <small>
                  {p.description || "Isolated program workspace"} · {p.candidate_count ?? 0} candidates · {p.question_count ?? 0} questions · {p.task_count ?? 0} tasks
                </small>
              </div>
              <div className="actions">
                <button
                  className="btn secondary small"
                  onClick={() => {
                    onSetActiveProgramId(p.id);
                    onSetTab("overview");
                    notify(`Switched workspace to ${p.name}`);
                  }}
                >
                  Open workspace
                </button>
                {isSuperAdmin && programs.length > 1 && (
                  <button
                    className="btn danger small"
                    onClick={() => onDeleteProgram(p.id, p.name)}
                    type="button"
                    disabled={busyAction === `del-prog:${p.id}`}
                  >
                    {busyAction === `del-prog:${p.id}` ? "Deleting..." : "Delete"}
                  </button>
                )}
              </div>
            </div>
          ))}
          {programs.length === 0 && <div className="empty">No programs found.</div>}
        </div>
      </div>
    </>
  );
}
