"use client";

import { createClient } from "@/lib/supabase/client";
import ConfirmModal from "@/components/ConfirmModal";
import { fetchAndCacheJson, getCachedJson, setCachedJson } from "@/lib/clientCache";

import { useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import SignOutButton from "@/components/SignOutButton";
import dynamic from "next/dynamic";
const LiveRoomPanel = dynamic(() => import("@/components/LiveRoomPanel"), { ssr: false, loading: () => <div className="panel"><div className="empty">Loading Live Room...</div></div> });
import EditQuestionModal from "@/components/admin/EditQuestionModal";
import AdminCodeSubmissionsPanel from "@/components/AdminCodeSubmissionsPanel";
import AdminSubmissionsPointsPanel from "@/components/AdminSubmissionsPointsPanel";
import BanManagementPanel from "@/components/BanManagementPanel";
import AdminTaskManagerPanel from "@/components/AdminTaskManagerPanel";
import PointsLeaderboardPanel from "@/components/PointsLeaderboardPanel";
import ProgramChatPanel from "@/components/ProgramChatPanel";
import WorldviewPanel from "@/components/WorldviewPanel";
import type {
  Program,
  Profile,
  Question,
  PlatformSettings,
} from "@/lib/types";

import {
  initials,
  PROGRAMMING_LANGUAGES,
  type AdminInitialData,
  type AdminTab,
  type OverviewData,
} from "./admin/types";
import { AdminOverviewTab } from "./admin/AdminOverviewTab";
import { AdminCandidatesTab } from "./admin/AdminCandidatesTab";
import { AdminQuestionsTab } from "./admin/AdminQuestionsTab";
import { AdminProgramsTab } from "./admin/AdminProgramsTab";
import { AdminSettingsTab } from "./admin/AdminSettingsTab";

export type { OverviewData, AdminInitialData };

export default function AdminConsole({
  adminProfile,
  initialData,
}: {
  adminProfile: Profile;
  initialData?: AdminInitialData;
}) {
  const [tab, setTab] = useState<AdminTab>("overview");
  const [deleteProgramTarget, setDeleteProgramTarget] = useState<{ id: string; name: string } | null>(null);
  const [visitedTabs, setVisitedTabs] = useState<Partial<Record<AdminTab, boolean>>>({
    overview: true,
  });

  useEffect(() => {
    setVisitedTabs((prev) => {
      if (prev[tab]) {
        // Tab already mounted: trigger silent background refresh (0ms UI + fresh data)
        if (
          tab === "submissions" ||
          tab === "zip_submissions" ||
          tab === "leaderboard" ||
          tab === "bans"
        ) {
          window.dispatchEvent(
            new CustomEvent("coderank:refresh", { detail: { scopes: [tab] } })
          );
        }
        return prev;
      }
      return { ...prev, [tab]: true };
    });
  }, [tab]);

  const [inLiveCall, setInLiveCall] = useState(false);

  const prefetchLiveRoom = useCallback(() => {
    void import("@/components/LiveRoomPanel");
  }, []);
  const [toastMsg, setToastMsg] = useState<{ text: string; isError?: boolean } | null>(null);

  const isSuperAdmin = adminProfile.role === "superadmin";

  const [programs, setPrograms] = useState<Program[]>(initialData?.programs ?? []);
  const [activeProgramId, setActiveProgramId] = useState<string>("");
  const [newProgName, setNewProgName] = useState("");
  const [newProgDesc, setNewProgDesc] = useState("");

  // Mandatory program selection modal when approving a candidate or demoting an admin
  const [programActionModal, setProgramActionModal] = useState<{
    candidate: Profile;
    mode: "approve" | "demote";
  } | null>(null);
  const [confirmActionModal, setConfirmActionModal] = useState<{
    candidateId: string;
    name: string;
    email: string;
    role: string;
    action: "make_admin" | "revoke";
  } | null>(null);
  const [modalProgramId, setModalProgramId] = useState("");

  const [overview, setOverview] = useState<OverviewData | null>(initialData?.overview ?? null);
  const [candidates, setCandidates] = useState<Profile[]>(initialData?.candidates ?? []);
  const [questions, setQuestions] = useState<Question[]>(initialData?.questions ?? []);
  const [editingQuestion, setEditingQuestion] = useState<Question | null>(null);
  const [leaderboard, setLeaderboard] = useState<Profile[]>(initialData?.leaderboard ?? []);
  const [settings, setSettings] = useState<PlatformSettings | null>(initialData?.settings ?? null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Manual Question Form state
  const [qTitle, setQTitle] = useState("");
  const [qDifficulty, setQDifficulty] = useState<"Easy" | "Medium" | "Hard">("Medium");
  const [qStatement, setQStatement] = useState("");
  const [qLanguages, setQLanguages] = useState<string[]>(() => ["All", ...PROGRAMMING_LANGUAGES]);
  const [qPoints, setQPoints] = useState(10);
  const [qSampleIn, setQSampleIn] = useState("");
  const [qSampleOut, setQSampleOut] = useState("");
  const [qTestCases, setQTestCases] = useState<
    Array<{ stdin: string; expected_stdout: string; weight: number; is_hidden: boolean }>
  >([{ stdin: "", expected_stdout: "", weight: 2, is_hidden: true }]);

  const notify = useCallback((text: string, isError = false) => {
    setToastMsg({ text, isError });
    setTimeout(() => setToastMsg(null), 3200);
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const qs = activeProgramId ? `?programId=${encodeURIComponent(activeProgramId)}` : "";
      const [progR, ovR, candR, qR, lbR, setR] = await Promise.all([
        fetch("/api/admin/programs", { cache: "no-store" }),
        fetch(`/api/admin/overview${qs}`, { cache: "no-store" }),
        fetch(`/api/admin/candidates${qs}`, { cache: "no-store" }),
        fetch(`/api/admin/questions${qs}`, { cache: "no-store" }),
        fetch(`/api/leaderboard${qs}`, { cache: "no-store" }),
        fetch("/api/admin/settings", { cache: "no-store" }),
      ]);
      if (progR.ok) {
        const progList: Program[] = (await progR.json()).programs ?? [];
        setPrograms(progList);
      }
      if (ovR.ok) setOverview(await ovR.json());
      if (candR.ok) setCandidates((await candR.json()).candidates ?? []);
      if (qR.ok) setQuestions((await qR.json()).questions ?? []);
      if (lbR.ok) setLeaderboard((await lbR.json()).leaderboard ?? []);
      if (setR.ok) setSettings((await setR.json()).settings ?? null);
    } catch {
      notify("Failed to load workspace data.", true);
    }
  }, [activeProgramId, notify]);

  const refreshOverview = useCallback(async () => {
    try {
      const qs = activeProgramId ? `?programId=${encodeURIComponent(activeProgramId)}` : "";
      const ovR = await fetch(`/api/admin/overview${qs}`, { cache: "no-store" });
      if (ovR.ok) setOverview(await ovR.json());
    } catch {
      // Ignore background overview refresh error
    }
  }, [activeProgramId]);

  const refreshPrograms = useCallback(async () => {
    try {
      const qs = activeProgramId ? `?programId=${encodeURIComponent(activeProgramId)}` : "";
      const [progR, ovR] = await Promise.all([
        fetch("/api/admin/programs", { cache: "no-store" }),
        fetch(`/api/admin/overview${qs}`, { cache: "no-store" }),
      ]);
      if (progR.ok) setPrograms((await progR.json()).programs ?? []);
      if (ovR.ok) setOverview(await ovR.json());
    } catch {
      notify("Failed to refresh programs.", true);
    }
  }, [activeProgramId, notify]);

  const refreshCandidates = useCallback(async () => {
    try {
      const qs = activeProgramId ? `?programId=${encodeURIComponent(activeProgramId)}` : "";
      const [candR, ovR, lbR] = await Promise.all([
        fetch(`/api/admin/candidates${qs}`, { cache: "no-store" }),
        fetch(`/api/admin/overview${qs}`, { cache: "no-store" }),
        fetch(`/api/leaderboard${qs}`, { cache: "no-store" }),
      ]);
      if (candR.ok) setCandidates((await candR.json()).candidates ?? []);
      if (ovR.ok) setOverview(await ovR.json());
      if (lbR.ok) setLeaderboard((await lbR.json()).leaderboard ?? []);
    } catch {
      notify("Failed to refresh candidates.", true);
    }
  }, [activeProgramId, notify]);

  const refreshQuestions = useCallback(async () => {
    try {
      const qs = activeProgramId ? `?programId=${encodeURIComponent(activeProgramId)}` : "";
      const [qR, ovR] = await Promise.all([
        fetch(`/api/admin/questions${qs}`, { cache: "no-store" }),
        fetch(`/api/admin/overview${qs}`, { cache: "no-store" }),
      ]);
      if (qR.ok) setQuestions((await qR.json()).questions ?? []);
      if (ovR.ok) setOverview(await ovR.json());
    } catch {
      notify("Failed to refresh questions.", true);
    }
  }, [activeProgramId, notify]);


  // Live approval requests: instant Realtime updates + tab-focus & 15s visible fallback
  const lastLiveSyncRef = useRef<number>(Date.now());

  useEffect(() => {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        lastLiveSyncRef.current = Date.now();
        void refreshCandidates();
      }, 300);
    };

    const onVisibleOrFocus = () => {
      if (document.visibilityState === "visible" && Date.now() - lastLiveSyncRef.current > 5000) {
        scheduleRefresh();
      }
    };

    document.addEventListener("visibilitychange", onVisibleOrFocus);
    window.addEventListener("focus", onVisibleOrFocus);

    const pollInterval = setInterval(() => {
      if (document.visibilityState === "visible") {
        lastLiveSyncRef.current = Date.now();
        void refreshCandidates();
        window.dispatchEvent(
          new CustomEvent("coderank:refresh", {
            detail: { scopes: ["submissions", "zip_submissions", "leaderboard", "bans"] },
          })
        );
      }
    }, 15000);

    const supabase = createClient();
    const channel = supabase
      .channel("admin-profiles-realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "profiles" },
        (payload: { eventType?: string; new?: Record<string, unknown> }) => {
          if (payload.eventType === "INSERT" && payload.new?.status === "pending") {
            const who = String(payload.new.full_name || payload.new.email || "A new candidate");
            notify(`New approval request from ${who}!`);
          }
          scheduleRefresh();
        }
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "question_submission_logs" },
        () => {
          notify("New code submission received!");
          window.dispatchEvent(
            new CustomEvent("coderank:refresh", {
              detail: { scopes: ["submissions", "leaderboard", "zip_submissions"] },
            })
          );
          scheduleRefresh();
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "task_assignments" },
        (payload: { eventType?: string; new?: Record<string, unknown> }) => {
          if (payload.new?.submitted_at || payload.new?.file_url) {
            notify("New task submission received!");
          }
          window.dispatchEvent(
            new CustomEvent("coderank:refresh", {
              detail: { scopes: ["zip_submissions", "leaderboard"] },
            })
          );
          scheduleRefresh();
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "question_solutions" },
        () => {
          window.dispatchEvent(
            new CustomEvent("coderank:refresh", {
              detail: { scopes: ["leaderboard", "zip_submissions"] },
            })
          );
        }
      )
      // admin-submissions-realtime marker
      .subscribe();

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      clearInterval(pollInterval);
      document.removeEventListener("visibilitychange", onVisibleOrFocus);
      window.removeEventListener("focus", onVisibleOrFocus);
      void supabase.removeChannel(channel);
    };
  }, [refreshCandidates, notify]);

  const skipInitialFetchRef = useRef(Boolean(initialData));
  const questionsLoadedForRef = useRef<string | null>(
    initialData?.deferredHydration ? null : activeProgramId
  );
  const settingsLoadedRef = useRef<boolean>(Boolean(initialData?.settings));

  useEffect(() => {
    if (skipInitialFetchRef.current) {
      skipInitialFetchRef.current = false;
      if (initialData?.deferredHydration) {
        let cancelled = false;
        const qs = activeProgramId ? `?programId=${encodeURIComponent(activeProgramId)}` : "";
        // Hydrate candidates + leaderboard on mount, and pre-warm Leaderboard & Submitted Code caches
        void Promise.all([
          fetch(`/api/admin/candidates${qs}`, { cache: "no-store" }),
          fetch(`/api/leaderboard${qs}`, { cache: "no-store" }),
          fetchAndCacheJson(`/api/leaderboard/points${qs}`).catch(() => null),
          fetchAndCacheJson(`/api/admin/code-submissions${qs}`).catch(() => null),
        ])
          .then(async ([candR, lbR]) => {
            if (cancelled) return;
            if (candR.ok) setCandidates((await candR.json()).candidates ?? []);
            if (lbR.ok) setLeaderboard((await lbR.json()).leaderboard ?? []);
          })
          .catch(() => {
            // Silent background hydration
          });
        return () => {
          cancelled = true;
        };
      }
      return;
    }
    questionsLoadedForRef.current = activeProgramId;
    settingsLoadedRef.current = true;
    refreshAll();
  }, [refreshAll, activeProgramId, initialData?.deferredHydration]);

  // Lazy-load Question Bank and Settings only when their tabs are opened
  useEffect(() => {
    if (tab === "questions" && questionsLoadedForRef.current !== activeProgramId) {
      questionsLoadedForRef.current = activeProgramId;
      const qs = activeProgramId ? `?programId=${encodeURIComponent(activeProgramId)}` : "";
      const qUrl = `/api/admin/questions${qs}`;
      const cachedQ = getCachedJson<{ questions?: Question[] }>(qUrl, 120_000);
      if (cachedQ?.questions) {
        setQuestions(cachedQ.questions);
      }
      void fetchAndCacheJson<{ questions?: Question[] }>(qUrl, { freshMs: 15_000 })
        .then((data) => {
          if (data.questions) setQuestions(data.questions);
        })
        .catch(() => {});
    } else if (tab === "settings" && !settingsLoadedRef.current) {
      settingsLoadedRef.current = true;
      const cached = getCachedJson<{ settings?: PlatformSettings }>("/api/admin/settings", 120_000);
      if (cached?.settings) {
        setSettings(cached.settings);
      }
      void fetchAndCacheJson<{ settings?: PlatformSettings }>("/api/admin/settings", {
        freshMs: 60_000,
      })
        .then((data) => {
          if (data.settings) {
        setSettings(data.settings);
        setCachedJson("/api/admin/settings", { settings: data.settings });
      }
        })
        .catch(() => {});
    }
  }, [tab, activeProgramId]);

  const applyCandidateUpdateLocally = useCallback((updated: Profile, prevStatus?: string) => {
    setCandidates((prev) => {
      const idx = prev.findIndex((c) => c.id === updated.id);
      if (idx === -1) return [updated, ...prev];
      const next = [...prev];
      next[idx] = { ...next[idx], ...updated };
      return next;
    });
    setOverview((prev) => {
      if (!prev) return prev;
      const existing = prev.recentCandidates.find((c) => c.id === updated.id);
      const beforeStatus = prevStatus ?? existing?.status;
      const wasPending = beforeStatus === "pending";
      const isPending = updated.status === "pending";
      const pendingDelta = (isPending ? 1 : 0) - (wasPending ? 1 : 0);
      return {
        ...prev,
        stats: {
          ...prev.stats,
          pendingApprovals: Math.max(0, prev.stats.pendingApprovals + pendingDelta),
        },
        recentCandidates: prev.recentCandidates.map((c) =>
          c.id === updated.id ? { ...c, ...updated } : c
        ),
      };
    });
  }, []);

  async function updateCandidate(
    id: string,
    patch: { status?: string; role?: string; program_id?: string | null }
  ) {
    // Intercept approval or admin->candidate demotion if no program was selected yet
    const target = candidates.find((c) => c.id === id) ?? overview?.recentCandidates.find((c) => c.id === id);
    if (patch.status === "approved" && !patch.program_id && target && target.role === "candidate") {
      setModalProgramId(activeProgramId || programs[0]?.id || "");
      setProgramActionModal({ candidate: target, mode: "approve" });
      return;
    }
    if (patch.role === "candidate" && !patch.program_id && target) {
      if (!isSuperAdmin) {
        return notify("Only superadmin can demote admins to candidate.", true);
      }
      setModalProgramId(activeProgramId || programs[0]?.id || "");
      setProgramActionModal({ candidate: target, mode: "demote" });
      return;
    }

    const actionKey = `cand:${id}`;
    if (busyAction === actionKey) return;
    setBusyAction(actionKey);
    try {
      const res = await fetch(`/api/admin/candidates/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) return notify(data.error || "Update failed", true);
      if (data.candidate) {
        applyCandidateUpdateLocally(data.candidate as Profile, target?.status);
      } else {
        void refreshCandidates();
      }
      notify("Member updated.");
    } catch {
      notify("Network error while updating member.", true);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleConfirmMemberAction() {
    if (!confirmActionModal) return;
    const { candidateId, action } = confirmActionModal;
    try {
      if (action === "make_admin") {
        await updateCandidate(candidateId, { role: "admin" });
      } else {
        await updateCandidate(candidateId, { status: "rejected" });
      }
    } finally {
      setConfirmActionModal(null);
    }
  }

  async function handleConfirmProgramAction() {
    if (!programActionModal) return;
    if (!modalProgramId) {
      return notify("Please select a program first.", true);
    }
    const { candidate, mode } = programActionModal;
    const payload =
      mode === "approve"
        ? { status: "approved", program_id: modalProgramId }
        : { role: "candidate", program_id: modalProgramId };
    if (busyAction === "modal-program") return;
    setBusyAction("modal-program");
    try {
      const res = await fetch(`/api/admin/candidates/${candidate.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) return notify(data.error || "Update failed", true);
      setProgramActionModal(null);
      if (data.candidate) {
        applyCandidateUpdateLocally(data.candidate as Profile, candidate.status);
      } else {
        void refreshCandidates();
      }
      notify(
        mode === "approve"
          ? `${candidate.full_name} approved and assigned to program.`
          : `${candidate.full_name} set to candidate and assigned to program.`
      );
    } catch {
      notify("Network error while updating member.", true);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCreateProgram() {
    if (!newProgName.trim()) return notify("Enter a program name.", true);
    if (busyAction === "create-program") return;
    setBusyAction("create-program");
    try {
      const res = await fetch("/api/admin/programs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newProgName, description: newProgDesc }),
      });
      const data = await res.json();
      if (!res.ok) return notify(data.error || "Could not create program", true);
      setNewProgName("");
      setNewProgDesc("");
      if (data.program) setPrograms((prev) => [data.program, ...prev]);
      notify(`Program "${data.program.name}" created.`);
      void refreshPrograms();
    } catch {
      notify("Network error while creating program.", true);
    } finally {
      setBusyAction(null);
    }
  }

  function handleDeleteProgram(id: string, name: string) {
    setDeleteProgramTarget({ id, name });
  }

  async function confirmDeleteProgram(id: string, name: string) {
    setDeleteProgramTarget(null);
    const actionKey = `del-prog:${id}`;
    if (busyAction === actionKey) return;
    setBusyAction(actionKey);
    const prevPrograms = programs;
    setPrograms((prev) => prev.filter((p) => p.id !== id));
    try {
      const res = await fetch(`/api/admin/programs/${id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPrograms(prevPrograms);
        return notify(data.error || "Could not delete program", true);
      }
      if (activeProgramId === id) setActiveProgramId("");
      notify(`Program "${name}" deleted.`);
      void refreshPrograms();
    } catch {
      setPrograms(prevPrograms);
      notify("Network error while deleting program.", true);
    } finally {
      setBusyAction(null);
    }
  }






  async function handleCreateQuestion() {
    if (!qTitle.trim() || !qStatement.trim()) {
      return notify("Enter both question title and problem statement.", true);
    }

    const compiledCases = [];
    if (qSampleOut.trim()) {
      compiledCases.push({
        stdin: qSampleIn,
        expected_stdout: qSampleOut,
        weight: 1,
        is_hidden: false,
      });
    }
    for (const tc of qTestCases) {
      if (tc.expected_stdout.trim()) {
        compiledCases.push(tc);
      }
    }

    const targetProgramId = activeProgramId || programs[0]?.id;
    if (!targetProgramId) return notify("Create a program first.", true);
    if (busyAction === "create-question") return;
    setBusyAction("create-question");
    try {
      const res = await fetch("/api/admin/questions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          program_id: targetProgramId,
          title: qTitle,
          difficulty: qDifficulty,
          statement: qStatement,
          allowed_languages: qLanguages,
          points: qPoints,
          sample_input: qSampleIn,
          sample_output: qSampleOut,
          test_cases: compiledCases,
        }),
      });
      const data = await res.json();
      if (!res.ok) return notify(data.error || "Could not save question", true);

      setQTitle("");
      setQStatement("");
      setQSampleIn("");
      setQSampleOut("");
      setQTestCases([{ stdin: "", expected_stdout: "", weight: 2, is_hidden: true }]);
      notify("Question saved to database.");
      await refreshQuestions();
    } catch {
      notify("Network error while saving question.", true);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDeleteQuestion(id: string) {
    const actionKey = `del-q:${id}`;
    if (busyAction === actionKey) return;
    setBusyAction(actionKey);
    const prevQuestions = questions;
    setQuestions((prev) => prev.filter((q) => q.id !== id));
    try {
      const res = await fetch(`/api/admin/questions/${id}`, { method: "DELETE" });
      if (!res.ok) {
        setQuestions(prevQuestions);
        return notify("Could not delete question", true);
      }
      notify("Question deleted.");
      void refreshOverview();
    } catch {
      setQuestions(prevQuestions);
      notify("Network error while deleting question.", true);
    } finally {
      setBusyAction(null);
    }
  }






  async function handleSaveSettings() {
    if (!settings) return;
    if (busyAction === "save-settings") return;
    setBusyAction("save-settings");
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const data = await res.json();
      if (!res.ok) return notify(data.error || "Could not save settings", true);
      if (data.settings) setSettings(data.settings);
      notify("Platform settings saved.");
    } catch {
      notify("Network error while saving settings.", true);
    } finally {
      setBusyAction(null);
    }
  }

  const pendingCandidates = candidates.filter((c) => c.status === "pending");
  const pendingCount =
    candidates.length > 0 ? pendingCandidates.length : (overview?.stats.pendingApprovals ?? 0);
  const approvedCandidates = candidates.filter((c) => c.status === "approved");
  const maxPoints = Math.max(100, ...leaderboard.map((l) => l.points));

  const activeProgram = programs.find((p) => p.id === activeProgramId) ?? null;

  useEffect(() => {
    const tabLabelMap: Partial<Record<AdminTab, string>> = {
      overview: "Overview",
      programs: "Programs",
      candidates: "Candidates",
      questions: "Question Bank",
      submissions: "Submissions",
      leaderboard: "Leaderboard",
      worldview: "Worldview",
      tasks: "Task Manager",
      chat: "Program Chat",
      zip_submissions: "ZIP Submissions",
      live: "Live Room",
      bans: "Bans & Moderation",
      settings: "Settings",
    };
    const fallbackLabel = tab.replace(/_/g, " ").replace(/\w/g, (ch) => ch.toUpperCase());
    const prefix = `${pendingCount > 0 ? `(${pendingCount}) ` : ""}${inLiveCall ? "🔴 " : ""}`;
    document.title = `${prefix}${tabLabelMap[tab] || fallbackLabel} · CodeRank Admin`;
  }, [tab, pendingCount, inLiveCall]);

  const navItems: Array<{ id: AdminTab; label: string; ico: string; badge?: number }> = [
    { id: "overview", label: "Overview", ico: "▦" },
    { id: "programs", label: "Programs", ico: "◈", badge: programs.length },
    { id: "candidates", label: "Candidates", ico: "♙", badge: pendingCount },
    { id: "worldview", label: "Worldview", ico: "🌐" },
    { id: "questions", label: "Question bank", ico: "▤" },
    { id: "submissions", label: "Submissions", ico: "▣" },
    { id: "tasks", label: "Task manager", ico: "📋" },
    { id: "leaderboard", label: "Leaderboard", ico: "♛" },
    { id: "chat", label: "Program chat", ico: "💬" },
    { id: "zip_submissions", label: "Submissions & points", ico: "📦" },
    { id: "live", label: inLiveCall ? "Live room ●" : "Live room", ico: "🎙" },
    { id: "bans", label: "Bans & moderation", ico: "⛔" },
    { id: "settings", label: "Settings", ico: "⚙" },
  ];

  const crumbLabel = navItems.find((n) => n.id === tab)?.label ?? "Overview";

  const handleTabPrefetch = useCallback((tabId: string) => {
    if (tabId === "questions") {
      const qs = activeProgramId ? `?programId=${encodeURIComponent(activeProgramId)}` : "";
      void fetchAndCacheJson(`/api/admin/questions${qs}`, { freshMs: 15_000 }).catch(() => {});
      return;
    }
    if (tabId === "tasks") {
      const qs = activeProgramId ? `?programId=${encodeURIComponent(activeProgramId)}` : "";
      void fetchAndCacheJson(`/api/admin/tasks${qs}`, { freshMs: 12_000 }).catch(() => {});
      return;
    }
    if (tabId === "bans") {
      void fetchAndCacheJson("/api/admin/bans", { freshMs: 15_000 }).catch(() => {});
      return;
    }
    if (tabId === "settings") {
      void fetchAndCacheJson("/api/admin/settings", { freshMs: 60_000 }).catch(() => {});
      return;
    }
    if (tabId === "live") {
      prefetchLiveRoom();
      return;
    }
    if (tabId === "submissions") {
      const pid = activeProgramId;
      const url = pid
        ? `/api/admin/code-submissions?programId=${encodeURIComponent(pid)}`
        : "/api/admin/code-submissions";
      void fetchAndCacheJson(url, { freshMs: 12_000 }).catch(() => {});
      return;
    }
    if (tabId === "leaderboard") {
      const pid = "";
      const url = pid
        ? `/api/leaderboard/points?programId=${encodeURIComponent(pid)}`
        : "/api/leaderboard/points";
      void fetchAndCacheJson(url, { freshMs: 15_000 }).catch(() => {});
      return;
    }
    if (tabId === "worldview") {
      void fetchAndCacheJson("/api/worldview", { freshMs: 20_000 }).catch(() => {});
      return;
    }
    if (tabId === "zip_submissions") {
      const pid = activeProgramId;
      const url = pid
        ? `/api/admin/submissions-overview?programId=${encodeURIComponent(pid)}`
        : "/api/admin/submissions-overview";
      void fetchAndCacheJson(url, { freshMs: 12_000 }).catch(() => {});
      return;
    }
    if (tabId === "chat") {
      const pid = (activeProgramId) || programs[0]?.id || "";
      const url = pid ? `/api/chat?programId=${encodeURIComponent(pid)}` : "/api/chat";
      void fetchAndCacheJson(url, { freshMs: 8_000 }).catch(() => {});
    }
  }, [activeProgramId]);

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="logo">C</div> CodeRank
        </div>

        <div className="nav">
          <div className="nav-label">Workspace</div>
          {navItems.slice(0, 11).map((item) => (
            <button
              key={item.id}
              className={tab === item.id ? "active" : ""}
              onClick={() => setTab(item.id)}
             onMouseEnter={() => handleTabPrefetch(item.id)} onFocus={() => handleTabPrefetch(item.id)}>
              <span className="ico">{item.ico}</span> {item.label}
              {item.badge ? (
                <span style={{ marginLeft: "auto", color: "var(--amber)", fontWeight: 700 }}>
                  {item.badge}
                </span>
              ) : null}
            </button>
          ))}
        </div>

        <div className="nav">
          <div className="nav-label">System</div>
          <button
            className={tab === "settings" ? "active" : ""}
            onClick={() => setTab("settings")}
          >
            <span className="ico">⚙</span> Settings
          </button>
          <Link
            href="/portal"
            style={{
              display: "flex",
              gap: 12,
              alignItems: "center",
              color: "var(--muted)",
              padding: "11px 12px",
              borderRadius: 10,
              fontSize: 13,
            }}
          >
            <span className="ico">↗</span> Candidate view
          </Link>
        </div>

        <div className="admin-chip">
          <div className="avatar">{initials(adminProfile.full_name)}</div>
          <div style={{ minWidth: 0 }}>
            <strong style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis" }}>
              {adminProfile.full_name}
            </strong>
            <small>{isSuperAdmin ? "Superadmin" : "Administrator"}</small>
          </div>
        </div>
      </aside>

      <main>
        <header className="topbar">
          <div className="crumb">
            CodeRank <span style={{ color: "#53627d" }}>/</span> <strong>{crumbLabel}</strong>
          </div>
          <div className="top-actions">
            <select
              aria-label="Active Program"
              value={activeProgramId}
              onChange={(e) => {
                setActiveProgramId(e.target.value);
              }}
              style={{
                background: "#0d1511",
                color: "var(--text)",
                border: "1px solid var(--line)",
                borderRadius: 8,
                padding: "6px 10px",
                fontSize: 12,
              }}
            >
              <option value="">All programs ({programs.length})</option>
              {programs.map((p) => (
                <option key={p.id} value={p.id}>
                  Program: {p.name}
                </option>
              ))}
            </select>
            <span className="pill">{isSuperAdmin ? "★ Superadmin" : "● Admin (All Programs)"}</span>
            <SignOutButton />
          </div>
        </header>

        <div className="mobile-nav">
          {navItems.map((item) => (
            <button
              key={item.id}
              className={tab === item.id ? "active" : ""}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="content">
          {/* OVERVIEW */}
          {(visitedTabs.overview || tab === "overview") && (
            <section style={{ display: tab === "overview" ? "block" : "none" }}>
              <AdminOverviewTab
                adminProfile={adminProfile}
                overview={overview}
                maxPoints={maxPoints}
                busyAction={busyAction}
                onSetTab={setTab}
                onUpdateCandidate={updateCandidate}
              />
            </section>
          )}

          {/* CANDIDATES */}
          {(visitedTabs.candidates || tab === "candidates") && (
            <section style={{ display: tab === "candidates" ? "block" : "none" }}>
              <AdminCandidatesTab
                adminProfile={adminProfile}
                isSuperAdmin={isSuperAdmin}
                programs={programs}
                pendingCandidates={pendingCandidates}
                approvedCandidates={approvedCandidates}
                busyAction={busyAction}
                onUpdateCandidate={updateCandidate}
                onOpenConfirmAction={setConfirmActionModal}
                notify={notify}
              />
            </section>
          )}

          {/* QUESTIONS */}
          {(visitedTabs.questions || tab === "questions") && (
            <section style={{ display: tab === "questions" ? "block" : "none" }}>
              <AdminQuestionsTab
                programs={programs}
                activeProgramId={activeProgramId}
                questions={questions}
                busyAction={busyAction}
                qTitle={qTitle}
                setQTitle={setQTitle}
                qDifficulty={qDifficulty}
                setQDifficulty={setQDifficulty}
                qStatement={qStatement}
                setQStatement={setQStatement}
                qLanguages={qLanguages}
                setQLanguages={setQLanguages}
                qPoints={qPoints}
                setQPoints={setQPoints}
                qSampleIn={qSampleIn}
                setQSampleIn={setQSampleIn}
                qSampleOut={qSampleOut}
                setQSampleOut={setQSampleOut}
                qTestCases={qTestCases}
                setQTestCases={setQTestCases}
                onRefreshQuestions={refreshQuestions}
                onCreateQuestion={handleCreateQuestion}
                onEditQuestion={setEditingQuestion}
                onDeleteQuestion={handleDeleteQuestion}
              />
            </section>
          )}

          {/* SUBMISSIONS */}
          {(visitedTabs.submissions || tab === "submissions") && (
            <section style={{ display: tab === "submissions" ? "block" : "none" }}>
              <div className="page-head">
                <div>
                  <div className="eyebrow">EVALUATION LOG</div>
                  <h1>Submissions</h1>
                  <p className="sub">Inspect candidate question bank submissions, test verdicts, and source code.</p>
                </div>
              </div>
              <AdminCodeSubmissionsPanel defaultProgramId={activeProgramId} />
            </section>
          )}

          {/* LEADERBOARD */}
          {(visitedTabs.leaderboard || tab === "leaderboard") && (
            <section style={{ display: tab === "leaderboard" ? "block" : "none" }}>
              <div className="page-head">
                <div>
                  <div className="eyebrow">PERFORMANCE</div>
                  <h1>Leaderboard</h1>
                  <p className="sub">Live standings combining Task points and Question Bank points.</p>
                </div>
                <span className="pill">↻ Live Postgres ranking</span>
              </div>
              <PointsLeaderboardPanel isAdmin={true} programId={activeProgramId} />
            </section>
          )}

          {/* PROGRAMS (MULTI-PROGRAM MANAGEMENT) */}
          {(visitedTabs.programs || tab === "programs") && (
            <section style={{ display: tab === "programs" ? "block" : "none" }}>
              <AdminProgramsTab
                programs={programs}
                activeProgram={activeProgram}
                activeProgramId={activeProgramId}
                isSuperAdmin={isSuperAdmin}
                newProgName={newProgName}
                setNewProgName={setNewProgName}
                newProgDesc={newProgDesc}
                setNewProgDesc={setNewProgDesc}
                busyAction={busyAction}
                onSetActiveProgramId={setActiveProgramId}
                onSetTab={setTab}
                onCreateProgram={handleCreateProgram}
                onDeleteProgram={handleDeleteProgram}
                notify={notify}
              />
            </section>
          )}

          {/* PROGRAM LIVE CHAT ROOM */}
          {(visitedTabs.chat || tab === "chat") && (
            <section style={{ display: tab === "chat" ? "block" : "none" }}>
              <div className="page-head">
                <div>
                  <div className="eyebrow">PROGRAM DISCUSSION</div>
                  <h1>Program Chat</h1>
                  <p className="sub">
                    Real-time discussion room isolated per program. Switch programs anytime to chat or moderate.
                  </p>
                </div>
                <span className="pill">● Live Chat</span>
              </div>
              <ProgramChatPanel
                isAdmin={true}
                programs={programs}
                defaultProgramId={activeProgramId}
                defaultProgramName={activeProgram?.name ?? ""}
              />
            </section>
          )}
          {/* CANDIDATE .ZIP SUBMISSIONS & POINTS OVERVIEW */}
          {(visitedTabs.zip_submissions || tab === "zip_submissions") && (
            <section style={{ display: tab === "zip_submissions" ? "block" : "none" }}>
              <div className="page-head">
                <div>
                  <div className="eyebrow">SUBMISSIONS &amp; SCORING</div>
                  <h1>Submissions &amp; Points</h1>
                  <p className="sub">
                    Review every candidate&apos;s uploaded .zip task submissions and total points across programs.
                  </p>
                </div>
                <span className="pill">● Admin &amp; Superadmin</span>
              </div>
              <AdminSubmissionsPointsPanel defaultProgramId={activeProgramId} />
            </section>
          )}
          {/* LIVE ROOM (MODULE 2: LIVEKIT VOICE, HD VIDEO & 1080P SCREEN SHARE) */}
          {(visitedTabs.worldview || tab === "worldview") && (
            <section style={{ display: tab === "worldview" ? "block" : "none" }}>
              <div className="page-head">
                <div>
                  <div className="eyebrow">GLOBAL DIRECTORY</div>
                  <h1>Worldview</h1>
                  <p className="sub">
                    Every approved member across all programs — candidates, admins, and superadmins.
                  </p>
                </div>
                <span className="pill">🌐 All Programs</span>
              </div>
              <WorldviewPanel />
            </section>
          )}

          {(tab === "live" || inLiveCall) && (
            <>
              {tab === "live" && (
                <section>
                  <div className="page-head">
                    <div>
                      <div className="eyebrow">REALTIME COLLABORATION</div>
                      <h1>Live Room</h1>
                      <p className="sub">
                        Join your active program&apos;s voice/video/screen-share room or open a 1-on-1 code review room.
                      </p>
                    </div>
                    <span className="pill">● LiveKit Cloud</span>
                  </div>
                </section>
              )}
              <LiveRoomPanel
                key="admin-live-room-panel"
                isAdmin={true}
                programs={programs}
                defaultProgramId={activeProgramId}
                defaultProgramName={activeProgram?.name ?? "All programs"}
                isDocked={tab !== "live" && inLiveCall}
                onCallStateChange={setInLiveCall}
                onReturnToRoom={() => setTab("live")}
              />
            </>
          )}

          {/* TASK MANAGER (MODULE 6: PROGRAM TASK ALLOCATION & LATE PENALTY) */}
          {(visitedTabs.tasks || tab === "tasks") && (
            <section style={{ display: tab === "tasks" ? "block" : "none" }}>
              <div className="page-head">
                <div>
                  <div className="eyebrow">TASK ALLOCATION &amp; TIME SLOTS</div>
                  <h1>Task Manager</h1>
                  <p className="sub">
                    Allocate tasks with descriptions, time slots, and points to all or selected candidates in a program.
                  </p>
                </div>
                <span className="pill">● Module 6</span>
              </div>
              <AdminTaskManagerPanel defaultProgramId={activeProgramId} />
            </section>
          )}
          {/* USER BAN MANAGEMENT (MODULE 4: BAN, UNBAN, REMOVE & AUDIT LOG) */}
          {(visitedTabs.bans || tab === "bans") && (
            <section style={{ display: tab === "bans" ? "block" : "none" }}>
              <div className="page-head">
                <div>
                  <div className="eyebrow">ACCESS &amp; MODERATION</div>
                  <h1>Bans &amp; User Moderation</h1>
                  <p className="sub">
                    Issue temporary or permanent bans, lift restrictions, permanently remove users, and review the ban audit log.
                  </p>
                </div>
                <span className="pill">● Module 4</span>
              </div>
              <BanManagementPanel />
            </section>
          )}
          

          {/* SETTINGS */}
          {(visitedTabs.settings || tab === "settings") && settings && (
            <section style={{ display: tab === "settings" ? "block" : "none" }}>
              <AdminSettingsTab
                settings={settings}
                onChangeSettings={setSettings}
                busyAction={busyAction}
                onSaveSettings={handleSaveSettings}
              />
            </section>
          )}
        </div>
      </main>

      {/* MANDATORY PROGRAM ASSIGNMENT MODAL (APPROVE / DEMOTE) */}
      {programActionModal && (
        <div className="modal-back" onClick={() => setProgramActionModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3 style={{ margin: 0 }}>
                {programActionModal.mode === "approve"
                  ? "Approve candidate & assign program"
                  : "Demote admin to candidate"}
              </h3>
              <button className="close" onClick={() => setProgramActionModal(null)}>×</button>
            </div>
            <p className="hint" style={{ marginTop: 4 }}>
              {programActionModal.mode === "approve"
                ? `Assign ${programActionModal.candidate.full_name} (${programActionModal.candidate.email}) to a specific program before granting access.`
                : `Select which isolated program ${programActionModal.candidate.full_name} will belong to as a candidate.`}
            </p>
            <div className="form-grid" style={{ marginTop: 12 }}>
              <div className="field full">
                <label>Assigned program (required)</label>
                <select
                  value={modalProgramId}
                  onChange={(e) => setModalProgramId(e.target.value)}
                >
                  <option value="">Choose a program...</option>
                  {programs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="actions" style={{ marginTop: 18 }}>
              <button className="btn success" onClick={handleConfirmProgramAction} type="button" disabled={busyAction === "modal-program"}>{busyAction === "modal-program" ? "Saving..." : (programActionModal.mode === "approve" ? "Approve & assign" : "Confirm demotion")}</button>
              <button className="btn secondary" onClick={() => setProgramActionModal(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmActionModal && (() => {
        const isSaving = busyAction === `cand:${confirmActionModal.candidateId}`;
        const isPromote = confirmActionModal.action === "make_admin";
        return (
          <div
            className="modal-back"
            onClick={() => {
              if (!isSaving) setConfirmActionModal(null);
            }}
          >
            <div className="modal" onClick={(e) => e.stopPropagation()}>
              <div className="modal-head">
                <h3 style={{ margin: 0 }}>
                  {isPromote ? "Promote member to admin?" : "Revoke member access?"}
                </h3>
                <button
                  type="button"
                  className="close"
                  disabled={isSaving}
                  onClick={() => setConfirmActionModal(null)}
                >
                  ×
                </button>
              </div>
              <p className="hint" style={{ marginTop: 6 }}>
                {isPromote ? (
                  <>
                    Grant <strong>{confirmActionModal.name}</strong>
                    {confirmActionModal.email && confirmActionModal.email !== confirmActionModal.name
                      ? ` (${confirmActionModal.email})`
                      : ""}{" "}
                    admin access across <strong>all programs</strong>? They will be able to
                    approve or revoke candidates, manage questions and tasks, and moderate chats.
                  </>
                ) : (
                  <>
                    Revoke access for <strong>{confirmActionModal.name}</strong>
                    {confirmActionModal.email && confirmActionModal.email !== confirmActionModal.name
                      ? ` (${confirmActionModal.email})`
                      : ""}?
                    {confirmActionModal.role === "admin"
                      ? " They will lose admin access across all programs and be blocked from the portal until re-approved."
                      : " They will lose access to the candidate portal until re-approved."}
                  </>
                )}
              </p>
              <div className="actions" style={{ marginTop: 18 }}>
                <button
                  type="button"
                  className={isPromote ? "btn success" : "btn danger"}
                  disabled={isSaving}
                  onClick={() => { void handleConfirmMemberAction(); }}
                >
                  {isSaving
                    ? "Saving..."
                    : isPromote
                      ? "Confirm promotion"
                      : "Confirm revoke"}
                </button>
                <button
                  type="button"
                  className="btn secondary"
                  disabled={isSaving}
                  onClick={() => setConfirmActionModal(null)}
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        );
      })()}





      {toastMsg && (
        <div className={`toast ${toastMsg.isError ? "error" : ""}`}>{toastMsg.text}</div>
      )}
      {editingQuestion && (
        <EditQuestionModal
          question={editingQuestion}
          onClose={() => setEditingQuestion(null)}
          onSaved={refreshQuestions}
          notify={notify}
        />
      )}

      <ConfirmModal
        open={Boolean(deleteProgramTarget)}
        title="Delete program?"
        message={
          deleteProgramTarget ? (
            <>
              Delete program <strong>{deleteProgramTarget.name}</strong>? All tasks, questions, and
              submissions inside this program will be permanently deleted.
            </>
          ) : null
        }
        confirmLabel="Delete Program"
        danger
        busy={Boolean(deleteProgramTarget && busyAction === `del-prog:${deleteProgramTarget.id}`)}
        onCancel={() => setDeleteProgramTarget(null)}
        onConfirm={() => {
          if (deleteProgramTarget) {
            void confirmDeleteProgram(deleteProgramTarget.id, deleteProgramTarget.name);
          }
        }}
      />
    </div>
  );
}
