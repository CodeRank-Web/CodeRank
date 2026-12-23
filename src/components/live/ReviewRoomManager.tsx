"use client";

import { useCallback, useEffect, useState } from "react";

interface ReviewParticipant {
  id: string;
  full_name: string;
  email: string;
}

interface ReviewRoomItem {
  id: string;
  slug: string;
  title: string;
  program_id: string | null;
  status: string;
  expires_at: string;
  participants?: ReviewParticipant[];
}

interface CandidateOption {
  id: string;
  full_name: string;
  email: string;
  program_id: string | null;
}

interface ReviewRoomManagerProps {
  isAdmin: boolean;
  programId: string;
  selectedSlug: string;
  onSelectSlug: (slug: string) => void;
}

export function ReviewRoomManager({
  isAdmin,
  programId,
  selectedSlug,
  onSelectSlug,
}: ReviewRoomManagerProps) {
  const [rooms, setRooms] = useState<ReviewRoomItem[]>([]);
  const [candidates, setCandidates] = useState<CandidateOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState("1-on-1 Screen Review");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [endingId, setEndingId] = useState<string | null>(null);

  const loadRooms = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = programId ? `?programId=${encodeURIComponent(programId)}` : "";
      const res = await fetch(`/api/rooms/review${qs}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not load review rooms.");
        return;
      }
      setRooms(data.rooms ?? []);
      if (isAdmin && Array.isArray(data.candidates)) {
        setCandidates(data.candidates);
      }
    } catch {
      setError("Network error while loading review rooms.");
    } finally {
      setLoading(false);
    }
  }, [isAdmin, programId]);

  useEffect(() => {
    void loadRooms();
  }, [loadRooms]);

  function toggleCandidate(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function handleCreateRoom() {
    if (selectedIds.length === 0) {
      setError("Select at least one candidate to invite.");
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const res = await fetch("/api/rooms/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim() || "1-on-1 Screen Review",
          programId: programId || null,
          participantIds: selectedIds,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to create review room.");
        return;
      }
      if (data.room) {
        setRooms((prev) => [data.room, ...prev]);
        onSelectSlug(data.room.slug);
        setSelectedIds([]);
      }
    } catch {
      setError("Network error while creating review room.");
    } finally {
      setCreating(false);
    }
  }

  async function handleEndRoom(roomId: string, slug: string) {
    setEndingId(roomId);
    setError(null);
    try {
      const res = await fetch("/api/rooms/review", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomId, status: "ended" }),
      });
      if (res.ok) {
        setRooms((prev) => prev.filter((r) => r.id !== roomId));
        if (selectedSlug === slug) onSelectSlug("");
      }
    } finally {
      setEndingId(null);
    }
  }

  return (
    <div className="field full" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {error && (
        <div className="hint" style={{ color: "#f87171", margin: 0 }}>
          {error}
        </div>
      )}

      {isAdmin && (
        <div
          style={{
            border: "1px solid var(--line)",
            borderRadius: 10,
            padding: 12,
            background: "rgba(16, 185, 129, 0.04)",
          }}
        >
          <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8 }}>
            Create private review room (invite-only)
          </div>
          <div style={{ display: "grid", gap: 8 }}>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Room title (e.g. Pod 3 Debugging)"
            />
            <div style={{ fontSize: 12, color: "var(--muted)" }}>
              Invite approved candidates ({selectedIds.length} selected):
            </div>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 6,
                maxHeight: 120,
                overflowY: "auto",
                padding: "4px 0",
              }}
            >
              {candidates.map((c) => {
                const checked = selectedIds.includes(c.id);
                return (
                  <label className="checkbox-pill" key={c.id} style={{ fontSize: 12 }}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCandidate(c.id)}
                    />
                    {c.full_name}
                  </label>
                );
              })}
              {!loading && candidates.length === 0 && (
                <span className="muted" style={{ fontSize: 12 }}>
                  No approved candidates found in this scope.
                </span>
              )}
            </div>
            <div>
              <button
                type="button"
                className="btn small"
                onClick={handleCreateRoom}
                disabled={creating || selectedIds.length === 0}
              >
                {creating ? "Creating..." : "＋ Create & invite"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
          <label style={{ margin: 0 }}>
            {isAdmin ? "Active private review rooms" : "Your invited review rooms"}
          </label>
          <button type="button" className="btn secondary small" onClick={loadRooms} disabled={loading}>
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>

        {rooms.length > 0 ? (
          <div className="list" style={{ gap: 6 }}>
            {rooms.map((r) => {
              const isSelected = selectedSlug.trim().toLowerCase() === r.slug;
              return (
                <div
                  key={r.id}
                  className="list-item"
                  style={{
                    borderColor: isSelected ? "var(--accent)" : undefined,
                    padding: "8px 10px",
                  }}
                >
                  <div>
                    <strong>{r.title}</strong>{" "}
                    <span className="pill" style={{ fontSize: 11 }}>{r.slug}</span>
                    {r.participants && r.participants.length > 0 && (
                      <small style={{ display: "block" }}>
                        Invited: {r.participants.map((p) => p.full_name).join(", ")}
                      </small>
                    )}
                  </div>
                  <div className="actions" style={{ gap: 6 }}>
                    <button
                      type="button"
                      className={isSelected ? "btn small" : "btn secondary small"}
                      onClick={() => onSelectSlug(r.slug)}
                    >
                      {isSelected ? "Selected" : "Select"}
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        className="btn danger small"
                        disabled={endingId === r.id}
                        onClick={() => handleEndRoom(r.id, r.slug)}
                      >
                        {endingId === r.id ? "Ending..." : "End"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          !loading && (
            <div className="hint" style={{ margin: "4px 0" }}>
              {isAdmin
                ? "No active review rooms yet. Create one above to invite candidates."
                : "No active review invitations yet. An admin must invite you to a private review room."}
            </div>
          )
        )}
      </div>

      <div>
        <label>Selected review room code</label>
        <input
          value={selectedSlug}
          onChange={(e) => onSelectSlug(e.target.value)}
          placeholder="Select a room above or paste an invited rev-... code"
        />
      </div>
    </div>
  );
}
