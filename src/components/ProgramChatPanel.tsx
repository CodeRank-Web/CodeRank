"use client";

import {
  memo,
  useState,
  useEffect,
  useCallback,
  useRef,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { createClient } from "@/lib/supabase/client";
import { fetchAndCacheJson, getCachedJson } from "@/lib/clientCache";
import type { Program } from "@/lib/types";

interface ChatMessage {
  id: string;
  program_id: string;
  sender_id: string;
  sender_name: string;
  sender_role: string;
  body: string;
  created_at: string;
  optimistic?: boolean;
}

interface ProgramChatPanelProps {
  isAdmin: boolean;
  programs?: Program[];
  defaultProgramId?: string;
  defaultProgramName?: string;
}

function formatMessageTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function mergeIncoming(prev: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  if (incoming.length === 0) return prev;
  const existingIds = new Set(prev.map((m) => m.id));
  const additions: ChatMessage[] = [];
  for (const row of incoming) {
    if (!existingIds.has(row.id)) {
      additions.push(row);
      existingIds.add(row.id);
    }
  }
  if (additions.length === 0) return prev;
  const combined = [...prev, ...additions];
  combined.sort((a, b) => {
    if (a.optimistic && !b.optimistic) return 1;
    if (!a.optimistic && b.optimistic) return -1;
    return a.created_at.localeCompare(b.created_at);
  });
  return combined;
}

interface ChatBubbleProps {
  msg: ChatMessage;
  isMine: boolean;
  canDelete: boolean;
  deleting: boolean;
  onDelete: (id: string) => void;
}

const ChatBubble = memo(function ChatBubble({
  msg,
  isMine,
  canDelete,
  deleting,
  onDelete,
}: ChatBubbleProps) {
  const isStaff = msg.sender_role === "superadmin" || msg.sender_role === "admin";
  const roleLabel =
    msg.sender_role === "superadmin"
      ? "Superadmin"
      : msg.sender_role === "admin"
      ? "Admin"
      : "Candidate";

  return (
    <div
      style={{
        alignSelf: isMine ? "flex-end" : "flex-start",
        maxWidth: "78%",
        minWidth: 180,
        padding: "10px 13px",
        borderRadius: 12,
        opacity: msg.optimistic ? 0.68 : 1,
        transition: "opacity 120ms ease",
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
              background: isStaff
                ? "rgba(245, 158, 11, 0.18)"
                : "rgba(148, 163, 184, 0.15)",
              color: isStaff ? "#fcd34d" : "#94a3b8",
            }}
          >
            {roleLabel}
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <small className="muted" style={{ fontSize: 10 }}>
            {msg.optimistic ? "Sending..." : formatMessageTime(msg.created_at)}
          </small>
          {canDelete && !msg.optimistic && (
            <button
              type="button"
              title="Delete message"
              disabled={deleting}
              onClick={() => onDelete(msg.id)}
              style={{
                background: "none",
                border: "none",
                color: "#94a3b8",
                cursor: "pointer",
                padding: "0 2px",
                fontSize: 11,
                lineHeight: 1,
              }}
            >
              {deleting ? "..." : "×"}
            </button>
          )}
        </div>
      </div>

      <div
        style={{
          fontSize: 13.5,
          lineHeight: 1.48,
          whiteSpace: "pre-wrap",
          wordBreak: "break-word",
          color: "var(--text)",
        }}
      >
        {msg.body}
      </div>
    </div>
  );
});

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
  const [currentUserRole, setCurrentUserRole] = useState(isAdmin ? "admin" : "candidate");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [realtimeLive, setRealtimeLive] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const feedRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const scrollModeRef = useRef<"auto" | "smooth" | "none">("auto");
  const isNearBottomRef = useRef(true);
  const messagesRef = useRef<ChatMessage[]>([]);
  const currentUserIdRef = useRef<string>("");
  const lastLoadedProgramRef = useRef<string>("");
  const lastFullSyncRef = useRef<number>(0);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    currentUserIdRef.current = currentUserId;
  }, [currentUserId]);

  useEffect(() => {
    if (defaultProgramId) {
      setSelectedProgramId(defaultProgramId);
    } else if (isAdmin && !selectedProgramId && programs.length > 0) {
      setSelectedProgramId(programs[0].id);
    }
  }, [defaultProgramId, isAdmin, programs, selectedProgramId]);

  const [unreadBelowCount, setUnreadBelowCount] = useState(0);
  const prevMsgCountRef = useRef(0);

  const handleFeedScroll = useCallback(() => {
    const el = feedRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
    isNearBottomRef.current = nearBottom;
    if (nearBottom) {
      setUnreadBelowCount(0);
    }
  }, []);

  const jumpToLatest = useCallback(() => {
    const el = feedRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
    isNearBottomRef.current = true;
    setUnreadBelowCount(0);
  }, []);

  useEffect(() => {
    const prev = prevMsgCountRef.current;
    const next = messages.length;
    prevMsgCountRef.current = next;
    if (next > prev && prev > 0 && !isNearBottomRef.current) {
      setUnreadBelowCount((c) => c + (next - prev));
    } else if (next === 0 || isNearBottomRef.current) {
      setUnreadBelowCount(0);
    }
  }, [messages.length]);

  const fetchMessages = useCallback(
    async (opts?: { silent?: boolean; incremental?: boolean }) => {
      const silent = Boolean(opts?.silent);
      const wantIncremental = Boolean(opts?.incremental);

      // Avoid wasted initial fetch when admin hasn't auto-selected programs[0] yet
      if (isAdmin && !selectedProgramId && programs.length > 0) {
        return;
      }

      const params = new URLSearchParams();
      if (isAdmin && selectedProgramId) {
        params.set("programId", selectedProgramId);
      }

      // Pull only newer messages for the active room on rapid fallback syncs (full sync every 20s)
      const latestPersisted = [...messagesRef.current]
        .reverse()
        .find((m) => !m.optimistic && m.program_id === selectedProgramId);
      const canIncremental =
        wantIncremental &&
        Boolean(selectedProgramId) &&
        Boolean(latestPersisted?.created_at) &&
        Date.now() - lastFullSyncRef.current < 20_000;

      if (canIncremental && latestPersisted) {
        params.set("after", latestPersisted.created_at);
      }

      const qs = params.toString();
      const chatUrl = `/api/chat${qs ? `?${qs}` : ""}`;

      type ChatPayload = {
        incremental?: boolean;
        programId?: string;
        programName?: string;
        currentUserId?: string;
        currentUserRole?: string;
        messages?: ChatMessage[];
        error?: string;
      };

      let hadCached = false;
      if (!canIncremental && !silent) {
        const cached = getCachedJson<ChatPayload>(chatUrl, 120_000);
        if (cached && !cached.incremental) {
          hadCached = true;
          lastFullSyncRef.current = Date.now();
          if (cached.programId) {
            lastLoadedProgramRef.current = cached.programId;
          }
          setRoomProgramName(cached.programName || defaultProgramName || "Program Chat");
          setCurrentUserId(cached.currentUserId || "");
          if (cached.currentUserRole) setCurrentUserRole(cached.currentUserRole);
          setMessages(cached.messages || []);
          setLoading(false);
          setErrorMsg(null);
        } else {
          setLoading(true);
          setErrorMsg(null);
        }
      }

      try {
        let data: ChatPayload;
        if (canIncremental) {
          const res = await fetch(chatUrl, { cache: "no-store" });
          data = (await res.json()) as ChatPayload;
          if (!res.ok) {
            if (!silent) setErrorMsg(data.error || "Failed to load chat room.");
            return;
          }
        } else {
          data = await fetchAndCacheJson<ChatPayload>(chatUrl, {
            force: silent,
            freshMs: 8_000,
          });
        }

        if (data.incremental) {
          const incoming: ChatMessage[] = data.messages || [];
          if (incoming.length > 0) {
            setMessages((prev) => {
              const next = mergeIncoming(prev, incoming);
              if (next !== prev && isNearBottomRef.current) {
                scrollModeRef.current = "smooth";
              }
              return next;
            });
          }
          return;
        }

        lastFullSyncRef.current = Date.now();
        if (data.programId) {
          lastLoadedProgramRef.current = data.programId;
          if (data.programId !== selectedProgramId) {
            setSelectedProgramId(data.programId);
          }
        }
        setRoomProgramName(data.programName || defaultProgramName || "Program Chat");
        setCurrentUserId(data.currentUserId || "");
        if (data.currentUserRole) setCurrentUserRole(data.currentUserRole);

        const nextRows: ChatMessage[] = data.messages || [];
        setMessages((prev) => {
          const optimistics = prev.filter((m) => m.optimistic);
          const nextIds = new Set(nextRows.map((m) => m.id));
          const sameLength = prev.length === nextRows.length && optimistics.length === 0;
          if (sameLength && prev.every((m, idx) => m.id === nextRows[idx]?.id)) {
            return prev;
          }
          if (!silent) {
            scrollModeRef.current = "auto";
          } else if (
            nextRows.length > prev.length - optimistics.length &&
            isNearBottomRef.current
          ) {
            scrollModeRef.current = "smooth";
          }
          const remainingOptimistic = optimistics.filter(
            (opt) =>
              !nextIds.has(opt.id) &&
              !nextRows.some(
                (r) =>
                  r.sender_id === data.currentUserId &&
                  r.body === opt.body &&
                  Math.abs(Date.parse(r.created_at) - Date.parse(opt.created_at)) < 15_000
              )
          );
          return remainingOptimistic.length > 0
            ? [...nextRows, ...remainingOptimistic]
            : nextRows;
        });
      } catch (err) {
        if (!silent && !hadCached) {
          setErrorMsg(err instanceof Error ? err.message : "Network error while loading chat messages.");
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [isAdmin, selectedProgramId, defaultProgramName]
  );

  // Initial load per room (avoids double-fetch when initial GET resolves candidate's programId)
  useEffect(() => {
    if (selectedProgramId && lastLoadedProgramRef.current === selectedProgramId) {
      return;
    }
    scrollModeRef.current = "auto";
    isNearBottomRef.current = true;
    setMessages([]);
    fetchMessages({ silent: false, incremental: false });
  }, [selectedProgramId, fetchMessages]);

  // Adaptive background sync (pauses while tab is hidden; faster only when Realtime is offline)
  useEffect(() => {
    const intervalMs = realtimeLive ? 25_000 : 3_000;
    const interval = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      fetchMessages({ silent: true, incremental: true });
    }, intervalMs);

    const handleVisible = () => {
      if (document.visibilityState === "visible") {
        fetchMessages({ silent: true, incremental: false });
      }
    };
    document.addEventListener("visibilitychange", handleVisible);
    window.addEventListener("focus", handleVisible);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisible);
      window.removeEventListener("focus", handleVisible);
    };
  }, [realtimeLive, fetchMessages]);

  // Supabase Realtime instant subscription with explicit auth JWT sync (stable per room)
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
            // Drop matching optimistic placeholder if Realtime arrives before POST returns
            const withoutOpt = prev.filter(
              (m) =>
                !(
                  m.optimistic &&
                  m.body === incoming.body &&
                  Math.abs(Date.parse(m.created_at) - Date.parse(incoming.created_at)) < 15_000
                )
            );
            if (isNearBottomRef.current || incoming.sender_id === currentUserIdRef.current) {
              scrollModeRef.current = "smooth";
            }
            return [...withoutOpt, incoming];
          });
        }
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "program_chat_messages",
        },
        (payload) => {
          // Intentionally unfiltered by program_id so deletes propagate without REPLICA IDENTITY FULL
          if (!active) return;
          const removedId = (payload.old as { id?: string })?.id;
          if (!removedId) return;
          setMessages((prev) =>
            prev.some((m) => m.id === removedId)
              ? prev.filter((m) => m.id !== removedId)
              : prev
          );
        }
      );

    // Sync active session JWT before subscribing so RLS-backed Realtime events deliver reliably
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      if (data.session?.access_token) {
        supabase.realtime.setAuth(data.session.access_token);
      }
      channel.subscribe((status) => {
        if (active) {
          setRealtimeLive(status === "SUBSCRIBED");
        }
      });
    });

    const { data: authSub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.access_token) {
        supabase.realtime.setAuth(session.access_token);
      }
    });

    return () => {
      active = false;
      setRealtimeLive(false);
      authSub.subscription.unsubscribe();
      supabase.removeChannel(channel);
    };
  }, [selectedProgramId]);

  useEffect(() => {
    const mode = scrollModeRef.current;
    if (mode === "none") return;
    bottomRef.current?.scrollIntoView({ behavior: mode });
    scrollModeRef.current = "none";
  }, [messages]);

  const sendMessage = useCallback(
    async (e?: FormEvent) => {
      if (e) e.preventDefault();
      const body = draft.trim();
      if (!body) return;

      const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const optimisticMsg: ChatMessage = {
        id: tempId,
        program_id: selectedProgramId,
        sender_id: currentUserId || "me",
        sender_name: "You",
        sender_role: currentUserRole,
        body,
        created_at: new Date().toISOString(),
        optimistic: true,
      };

      setErrorMsg(null);
      setDraft("");
      scrollModeRef.current = "smooth";
      isNearBottomRef.current = true;
      setMessages((prev) => [...prev, optimisticMsg]);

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
          setMessages((prev) => prev.filter((m) => m.id !== tempId));
          setDraft((curr) => (curr ? curr : body));
          setErrorMsg(data.error || "Could not send message.");
          return;
        }
        const saved = data.message as ChatMessage | undefined;
        if (saved) {
          setMessages((prev) => {
            const withoutTemp = prev.filter((m) => m.id !== tempId);
            if (withoutTemp.some((m) => m.id === saved.id)) return withoutTemp;
            return [...withoutTemp, saved];
          });
        } else {
          setMessages((prev) => prev.filter((m) => m.id !== tempId));
        }
      } catch {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        setDraft((curr) => (curr ? curr : body));
        setErrorMsg("Network error while sending message.");
      }
    },
    [draft, selectedProgramId, currentUserId, currentUserRole]
  );

  const handleDeleteMessage = useCallback(async (messageId: string) => {
    const snapshot = messagesRef.current.find((m) => m.id === messageId);
    setDeletingId(messageId);
    setErrorMsg(null);
    setMessages((prev) => prev.filter((m) => m.id !== messageId));

    try {
      const res = await fetch(`/api/chat?messageId=${encodeURIComponent(messageId)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        if (snapshot) {
          setMessages((prev) => mergeIncoming(prev, [snapshot]));
        }
        setErrorMsg(data.error || "Could not delete message.");
      }
    } catch {
      if (snapshot) {
        setMessages((prev) => mergeIncoming(prev, [snapshot]));
      }
      setErrorMsg("Network error while deleting message.");
    } finally {
      setDeletingId(null);
    }
  }, []);

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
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
              onChange={(e) => {
                lastLoadedProgramRef.current = "";
                setSelectedProgramId(e.target.value);
              }}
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
            onClick={() => fetchMessages({ silent: false, incremental: false })}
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
      <div style={{ position: "relative" }}>
<div
        ref={feedRef}
        onScroll={handleFeedScroll}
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
          <div style={{ display: "grid", gap: 10 }} aria-busy="true" aria-label="Loading messages">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="skeleton skeleton-row" />
            ))}
          </div>
        ) : messages.length === 0 ? (
          <div className="empty">
            No messages yet in this program. Start the conversation below!
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = Boolean(msg.optimistic) || msg.sender_id === currentUserId;
            return (
              <ChatBubble
                key={msg.id}
                msg={msg}
                isMine={isMine}
                canDelete={isMine || isAdmin}
                deleting={deletingId === msg.id}
                onDelete={handleDeleteMessage}
              />
            );
          })
        )}
        <div ref={bottomRef} />
      </div>
        {unreadBelowCount > 0 && (
          <button
            type="button"
            className="btn small"
            onClick={jumpToLatest}
            style={{
              position: "absolute",
              bottom: 14,
              left: "50%",
              transform: "translateX(-50%)",
              zIndex: 5,
              borderRadius: 999,
              padding: "6px 14px",
              boxShadow: "0 8px 24px rgba(0, 0, 0, 0.55)",
            }}
          >
            ↓ {unreadBelowCount} new {unreadBelowCount === 1 ? "message" : "messages"}
          </button>
        )}
      </div>

      {/* Message Composer */}
      <form
        onSubmit={sendMessage}
        style={{
          display: "flex",
          gap: 10,
          alignItems: "flex-end",
        }}
      >
        <textarea
          rows={2}
          maxLength={2000}
          placeholder="Message your program... (Enter to send, Shift+Enter for new line)"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
          style={{
            flex: 1,
            resize: "vertical",
            minHeight: 46,
            maxHeight: 160,
            background: "#080d18",
            color: "var(--text)",
            border: "1px solid var(--line)",
            borderRadius: 10,
            padding: "10px 12px",
            fontSize: 13.5,
            lineHeight: 1.4,
            fontFamily: "inherit",
          }}
        />
        <button
          type="submit"
          className="btn"
          disabled={!draft.trim()}
          style={{ height: 46, paddingInline: 20 }}
        >
          Send
        </button>
      </form>
    </div>
  );
}
