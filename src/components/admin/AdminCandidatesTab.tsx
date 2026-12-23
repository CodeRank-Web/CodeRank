"use client";

import type { Profile, Program } from "@/lib/types";
import { fmtDate, initials, type ConfirmActionModalState } from "./types";

interface AdminCandidatesTabProps {
  adminProfile: Profile;
  isSuperAdmin: boolean;
  programs: Program[];
  pendingCandidates: Profile[];
  approvedCandidates: Profile[];
  busyAction: string | null;
  onUpdateCandidate: (
    id: string,
    patch: { status?: "pending" | "approved" | "rejected"; role?: "admin" | "candidate"; program_id?: string | null }
  ) => void | Promise<void>;
  onOpenConfirmAction: (modal: ConfirmActionModalState) => void;
  notify: (text: string, isError?: boolean) => void;
}

export function AdminCandidatesTab({
  adminProfile,
  isSuperAdmin,
  programs,
  pendingCandidates,
  approvedCandidates,
  busyAction,
  onUpdateCandidate,
  onOpenConfirmAction,
  notify,
}: AdminCandidatesTabProps) {
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">ACCESS CONTROL</div>
          <h1>Candidates</h1>
          <p className="sub">Approve verified Gmail accounts before they can access tasks and the question bank.</p>
        </div>
        <button
          className="btn secondary"
          onClick={() => {
            navigator.clipboard.writeText(window.location.origin);
            notify("Portal sign-in link copied to clipboard!");
          }}
        >
          Copy invite link
        </button>
      </div>

      <div className="panel">
        <h3>Pending access requests</h3>
        <p className="hint">New members who signed in with Google appear here automatically.</p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>NAME</th><th>GMAIL</th><th>REQUESTED</th><th>STATUS</th><th>ACTION</th></tr>
            </thead>
            <tbody>
              {pendingCandidates.map((c) => (
                <tr key={c.id}>
                  <td>
                    <div className="person">
                      <div className="mini">{initials(c.full_name)}</div>
                      <strong>{c.full_name}</strong>
                    </div>
                  </td>
                  <td>{c.email}</td>
                  <td className="muted">{fmtDate(c.created_at)}</td>
                  <td><span className="status pending">PENDING</span></td>
                  <td>
                    <div className="actions">
                      <button
                        className="btn success small"
                        onClick={() => onUpdateCandidate(c.id, { status: "approved" })}
                        type="button"
                        disabled={busyAction === `cand:${c.id}`}
                      >
                        {busyAction === `cand:${c.id}` ? "Approving..." : "Approve"}
                      </button>
                      <button
                        className="btn danger small"
                        onClick={() => onUpdateCandidate(c.id, { status: "rejected" })}
                        type="button"
                        disabled={busyAction === `cand:${c.id}`}
                      >
                        {busyAction === `cand:${c.id}` ? "Updating..." : "Reject"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {pendingCandidates.length === 0 && (
                <tr><td colSpan={5} className="empty">No pending requests.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <h3>Approved members</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>MEMBER</th><th>EMAIL</th><th>ROLE</th><th>PROGRAM</th><th>RANK</th><th>POINTS</th><th>ACTION</th></tr>
            </thead>
            <tbody>
              {approvedCandidates.map((c) => (
                <tr key={c.id}>
                  <td>
                    <div className="person">
                      <div className="mini">{initials(c.full_name)}</div>
                      <strong>{c.full_name}</strong>
                    </div>
                  </td>
                  <td>{c.email}</td>
                  <td><span className="pill">{c.role}</span></td>
                  <td>
                    {c.role === "admin" || c.role === "superadmin" ? (
                      <span className="pill">All programs</span>
                    ) : isSuperAdmin || adminProfile.role === "admin" ? (
                      <select
                        value={c.program_id ?? ""}
                        onChange={(e) => onUpdateCandidate(c.id, { program_id: e.target.value })}
                        style={{
                          background: "#0d1511",
                          color: "var(--text)",
                          border: "1px solid var(--line)",
                          borderRadius: 8,
                          padding: "4px 8px",
                          fontSize: 12,
                        }}
                      >
                        <option value="" disabled>Unassigned</option>
                        {programs.map((p) => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                    ) : (
                      <span className="pill">{c.programs?.name ?? "Unassigned"}</span>
                    )}
                  </td>
                  <td className="rank">{c.rank_title}</td>
                  <td>{c.points}</td>
                  <td>
                    <div className="actions">
                      {c.role === "candidate" && (
                        <button
                          className="btn secondary small"
                          onClick={() =>
                            onOpenConfirmAction({
                              candidateId: c.id,
                              name: c.full_name || c.email || "this member",
                              email: c.email || "",
                              role: c.role,
                              action: "make_admin",
                            })
                          }
                          type="button"
                          disabled={busyAction === `cand:${c.id}`}
                        >
                          {busyAction === `cand:${c.id}` ? "Saving..." : "Make admin"}
                        </button>
                      )}
                      {isSuperAdmin && c.role === "admin" && c.id !== adminProfile.id && (
                        <button
                          className="btn secondary small"
                          onClick={() => onUpdateCandidate(c.id, { role: "candidate" })}
                          type="button"
                          disabled={busyAction === `cand:${c.id}`}
                        >
                          {busyAction === `cand:${c.id}` ? "Saving..." : "Set candidate"}
                        </button>
                      )}
                      {c.id !== adminProfile.id && c.role !== "superadmin" && (
                        <button
                          className="btn danger small"
                          onClick={() =>
                            onOpenConfirmAction({
                              candidateId: c.id,
                              name: c.full_name || c.email || "this member",
                              email: c.email || "",
                              role: c.role,
                              action: "revoke",
                            })
                          }
                          type="button"
                          disabled={busyAction === `cand:${c.id}`}
                        >
                          {busyAction === `cand:${c.id}` ? "Saving..." : "Revoke"}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
