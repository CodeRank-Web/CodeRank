"use client";

import { useState, useEffect, useCallback, type FormEvent, useRef } from "react";
import ConfirmModal from "@/components/ConfirmModal";
import { fetchAndCacheJson, getCachedJson } from "@/lib/clientCache";

interface ActiveBan {
  id: string;
  reason: string;
  expires_at: string | null;
  created_at: string;
}

interface ManagedUser {
  id: string;
  full_name: string | null;
  email: string | null;
  role: string | null;
  program_id: string | null;
  isBanned: boolean;
  activeBan: ActiveBan | null;
}

interface BanHistoryItem {
  id: string;
  user_id: string;
  targetName: string;
  targetEmail: string;
  bannedByName: string;
  liftedByName: string | null;
  reason: string;
  expires_at: string | null;
  created_at: string;
  lifted_at: string | null;
  active: boolean;
}

type DurationPreset = "permanent" | "1" | "24" | "168" | "720";

interface BanManagementPayload {
  users?: ManagedUser[];
  history?: BanHistoryItem[];
  currentUserId?: string;
  currentUserRole?: string;
}

const BANS_ENDPOINT = "/api/admin/bans";

export default function BanManagementPanel() {
  const [users, setUsers] = useState<ManagedUser[]>(() => {
    const cached = getCachedJson<BanManagementPayload>(BANS_ENDPOINT, 120_000);
    return cached?.users ?? [];
  });
  const [history, setHistory] = useState<BanHistoryItem[]>(() => {
    const cached = getCachedJson<BanManagementPayload>(BANS_ENDPOINT, 120_000);
    return cached?.history ?? [];
  });
  const [currentUserId, setCurrentUserId] = useState<string>(() => {
    const cached = getCachedJson<BanManagementPayload>(BANS_ENDPOINT, 120_000);
    return cached?.currentUserId ?? "";
  });
  const [currentUserRole, setCurrentUserRole] = useState<string>(() => {
    const cached = getCachedJson<BanManagementPayload>(BANS_ENDPOINT, 120_000);
    return cached?.currentUserRole ?? "";
  });
  const [search, setSearch] = useState("");
  const [removeTarget, setRemoveTarget] = useState<ManagedUser | null>(null);
  const [loading, setLoading] = useState<boolean>(() => {
    const cached = getCachedJson<BanManagementPayload>(BANS_ENDPOINT, 120_000);
    return !cached;
  });
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Inline Ban modal/drawer state
  const [banTarget, setBanTarget] = useState<ManagedUser | null>(null);
  const [banReason, setBanReason] = useState("");
  const [banDuration, setBanDuration] = useState<DurationPreset>("24");

  const silentNextRef = useRef(false);
  const forceNextRef = useRef(false);

  const loadData = useCallback(async () => {
    const isSilent = silentNextRef.current;
    const force = forceNextRef.current;
    silentNextRef.current = false;
    forceNextRef.current = false;

    const cached = getCachedJson<BanManagementPayload>(BANS_ENDPOINT, 120_000);
    if (cached && !isSilent && !force) {
      setUsers(cached.users || []);
      setHistory(cached.history || []);
      setCurrentUserId(cached.currentUserId || "");
      setCurrentUserRole(cached.currentUserRole || "");
      setLoading(false);
    } else if (!isSilent) {
      setLoading(true);
    }

    setErrorMsg(null);
    try {
      const data = await fetchAndCacheJson<BanManagementPayload>(BANS_ENDPOINT, {
        force: force || isSilent,
        freshMs: 15_000,
      });
      setUsers(data.users || []);
      setHistory(data.history || []);
      setCurrentUserId(data.currentUserId || "");
      setCurrentUserRole(data.currentUserRole || "");
    } catch (err) {
      if (!cached) {
        setErrorMsg(
          err instanceof Error ? err.message : "Network error while loading moderation data."
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const onRefresh = (e: Event) => {
      const scopes = (e as CustomEvent<{ scopes?: string[] }>).detail?.scopes;
      if (!scopes || scopes.includes("bans")) {
        silentNextRef.current = true;
        void loadData();
      }
    };
    window.addEventListener("coderank:refresh", onRefresh);
    return () => window.removeEventListener("coderank:refresh", onRefresh);
  }, [loadData]);

  async function handleConfirmBan(e: FormEvent) {
    e.preventDefault();
    if (!banTarget) return;
    setBusyKey(`ban-${banTarget.id}`);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const durationHours = banDuration === "permanent" ? null : Number(banDuration);
      const res = await fetch("/api/admin/bans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: banTarget.id,
          reason: banReason.trim() || "Policy violation",
          durationHours,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to ban user.");
        return;
      }
      setNoticeMsg(
        `Banned ${banTarget.full_name || banTarget.email} (${
          banDuration === "permanent" ? "Permanent" : `${banDuration}h`
        }).`
      );
      setBanTarget(null);
      setBanReason("");
      forceNextRef.current = true;
      await loadData();
    } catch {
      setErrorMsg("Network error while banning user.");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleUnban(user: ManagedUser) {
    setBusyKey(`unban-${user.id}`);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await fetch("/api/admin/bans", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: user.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to unban user.");
        return;
      }
      setNoticeMsg(`Unbanned ${user.full_name || user.email}.`);
      forceNextRef.current = true;
      await loadData();
    } catch {
      setErrorMsg("Network error while unbanning user.");
    } finally {
      setBusyKey(null);
    }
  }

  function handleRemove(user: ManagedUser) {
    setRemoveTarget(user);
  }

  async function confirmRemove(user: ManagedUser) {
    setRemoveTarget(null);
    const label = user.full_name || user.email || user.id;

    setBusyKey(`remove-${user.id}`);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await fetch("/api/admin/users/remove", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: user.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to remove user.");
        return;
      }
      setNoticeMsg(`Permanently removed ${label}.`);
      if (banTarget?.id === user.id) {
        setBanTarget(null);
      }
      forceNextRef.current = true;
      await loadData();
    } catch {
      setErrorMsg("Network error while removing user.");
    } finally {
      setBusyKey(null);
    }
  }

  const filteredUsers = users.filter((u) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      (u.full_name || "").toLowerCase().includes(q) ||
      (u.email || "").toLowerCase().includes(q) ||
      (u.role || "").toLowerCase().includes(q)
    );
  });

  return (
    <div style={{ display: "grid", gap: 18 }}>
      {noticeMsg && (
        <div
          style={{
            padding: "10px 14px",
            borderRadius: 10,
            background: "rgba(34, 197, 94, 0.12)",
            border: "1px solid rgba(34, 197, 94, 0.35)",
            color: "#86efac",
            fontSize: 13,
          }}
        >
          {noticeMsg}
        </div>
      )}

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

      {banTarget && (
        <div
          className="panel"
          style={{
            border: "1px solid rgba(245, 158, 11, 0.45)",
            background: "#111827",
          }}
        >
          <h3 style={{ marginTop: 0 }}>
            Ban User: {banTarget.full_name || banTarget.email}
          </h3>
          <form onSubmit={handleConfirmBan} className="form-grid">
            <div className="field">
              <label>Restriction duration</label>
              <select
                value={banDuration}
                onChange={(e) => setBanDuration(e.target.value as DurationPreset)}
              >
                <option value="1">Temporary — 1 hour</option>
                <option value="24">Temporary — 24 hours</option>
                <option value="168">Temporary — 7 days</option>
                <option value="720">Temporary — 30 days</option>
                <option value="permanent">Permanent ban</option>
              </select>
            </div>
            <div className="field full">
              <label>Reason (saved to audit log &amp; shown to user)</label>
              <input
                required
                value={banReason}
                onChange={(e) => setBanReason(e.target.value)}
                placeholder="e.g. Plagiarism detected during assessment"
              />
            </div>
            <div className="actions" style={{ gridColumn: "1 / -1", gap: 10 }}>
              <button
                type="submit"
                className="btn small"
                disabled={busyKey === `ban-${banTarget.id}`}
                style={{ background: "#d97706", color: "#fff" }}
              >
                {busyKey === `ban-${banTarget.id}` ? "Banning..." : "Confirm Ban"}
              </button>
              <button
                type="button"
                className="btn secondary small"
                onClick={() => {
                  setBanTarget(null);
                  setBanReason("");
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="panel">
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 12,
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 14,
          }}
        >
          <div>
            <h3 style={{ margin: 0 }}>User Moderation Controls</h3>
            <small className="muted">
              Separate actions to Ban (temporary or permanent), Unban, or permanently Remove users.
            </small>
          </div>
          <div className="actions" style={{ gap: 8 }}>
            <input
              type="search"
              placeholder="Search name, email, role..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{
                background: "#080e0b",
                color: "var(--text)",
                border: "1px solid var(--line)",
                borderRadius: 8,
                padding: "7px 11px",
                fontSize: 13,
                minWidth: 210,
              }}
            />
            <button className="btn secondary small" onClick={() => { forceNextRef.current = true; void loadData(); }} disabled={loading}>
              {loading ? "Refreshing..." : "Refresh"}
            </button>
          </div>
        </div>

        {loading && users.length === 0 ? (
          <div style={{ display: "grid", gap: 10 }} aria-busy="true" aria-label="Loading users">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="skeleton skeleton-row" />
            ))}
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="empty">No matching users found.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid var(--line)" }}>
                  <th style={{ padding: "10px 8px" }}>User</th>
                  <th style={{ padding: "10px 8px" }}>Role</th>
                  <th style={{ padding: "10px 8px" }}>Status</th>
                  <th style={{ padding: "10px 8px" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((u) => {
                  const isSelf = u.id === currentUserId;
                  const protectedSuperadmin =
                    u.role === "superadmin" && currentUserRole !== "superadmin";
                  const locked = isSelf || protectedSuperadmin;

                  return (
                    <tr key={u.id} style={{ borderBottom: "1px solid var(--line)" }}>
                      <td style={{ padding: "10px 8px" }}>
                        <div style={{ fontWeight: 600 }}>{u.full_name || "Unnamed"}</div>
                        <small className="muted">{u.email || u.id}</small>
                      </td>
                      <td style={{ padding: "10px 8px" }}>
                        <span className="pill">{u.role || "candidate"}</span>
                      </td>
                      <td style={{ padding: "10px 8px" }}>
                        {u.isBanned && u.activeBan ? (
                          <div>
                            <span
                              className="pill"
                              style={{
                                background: "rgba(244, 63, 94, 0.16)",
                                color: "#fda4af",
                                borderColor: "rgba(244, 63, 94, 0.4)",
                              }}
                            >
                              Banned
                            </span>
                            <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 4 }}>
                              {u.activeBan.reason} ·{" "}
                              {u.activeBan.expires_at
                                ? `Until ${new Date(u.activeBan.expires_at).toLocaleString()}`
                                : "Permanent"}
                            </div>
                          </div>
                        ) : (
                          <span className="pill">Active</span>
                        )}
                      </td>
                      <td style={{ padding: "10px 8px" }}>
                        <div className="actions" style={{ gap: 8, flexWrap: "wrap" }}>
                          <button
                            type="button"
                            className="btn small"
                            disabled={locked || u.isBanned || busyKey !== null}
                            onClick={() => {
                              setBanTarget(u);
                              setBanReason("");
                              setBanDuration("24");
                            }}
                            style={{
                              background: locked || u.isBanned ? undefined : "#d97706",
                              color: locked || u.isBanned ? undefined : "#fff",
                              opacity: locked || u.isBanned ? 0.45 : 1,
                            }}
                          >
                            Ban
                          </button>

                          <button
                            type="button"
                            className="btn success small"
                            disabled={locked || !u.isBanned || busyKey !== null}
                            onClick={() => handleUnban(u)}
                            style={{
                              opacity: locked || !u.isBanned ? 0.45 : 1,
                            }}
                          >
                            {busyKey === `unban-${u.id}` ? "Unbanning..." : "Unban"}
                          </button>

                          <button
                            type="button"
                            className="btn danger small"
                            disabled={locked || busyKey !== null}
                            onClick={() => handleRemove(u)}
                            style={{
                              opacity: locked ? 0.45 : 1,
                            }}
                          >
                            {busyKey === `remove-${u.id}` ? "Removing..." : "Remove"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="panel">
        <h3 style={{ marginTop: 0 }}>Ban History &amp; Audit Trail</h3>
        {history.length === 0 ? (
          <div className="empty">No ban records yet.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid var(--line)" }}>
                  <th style={{ padding: "10px 8px" }}>User</th>
                  <th style={{ padding: "10px 8px" }}>Reason</th>
                  <th style={{ padding: "10px 8px" }}>Type / Expiry</th>
                  <th style={{ padding: "10px 8px" }}>State</th>
                  <th style={{ padding: "10px 8px" }}>Issued By</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id} style={{ borderBottom: "1px solid var(--line)" }}>
                    <td style={{ padding: "10px 8px" }}>
                      <div style={{ fontWeight: 600 }}>{h.targetName}</div>
                      <small className="muted">
                        {new Date(h.created_at).toLocaleString()}
                      </small>
                    </td>
                    <td style={{ padding: "10px 8px" }}>{h.reason}</td>
                    <td style={{ padding: "10px 8px" }}>
                      {h.expires_at
                        ? `Temp until ${new Date(h.expires_at).toLocaleString()}`
                        : "Permanent"}
                    </td>
                    <td style={{ padding: "10px 8px" }}>
                      {h.active ? (
                        <span
                          className="pill"
                          style={{
                            background: "rgba(244, 63, 94, 0.16)",
                            color: "#fda4af",
                          }}
                        >
                          Active
                        </span>
                      ) : h.lifted_at ? (
                        <span className="pill">
                          Unbanned ({new Date(h.lifted_at).toLocaleDateString()})
                        </span>
                      ) : (
                        <span className="pill">Expired</span>
                      )}
                    </td>
                    <td style={{ padding: "10px 8px" }}>{h.bannedByName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <ConfirmModal
        open={Boolean(removeTarget)}
        title="Permanently remove user?"
        message={
          removeTarget ? (
            <>
              Permanently remove{" "}
              <strong>{removeTarget.full_name || removeTarget.email || removeTarget.id}</strong>?
              This deletes their profile and login account and cannot be undone.
            </>
          ) : null
        }
        confirmLabel="Remove Permanently"
        danger
        busy={Boolean(removeTarget && busyKey === `remove-${removeTarget.id}`)}
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => {
          if (removeTarget) {
            void confirmRemove(removeTarget);
          }
        }}
      />
    </div>
  );
}
