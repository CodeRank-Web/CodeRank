"use client";

import type { Profile } from "@/lib/types";
import { initials, type AdminTab, type OverviewData } from "./types";

interface AdminOverviewTabProps {
  adminProfile: Profile;
  overview: OverviewData | null;
  maxPoints: number;
  busyAction: string | null;
  onSetTab: (tab: AdminTab) => void;
  onUpdateCandidate: (
    id: string,
    patch: { status?: "pending" | "approved" | "rejected"; role?: "admin" | "candidate"; program_id?: string | null }
  ) => void | Promise<void>;
}

export function AdminOverviewTab({
  adminProfile,
  overview,
  maxPoints,
  busyAction,
  onSetTab,
  onUpdateCandidate,
}: AdminOverviewTabProps) {
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">ADMIN CONSOLE</div>
          <h1>Welcome, {adminProfile.full_name.split(" ")[0]}</h1>
          <p className="sub">Live overview across your community tasks and question bank.</p>
        </div>
        <button className="btn" onClick={() => onSetTab("tasks")}>
          ＋ Manage tasks
        </button>
      </div>

      <div className="stats">
        <div className="card">
          <div className="stat-top">Total members <span>♙</span></div>
          <div className="stat-num">{overview?.stats.totalCandidates ?? 0}</div>
          <div className="trend">Synced with Supabase Auth</div>
        </div>
        <div className="card">
          <div className="stat-top">Pending approvals <span>◷</span></div>
          <div className="stat-num">{overview?.stats.pendingApprovals ?? 0}</div>
          <div className="muted" style={{ fontSize: 11 }}>Awaiting your review</div>
        </div>
        <div className="card">
          <div className="stat-top">Active tasks <span>📋</span></div>
          <div className="stat-num">{overview?.stats.activeTasks ?? 0}</div>
          <div className="muted" style={{ fontSize: 11 }}>
            {overview?.stats.totalQuestions ?? 0} questions in bank
          </div>
        </div>
        <div className="card">
          <div className="stat-top">Total submissions <span>▣</span></div>
          <div className="stat-num">{overview?.stats.totalSubmissions ?? 0}</div>
          <div className="muted" style={{ fontSize: 11 }}>Code &amp; task completions</div>
        </div>
      </div>

      <div className="grid2">
        <div className="card">
          <h3>Recent sign-ups</h3>
          <p className="hint">Approve verified Gmail accounts before they access tasks and question bank.</p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>CANDIDATE</th><th>STATUS</th><th>ACTION</th></tr>
              </thead>
              <tbody>
                {(overview?.recentCandidates ?? []).map((c) => (
                  <tr key={c.id}>
                    <td>
                      <div className="person">
                        <div className="mini">{initials(c.full_name)}</div>
                        <div>
                          <strong>{c.full_name}</strong>
                          <div className="muted" style={{ fontSize: 11 }}>{c.email}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className={`status ${c.status}`}>{c.status}</span>
                    </td>
                    <td>
                      {c.status === "pending" ? (
                        <button
                          className="btn success small"
                          onClick={() => onUpdateCandidate(c.id, { status: "approved" })}
                          type="button"
                          disabled={busyAction === `cand:${c.id}`}
                        >
                          {busyAction === `cand:${c.id}` ? "Approving..." : "Approve"}
                        </button>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
                {!overview?.recentCandidates.length && (
                  <tr><td colSpan={3} className="empty">No users yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 14 }}>
            <button className="btn secondary small" onClick={() => onSetTab("candidates")}>
              View all candidates →
            </button>
          </div>
        </div>

        <div className="card">
          <h3>Recent tasks</h3>
          <p className="hint">Latest allocated tasks across your program.</p>
          <div className="list">
            {(overview?.recentTasks ?? []).map((t) => (
              <div className="list-item" key={t.id}>
                <div>
                  <strong>{t.title}</strong>
                  <small>
                    {t.completed_count}/{t.assigned_count} completed · {t.points} pts
                  </small>
                </div>
                <button className="btn secondary small" onClick={() => onSetTab("tasks")}>
                  Open →
                </button>
              </div>
            ))}
            {!(overview?.recentTasks?.length) && (
              <div className="empty">No tasks created yet.</div>
            )}
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h3>Leaderboard snapshot</h3>
        <p className="hint">Top performers across tasks and question bank.</p>
        {(overview?.topLeaders ?? []).map((c, i) => (
          <div className="leader" key={c.id}>
            <div className="medal">{i === 0 ? "♛" : i + 1}</div>
            <div className="person">
              <div className="mini">{initials(c.full_name)}</div>
              <div>
                <strong>{c.full_name}</strong>
                <small className="muted" style={{ display: "block" }}>
                  {c.rank_title} · {c.completed_tasks ?? 0} tasks · {c.solved_questions ?? 0} solved
                </small>
              </div>
            </div>
            <div className="progress">
              <span style={{ width: `${Math.min(100, Math.round((c.points / maxPoints) * 100))}%` }} />
            </div>
            <div className="rank">{c.points} pts</div>
          </div>
        ))}
        {!(overview?.topLeaders?.length) && <div className="empty">No approved candidates yet.</div>}
        <div style={{ marginTop: 12 }}>
          <button className="btn secondary small" onClick={() => onSetTab("leaderboard")}>
            Open leaderboard →
          </button>
        </div>
      </div>
    </>
  );
}
