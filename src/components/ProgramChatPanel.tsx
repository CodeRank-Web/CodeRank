"use client";

import { useState, useEffect, useCallback, useRef, type FormEvent, type KeyboardEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Program } from "@/lib/types";

interface ChatMessage {
  id: string;
  program_id: string;
  sender_id: string;
  sender_name: string;
  sender_role: string;
  body: string;
  created_at: string;
}

interface ProgramChatPanelProps {
  isAdmin: boolean;
  programs?: Program[];
  defaultProgramId?: string;
  defaultProgramName?: string;
}

export default function ProgramChatPanel({
  isAdmin,
  programs = [],
  defaultProgramId = "",
  defaultProgramName = "",
}: ProgramChatPanelProps) {
  const [selectedProgramId, setSelectedProgramId] = useState(
    defaultProgramId || (isAdmin && programs.length > 0 ? programs[0].id : "")
  );
  const [roomProgramName, setRoomProgramName] = useState(defaultProgramName);
  const [currentUserId, setCurrentUserId] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [realtimeLive, setRealtimeLive] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const shouldScrollRef = useRef(true);

  useEffect(() => {
    if (defaultProgramId) {
      setSelectedProgramId(defaultProgramId);
    } else if (isAdmin && !selectedProgramId && programs.length > 0) {
      setSelectedProgramId(programs[0].id);
    }
  }, [defaultProgramId, isAdmin, programs, selectedProgramId]);

  const fetchMessages = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setErrorMsg(null);
      try {
        const qs =
          isAdmin && selectedProgramId
            ? `?programId=${encodeURIComponent(selectedProgramId)}`
            : "";
        const res = await fetch(`/api/chat${qs}`, { cache: "no-store" });
        const data = await res.json();
        if (!res.ok) {
          setErrorMsg(data.error || "Failed to load chat room.");
          return;
        }
        if (data.programId && data.programId !== selectedProgramId) {
          setSelectedProgramId(data.programId);
        }
        setRoomProgramName(data.programName || defaultProgramName || "Program Chat");
        setCurrentUserId(data.currentUserId || "");
        setMessages((prev) => {
          const next: ChatMessage[] = data.messages || [];
          if (next.length > prev.length) {
            shouldScrollRef.current = true;
          }
          return next;
        });
      } catch {
        if (!silent) setErrorMsg("Network error while loading chat messages.");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [isAdmin, selectedProgramId, defaultProgramName]
  );

  // Initial load + 5-second background sync fallback
  useEffect(() => {
    shouldScrollRef.current = true;
    fetchMessages(false);
    const interval = setInterval(() => {
      fetchMessages(true);
    }, 5000);
    return () => clearInterval(interval);
  }, [fetchMessages]);

  // Supabase Realtime instant subscription scoped to selectedProgramId
  useEffect(() => {
    if (!selectedProgramId) return;
    let active = true;
    const supabase = createClient();
    const channel = supabase
      .channel(`program-chat-${selectedProgramId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "program_chat_messages",
          filter: `program_id=eq.${selectedProgramId}`,
        },
        (payload) => {
          if (!active) return;
          const incoming = payload.new as ChatMessage;
          setMessages((prev) => {
            if (prev.some((m) => m.id === incoming.id)) return prev;
            shouldScrollRef.current = true;
            return [...prev, incoming];
          });
        }
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "program_chat_messages",
          filter: `program_id=eq.${selectedProgramId}`,
        },
        (payload) => {
          if (!active) return;
          const removedId = (payload.old as { id?: string })?.id;
          if (!removedId) return;
          setMessages((prev) => prev.filter((m) => m.id !== removedId));
        }
      )
      .subscribe((status) => {
        if (active) {
          setRealtimeLive(status === "SUBSCRIBED");
        }
      });

    return () => {
      active = false;
      setRealtimeLive(false);
      supabase.removeChannel(channel);
    };
  }, [selectedProgramId]);

  useEffect(() => {
    if (shouldScrollRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
      shouldScrollRef.current = false;
    }
  }, [messages]);

  async function sendMessage(e?: FormEvent) {
    if (e) e.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;

    setSending(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          programId: selectedProgramId || undefined,
          body,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not send message.");
        return;
      }
      setDraft("");
      if (data.message) {
        shouldScrollRef.current = true;
        setMessages((prev) =>
          prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message]
        );
      }
    } catch {
      setErrorMsg("Network error while sending message.");
    } finally {
      setSending(false);
    }
  }

  async function handleDeleteMessage(messageId: string) {
    setDeletingId(messageId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/chat?messageId=${encodeURIComponent(messageId)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not delete message.");
        return;
      }
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
    } catch {
      setErrorMsg("Network error while deleting message.");
    } finally {
      setDeletingId(null);
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  }

  return (
    <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {/* Header & Program Selector */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 10,
          alignItems: "center",
          justifyContent: "space-between",
          paddingBottom: 10,
          borderBottom: "1px solid var(--line)",
        }}
      >
        <div>
          <h3 style={{ margin: 0 }}>{roomProgramName || "Program Live Chat"}</h3>
          <small className="muted">
            Open discussion room scoped exclusively to this program&apos;s members &amp; mentors.
          </small>
        </div>

        <div className="actions" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {isAdmin && programs.length > 0 && (
            <select
              aria-label="Select program chat room"
              value={selectedProgramId}
              onChange={(e) => setSelectedProgramId(e.target.value)}
              style={{
                background: "#080d18",
                color: "var(--text)",
                border: "1px solid var(--line)",
                borderRadius: 8,
                padding: "6px 10px",
                fontSize: 13,
              }}
            >
              {programs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}

          <span
            className="pill"
            style={{
              background: realtimeLive ? "rgba(34, 197, 94, 0.14)" : undefined,
              color: realtimeLive ? "#86efac" : undefined,
              borderColor: realtimeLive ? "rgba(34, 197, 94, 0.35)" : undefined,
            }}
          >
            {realtimeLive ? "● Live" : "● Syncing"}
          </span>

          <button
            type="button"
            className="btn secondary small"
            onClick={() => fetchMessages(false)}
            disabled={loading}
          >
            Refresh
          </button>
        </div>
      </div>

      {errorMsg && (
        <div
          style={{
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

      {/* Message Feed */}
      <div
        style={{
          height: 460,
          overflowY: "auto",
          padding: 14,
          borderRadius: 12,
          background: "#080d18",
          border: "1px solid var(--line)",
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        {loading && messages.length === 0 ? (
          <div className="empty">Loading messages...</div>
        ) : messages.length === 0 ? (
          <div className="empty">
            No messages yet in this program. Start the conversation below!
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = msg.sender_id === currentUserId;
            const canDelete = isMine || isAdmin;
            const roleLabel =
              msg.sender_role === "superadmin"
                ? "Superadmin"
                : msg.sender_role === "admin"
                ? "Admin"
                : "Candidate";

            return (
              <div
                key={msg.id}
                style={{
                  alignSelf: isMine ? "flex-end" : "flex-start",
                  maxWidth: "78%",
                  minWidth: 180,
                  padding: "10px 13px",
                  borderRadius: 12,
                  background: isMine ? "rgba(59, 130, 246, 0.18)" : "#0f172a",
                  border: isMine
                    ? "1px solid rgba(59, 130, 246, 0.4)"
                    : "1px solid rgba(148, 163, 184, 0.2)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    marginBottom: 4,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <strong style={{ fontSize: 12, color: isMine ? "#93c5fd" : "#e6edf7" }}>
                      {isMine ? "You" : msg.sender_name}
                    </strong>
                    <span
                      style={{
                        fontSize: 10,
                        padding: "1px 6px",
                        borderRadius: 999,
                        background:
                          msg.sender_role === "superadmin" || msg.sender_role === "admin"
                            ? "rgba(245, 158, 11, 0.18)"
                            : "rgba(148, 163, 184, 0.15)",
                        color:
                          msg.sender_role === "superadmin" || msg.sender_role === "admin"
                            ? "#fcd34d"
                            : "#94a3b8",
                      }}
                    >
                      {roleLabel}
                    </span>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <small className="muted" style={{ fontSize: 10 }}>
                      {new Date(msg.created_at).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </small>
                    {canDelete && (
                      <button
                        type="button"
                        title="Delete message"
                        disabled={deletingId === msg.id}
                        onClick={() => handleDeleteMessage(msg.id)}
                        style={{
                          background: "none",
                          border: "none",
                          color: "#94a3b8",
                          cursor: "pointer",
                          padding: "0 2px",
                          fontSize: 11,
                        }}
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </div>

                <div
                  style={{
                    fontSize: 13,
                    color: "#e6edf7",
                    lineHeight: 1.5,
                    whiteSpace: "pre-wrap",
                    wordBreak: "break-word",
                  }}
                >
                  {msg.body}
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <form onSubmit={sendMessage} style={{ display: "flex", gap: 10, alignItems: "flex-end" }}>
        <textarea
          rows={2}
          maxLength={2000}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={!selectedProgramId || sending}
          placeholder={
            selectedProgramId
              ? "Write a message... (Enter to send, Shift+Enter for new line)"
              : "No program selected"
          }
          style={{
            flex: 1,
            background: "#080d18",
            color: "var(--text)",
            border: "1px solid var(--line)",
            borderRadius: 10,
            padding: "10px 12px",
            fontSize: 13,
            resize: "none",
            boxSizing: "border-box",
          }}
        />
        <button
          type="submit"
          className="btn"
          disabled={!selectedProgramId || !draft.trim() || sending}
          style={{ height: 44, padding: "0 18px" }}
        >
          {sending ? "Sending..." : "Send"}
        </button>
      </form>
    </div>
  );
}
