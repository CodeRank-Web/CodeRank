"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import SignOutButton from "@/components/SignOutButton";
import LiveRoomPanel from "@/components/LiveRoomPanel";
import AdminCodeSubmissionsPanel from "@/components/AdminCodeSubmissionsPanel";
import AdminSubmissionsPointsPanel from "@/components/AdminSubmissionsPointsPanel";
import BanManagementPanel from "@/components/BanManagementPanel";
import AdminTaskManagerPanel from "@/components/AdminTaskManagerPanel";
import PointsLeaderboardPanel from "@/components/PointsLeaderboardPanel";
import ProgramChatPanel from "@/components/ProgramChatPanel";
import type {
  Program,
  Profile,
  Question,
  Assessment,
  CandidateWindow,
  Submission,
  PlatformSettings,
  FileSecurityScan,
} from "@/lib/types";

type AdminTab =
  | "overview"
  | "programs"
  | "candidates"
  | "questions"
  | "assessments"
  | "submissions"
  | "leaderboard"
  | "tasks"
  | "chat"
  | "zip_submissions"
  | "live"
  | "bans"
  | "security"
  | "settings";

interface OverviewData {
  stats: {
    totalCandidates: number;
    pendingApprovals: number;
    activeAssessments: number;
    totalSubmissions: number;
  };
  recentCandidates: Profile[];
  assessments: Assessment[];
  topLeaders: Profile[];
}

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .map((x) => x[0]?.toUpperCase())
    .slice(0, 2)
    .join("") || "CR";
}

function fmtDate(iso: string) {
  if (!iso) return "Not set";
  return new Date(iso).toLocaleString();
}

function toDatetimeLocal(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function AdminConsole({ adminProfile }: { adminProfile: Profile }) {
  const [tab, setTab] = useState<AdminTab>("overview");
  const [toastMsg, setToastMsg] = useState<{ text: string; isError?: boolean } | null>(null);

  const isSuperAdmin = adminProfile.role === "superadmin";

  const [programs, setPrograms] = useState<Program[]>([]);
  const [activeProgramId, setActiveProgramId] = useState<string>("");
  const [newProgName, setNewProgName] = useState("");
  const [newProgDesc, setNewProgDesc] = useState("");

  // Mandatory program selection modal when approving a candidate or demoting an admin
  const [programActionModal, setProgramActionModal] = useState<{
    candidate: Profile;
    mode: "approve" | "demote";
  } | null>(null);
  const [modalProgramId, setModalProgramId] = useState("");

  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [candidates, setCandidates] = useState<Profile[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [windows, setWindows] = useState<CandidateWindow[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [leaderboard, setLeaderboard] = useState<Profile[]>([]);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [securityScans, setSecurityScans] = useState<FileSecurityScan[]>([]);
  const [vtConfigured, setVtConfigured] = useState(false);
  const [standaloneScanStatus, setStandaloneScanStatus] = useState("Select any file to run a VirusTotal + McAfee malware check");

  // Manual Question Form state
  const [qTitle, setQTitle] = useState("");
  const [qDifficulty, setQDifficulty] = useState<"Easy" | "Medium" | "Hard">("Medium");
  const [qStatement, setQStatement] = useState("");
  const [qLanguages, setQLanguages] = useState<string[]>(["C", "C++", "Python", "Java"]);
  const [qPoints, setQPoints] = useState(10);
  const [qSampleIn, setQSampleIn] = useState("");
  const [qSampleOut, setQSampleOut] = useState("");
  const [qTestCases, setQTestCases] = useState<
    Array<{ stdin: string; expected_stdout: string; weight: number; is_hidden: boolean }>
  >([{ stdin: "", expected_stdout: "", weight: 2, is_hidden: true }]);
  const [uploadStatus, setUploadStatus] = useState("No file selected");

  // Assessment modal state
  const [showAssessmentModal, setShowAssessmentModal] = useState(false);
  const [aName, setAName] = useState("");
  const [aDesc, setADesc] = useState("");
  const [aDuration, setADuration] = useState(60);
  const [aStatus, setAStatus] = useState<"Draft" | "Upcoming" | "Live">("Live");
  const [aSelectedQuestions, setASelectedQuestions] = useState<string[]>([]);
  const [aAssignMode, setAAssignMode] = useState<"none" | "all_approved" | "single">("all_approved");
  const [aCandidateId, setACandidateId] = useState("");
  const [aStart, setAStart] = useState("");
  const [aEnd, setAEnd] = useState("");

  // Edit Window modal state
  const [editingWindow, setEditingWindow] = useState<CandidateWindow | null>(null);
  const [editStart, setEditStart] = useState("");
  const [editEnd, setEditEnd] = useState("");

  // Assign Window modal state
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [assignUserId, setAssignUserId] = useState("");
  const [assignAssessmentId, setAssignAssessmentId] = useState("");
  const [assignStart, setAssignStart] = useState("");
  const [assignEnd, setAssignEnd] = useState("");

  // Inspect submission modal
  const [inspectSub, setInspectSub] = useState<Submission | null>(null);

  const notify = useCallback((text: string, isError = false) => {
    setToastMsg({ text, isError });
    setTimeout(() => setToastMsg(null), 3200);
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const qs = activeProgramId ? `?programId=${encodeURIComponent(activeProgramId)}` : "";
      const [progR, ovR, candR, qR, aR, wR, subR, lbR, setR, secR] = await Promise.all([
        fetch("/api/admin/programs"),
        fetch(`/api/admin/overview${qs}`),
        fetch(`/api/admin/candidates${qs}`),
        fetch(`/api/admin/questions${qs}`),
        fetch(`/api/admin/assessments${qs}`),
        fetch(`/api/admin/windows${qs}`),
        fetch(`/api/admin/submissions${qs}`),
        fetch(`/api/leaderboard${qs}`),
        fetch("/api/admin/settings"),
        fetch("/api/admin/security/scans"),
      ]);
      if (progR.ok) {
        const progList: Program[] = (await progR.json()).programs ?? [];
        setPrograms(progList);
      }
      if (ovR.ok) setOverview(await ovR.json());
      if (candR.ok) setCandidates((await candR.json()).candidates ?? []);
      if (qR.ok) setQuestions((await qR.json()).questions ?? []);
      if (aR.ok) setAssessments((await aR.json()).assessments ?? []);
      if (wR.ok) setWindows((await wR.json()).windows ?? []);
      if (subR.ok) setSubmissions((await subR.json()).submissions ?? []);
      if (lbR.ok) setLeaderboard((await lbR.json()).leaderboard ?? []);
      if (setR.ok) setSettings((await setR.json()).settings ?? null);
      if (secR.ok) {
        const secData = await secR.json();
        setSecurityScans(secData.scans ?? []);
        setVtConfigured(Boolean(secData.vtConfigured));
      }
    } catch {
      notify("Failed to load workspace data.", true);
    }
  }, [activeProgramId, notify]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  async function updateCandidate(
    id: string,
    patch: { status?: string; role?: string; program_id?: string | null }
  ) {
    // Intercept approval or admin->candidate demotion if no program was selected yet
    const target = candidates.find((c) => c.id === id) ?? overview?.recentCandidates.find((c) => c.id === id);
    if (patch.status === "approved" && !patch.program_id && target && target.role === "candidate") {
      if (!isSuperAdmin) {
        return notify("Only superadmin can approve candidates and assign a program.", true);
      }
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

    const res = await fetch(`/api/admin/candidates/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "Update failed", true);
    notify("Member updated.");
    refreshAll();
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
    const res = await fetch(`/api/admin/candidates/${candidate.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "Update failed", true);
    setProgramActionModal(null);
    notify(
      mode === "approve"
        ? `${candidate.full_name} approved and assigned to program.`
        : `${candidate.full_name} set to candidate and assigned to program.`
    );
    refreshAll();
  }

  async function handleCreateProgram() {
    if (!newProgName.trim()) return notify("Enter a program name.", true);
    const res = await fetch("/api/admin/programs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newProgName, description: newProgDesc }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "Could not create program", true);
    setNewProgName("");
    setNewProgDesc("");
    notify(`Program "${data.program.name}" created.`);
    refreshAll();
  }

  async function handleDeleteProgram(id: string, name: string) {
    if (
      !window.confirm(
        `Delete program "${name}"? All questions, assessments, windows, and submissions inside this program will be permanently deleted.`
      )
    ) {
      return;
    }
    const res = await fetch(`/api/admin/programs/${id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return notify(data.error || "Could not delete program", true);
    if (activeProgramId === id) setActiveProgramId("");
    notify(`Program "${name}" deleted.`);
    refreshAll();
  }

  async function parseResponseSafely(res: Response) {
    const raw = await res.text();
    try {
      return JSON.parse(raw);
    } catch {
      if (res.status === 413) {
        return { error: "File exceeds Vercel's 4.5 MB direct upload limit." };
      }
      if (res.status === 504) {
        return { error: "Server timed out while scanning. Click Re-check in the log below." };
      }
      return { error: raw.slice(0, 180) || `Request failed (HTTP ${res.status})` };
    }
  }

  async function computeClientHashAndHeader(file: File) {
    const buf = await file.arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", buf);
    const sha256 = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    const headerBytes = new Uint8Array(buf.slice(0, 64));
    const headerHex = Array.from(headerBytes)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    return { sha256, headerHex };
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      if (file.size > 4 * 1024 * 1024) {
        const msg = `File is ${(file.size / (1024 * 1024)).toFixed(1)} MB. Direct uploads on Vercel Hobby are limited to 4 MB.`;
        setUploadStatus(`Error: ${msg}`);
        return notify(msg, true);
      }
      setUploadStatus(`Scanning ${file.name} (magic bytes + VirusTotal/McAfee)...`);
      const targetProgramId = activeProgramId || programs[0]?.id || "";
      const fd = new FormData();
      fd.append("file", file);
      if (targetProgramId) fd.append("program_id", targetProgramId);
      const res = await fetch("/api/admin/questions/upload", { method: "POST", body: fd });
      const data = await parseResponseSafely(res);
      if (!res.ok) {
        setUploadStatus(`Blocked: ${data.error || "Upload blocked"}`);
        refreshAll();
        return notify(data.error || "Upload blocked", true);
      }
      const sec = data.security;
      const secLabel = sec
        ? ` · Security: ${String(sec.verdict).toUpperCase()}${
            sec.totalEngines ? ` (${sec.maliciousCount}/${sec.totalEngines} engines)` : ""
          }${sec.cached ? " [cached]" : ""}${sec.mcafeeResult ? ` · ${sec.mcafeeResult}` : ""}`
        : "";
      const extra = data.importedCount > 0 ? ` · Imported ${data.importedCount} CSV questions` : "";
      setUploadStatus(`Stored: ${data.storagePath}${extra}${secLabel}`);
      notify(`Verified & uploaded ${file.name}${extra}`);
      refreshAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Upload failed";
      setUploadStatus(`Error: ${msg}`);
      notify(msg, true);
    } finally {
      e.target.value = "";
    }
  }

  async function handleStandaloneScan(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      let res: Response;
      if (file.size > 4 * 1024 * 1024) {
        const mb = (file.size / (1024 * 1024)).toFixed(1);
        setStandaloneScanStatus(
          `Hashing ${file.name} (${mb} MB) locally & checking VirusTotal/McAfee...`
        );
        const { sha256, headerHex } = await computeClientHashAndHeader(file);
        res = await fetch("/api/admin/security/scans", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "hash",
            sha256,
            headerHex,
            fileName: file.name,
            fileSize: file.size,
            mimeType: file.type || "application/octet-stream",
          }),
        });
      } else {
        setStandaloneScanStatus(`Scanning ${file.name} via VirusTotal (70+ engines incl. McAfee)...`);
        const fd = new FormData();
        fd.append("file", file);
        res = await fetch("/api/admin/security/scans", { method: "POST", body: fd });
      }

      const data = await parseResponseSafely(res);
      if (!res.ok) {
        const msg = data.blockedReason || data.error || "Threat detected";
        setStandaloneScanStatus(`BLOCKED: ${msg}`);
        notify(msg, true);
        refreshAll();
        return;
      }
      const s = data.scan as FileSecurityScan | undefined;
      const summary = s
        ? `${s.file_name}: ${s.verdict.toUpperCase()}${
            s.total_engines > 0 ? ` (${s.malicious_count}/${s.total_engines} engines)` : ""
          }${s.mcafee_result ? ` · ${s.mcafee_result}` : ""}${
            data.cached ? " · SHA-256 cache hit" : ""
          }${data.note ? ` · ${data.note}` : ""}`
        : "Scan completed.";
      setStandaloneScanStatus(summary);
      notify(summary);
      refreshAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Scan request failed";
      setStandaloneScanStatus(`Error: ${msg}`);
      notify(msg, true);
    } finally {
      e.target.value = "";
    }
  }

  async function handleRefreshScan(scanId: string) {
    const res = await fetch("/api/admin/security/scans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scanId }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "Refresh failed", true);
    notify(`Scan status: ${data.scan?.verdict ?? "updated"}`);
    refreshAll();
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
    refreshAll();
  }

  async function handleDeleteQuestion(id: string) {
    const res = await fetch(`/api/admin/questions/${id}`, { method: "DELETE" });
    if (!res.ok) return notify("Could not delete question", true);
    notify("Question deleted.");
    refreshAll();
  }

  async function handleCreateAssessment() {
    if (!aName.trim()) return notify("Enter an assessment name.", true);
    const targetProgramId = activeProgramId || programs[0]?.id;
    if (!targetProgramId) return notify("Create a program first.", true);
    const res = await fetch("/api/admin/assessments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        program_id: targetProgramId,
        name: aName,
        description: aDesc,
        duration_minutes: aDuration,
        status: aStatus,
        question_ids: aSelectedQuestions,
        assign_mode: aAssignMode,
        candidate_id: aCandidateId || undefined,
        starts_at: aStart ? new Date(aStart).toISOString() : undefined,
        ends_at: aEnd ? new Date(aEnd).toISOString() : undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "Failed to create assessment", true);
    setShowAssessmentModal(false);
    setAName("");
    setADesc("");
    setASelectedQuestions([]);
    notify("Assessment created.");
    refreshAll();
  }

  async function handleAssessmentStatus(id: string, status: string) {
    const res = await fetch(`/api/admin/assessments/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) return notify("Status update failed", true);
    notify(`Assessment set to ${status}.`);
    refreshAll();
  }

  async function handleDeleteAssessment(id: string, name: string) {
    if (
      !window.confirm(
        `Delete "${name}"? This will also remove all assigned candidate windows and submissions for this assessment.`
      )
    ) {
      return;
    }
    const res = await fetch(`/api/admin/assessments/${id}`, {
      method: "DELETE",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return notify(data.error || "Failed to delete assessment", true);
    notify("Assessment deleted.");
    refreshAll();
  }

  async function handleSaveWindow() {
    if (!editingWindow) return;
    const res = await fetch(`/api/admin/windows/${editingWindow.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        starts_at: new Date(editStart).toISOString(),
        ends_at: new Date(editEnd).toISOString(),
      }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "Update failed", true);
    setEditingWindow(null);
    notify("Candidate window updated.");
    refreshAll();
  }

  async function handleAssignWindow() {
    if (!assignUserId || !assignAssessmentId || !assignStart || !assignEnd) {
      return notify("Fill in candidate, assessment, start, and end times.", true);
    }
    const res = await fetch("/api/admin/windows", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user_id: assignUserId,
        assessment_id: assignAssessmentId,
        starts_at: new Date(assignStart).toISOString(),
        ends_at: new Date(assignEnd).toISOString(),
      }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "Could not assign window", true);
    setShowAssignModal(false);
    notify("Time window assigned.");
    refreshAll();
  }

  async function handleSaveSettings() {
    if (!settings) return;
    const res = await fetch("/api/admin/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "Could not save settings", true);
    notify("Platform settings saved.");
    refreshAll();
  }

  const pendingCandidates = candidates.filter((c) => c.status === "pending");
  const approvedCandidates = candidates.filter((c) => c.status === "approved");
  const maxPoints = Math.max(100, ...leaderboard.map((l) => l.points));

  const activeProgram = programs.find((p) => p.id === activeProgramId) ?? null;

  const navItems: Array<{ id: AdminTab; label: string; ico: string; badge?: number }> = [
    { id: "overview", label: "Overview", ico: "▦" },
    { id: "programs", label: "Programs", ico: "◈", badge: programs.length },
    { id: "candidates", label: "Candidates", ico: "♙", badge: pendingCandidates.length },
    { id: "questions", label: "Question bank", ico: "▤" },
    { id: "submissions", label: "Submissions", ico: "▣" },
    { id: "tasks", label: "Task manager", ico: "📋" },
    { id: "leaderboard", label: "Leaderboard", ico: "♛" },
    { id: "chat", label: "Program chat", ico: "💬" },
    { id: "zip_submissions", label: "Submissions & points", ico: "📦" },
    { id: "live", label: "Live room", ico: "🎙" },
    { id: "bans", label: "Bans & moderation", ico: "⛔" },
    { id: "security", label: "File security", ico: "🛡" },
    { id: "settings", label: "Settings", ico: "⚙" },
  ];

  const crumbLabel = navItems.find((n) => n.id === tab)?.label ?? "Overview";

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
            >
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
            className={tab === "security" ? "active" : ""}
            onClick={() => setTab("security")}
          >
            <span className="ico">🛡</span> File security
            {securityScans.filter((s) => s.verdict === "malicious" || s.verdict === "suspicious").length > 0 ? (
              <span style={{ marginLeft: "auto", color: "var(--rose)", fontWeight: 700 }}>
                {securityScans.filter((s) => s.verdict === "malicious" || s.verdict === "suspicious").length}
              </span>
            ) : null}
          </button>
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
                setASelectedQuestions([]);
              }}
              style={{
                background: "#0c1425",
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
          {tab === "overview" && (
            <section>
              <div className="page-head">
                <div>
                  <div className="eyebrow">ADMIN CONSOLE</div>
                  <h1>Welcome, {adminProfile.full_name.split(" ")[0]}</h1>
                  <p className="sub">Live overview across your community coding assessments.</p>
                </div>
                <button
                  className="btn"
                  onClick={() => {
                    setTab("assessments");
                    setShowAssessmentModal(true);
                  }}
                >
                  ＋ Create assessment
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
                  <div className="stat-top">Active assessments <span>⌁</span></div>
                  <div className="stat-num">{overview?.stats.activeAssessments ?? 0}</div>
                  <div className="muted" style={{ fontSize: 11 }}>Live &amp; upcoming</div>
                </div>
                <div className="card">
                  <div className="stat-top">Total submissions <span>▣</span></div>
                  <div className="stat-num">{overview?.stats.totalSubmissions ?? 0}</div>
                  <div className="muted" style={{ fontSize: 11 }}>Auto-graded runs</div>
                </div>
              </div>

              <div className="grid2">
                <div className="card">
                  <h3>Recent sign-ups</h3>
                  <p className="hint">Approve verified Gmail accounts before they access tests.</p>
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
                                  onClick={() => updateCandidate(c.id, { status: "approved" })}
                                >
                                  Approve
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
                    <button className="btn secondary small" onClick={() => setTab("candidates")}>
                      View all candidates →
                    </button>
                  </div>
                </div>

                <div className="card">
                  <h3>Assessment activity</h3>
                  <p className="hint">Current and upcoming assessment sets.</p>
                  <div className="list">
                    {(overview?.assessments ?? []).map((a) => (
                      <div className="list-item" key={a.id}>
                        <div>
                          <strong>{a.name}</strong>
                          <small>{a.assigned_count ?? 0} assigned · {a.duration_minutes} min</small>
                        </div>
                        <span className={`status ${a.status === "Live" ? "approved" : "pending"}`}>
                          {a.status}
                        </span>
                      </div>
                    ))}
                    {!overview?.assessments.length && (
                      <div className="empty">No assessments created yet.</div>
                    )}
                  </div>
                </div>
              </div>

              <div className="card" style={{ marginTop: 16 }}>
                <h3>Leaderboard snapshot</h3>
                <p className="hint">Top performers across graded assessments.</p>
                {leaderboard.slice(0, 5).map((c, i) => (
                  <div className="leader" key={c.id}>
                    <div className="medal">{i === 0 ? "♛" : i + 1}</div>
                    <div className="person">
                      <div className="mini">{initials(c.full_name)}</div>
                      <div>
                        <strong>{c.full_name}</strong>
                        <small className="muted" style={{ display: "block" }}>{c.rank_title}</small>
                      </div>
                    </div>
                    <div className="progress">
                      <span style={{ width: `${Math.min(100, Math.round((c.points / maxPoints) * 100))}%` }} />
                    </div>
                    <div className="rank">{c.points} pts</div>
                  </div>
                ))}
                {leaderboard.length === 0 && <div className="empty">No approved candidates yet.</div>}
                <div style={{ marginTop: 12 }}>
                  <button className="btn secondary small" onClick={() => setTab("leaderboard")}>
                    Open leaderboard →
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* CANDIDATES */}
          {tab === "candidates" && (
            <section>
              <div className="page-head">
                <div>
                  <div className="eyebrow">ACCESS CONTROL</div>
                  <h1>Candidates</h1>
                  <p className="sub">Approve verified Gmail accounts before they can enter assessments.</p>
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
                              <button className="btn success small" onClick={() => updateCandidate(c.id, { status: "approved" })}>
                                Approve
                              </button>
                              <button className="btn danger small" onClick={() => updateCandidate(c.id, { status: "rejected" })}>
                                Reject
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
                            ) : isSuperAdmin ? (
                              <select
                                value={c.program_id ?? ""}
                                onChange={(e) =>
                                  updateCandidate(c.id, { program_id: e.target.value })
                                }
                                style={{
                                  background: "#0c1425",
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
                              {isSuperAdmin && c.role === "candidate" && (
                                <button className="btn secondary small" onClick={() => updateCandidate(c.id, { role: "admin" })}>
                                  Make admin
                                </button>
                              )}
                              {isSuperAdmin && c.role === "admin" && c.id !== adminProfile.id && (
                                <button className="btn secondary small" onClick={() => updateCandidate(c.id, { role: "candidate" })}>
                                  Set candidate
                                </button>
                              )}
                              {c.id !== adminProfile.id && c.role !== "superadmin" && (
                                <button className="btn danger small" onClick={() => updateCandidate(c.id, { status: "rejected" })}>
                                  Revoke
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
            </section>
          )}

          {/* QUESTIONS */}
          {tab === "questions" && (
            <section>
              <div className="page-head">
                <div>
                  <div className="eyebrow">CONTENT LIBRARY</div>
                  <h1>Question bank</h1>
                  <p className="sub">Upload CSV/PDF question sets or author questions with hidden test cases.</p>
                </div>
              </div>

              <div className="panel">
                <h3>Upload a question file or CSV sheet</h3>
                <p className="hint">
                  PDF/DOCX files are stored in Supabase Storage. CSV files with headers{" "}
                  <code>title,difficulty,statement,points,sample_input,sample_output</code> are automatically imported into the bank.
                </p>
                <div className="upload">
                  ⇧<br />
                  <strong>Choose a question file</strong>
                  <br />
                  <small>CSV (auto-imports), PDF, DOCX · Max 20 MB</small>
                  <br />
                  <input type="file" accept=".csv,.pdf,.doc,.docx" onChange={handleFileUpload} />
                </div>
                <div className="muted" style={{ marginTop: 9, fontSize: 12 }}>{uploadStatus}</div>
              </div>

              <div className="panel">
                <h3>Create question manually</h3>
                <p className="hint">Define the statement, languages, sample I/O, and hidden grading test cases.</p>
                <div className="form-grid">
                  <div className="field">
                    <label>Question title</label>
                    <input value={qTitle} onChange={(e) => setQTitle(e.target.value)} placeholder="e.g. Valid Parentheses" />
                  </div>
                  <div className="field">
                    <label>Difficulty</label>
                    <select value={qDifficulty} onChange={(e) => setQDifficulty(e.target.value as "Easy" | "Medium" | "Hard")}>
                      <option>Easy</option>
                      <option>Medium</option>
                      <option>Hard</option>
                    </select>
                  </div>
                  <div className="field full">
                    <label>Problem statement (describe stdin / stdout format clearly)</label>
                    <textarea value={qStatement} onChange={(e) => setQStatement(e.target.value)} placeholder="Describe the problem, input format, and expected stdout..." />
                  </div>
                  <div className="field">
                    <label>Allowed languages</label>
                    <div className="actions">
                      {["C", "C++", "Python", "Java"].map((lang) => (
                        <label className="checkbox-pill" key={lang}>
                          <input
                            type="checkbox"
                            checked={qLanguages.includes(lang)}
                            onChange={(e) =>
                              setQLanguages((prev) =>
                                e.target.checked ? [...prev, lang] : prev.filter((x) => x !== lang)
                              )
                            }
                          />
                          {lang}
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="field">
                    <label>Points</label>
                    <input type="number" min={1} value={qPoints} onChange={(e) => setQPoints(Number(e.target.value))} />
                  </div>
                  <div className="field">
                    <label>Sample stdin (visible to candidates)</label>
                    <textarea value={qSampleIn} onChange={(e) => setQSampleIn(e.target.value)} placeholder="4 9&#10;2 7 11 15" />
                  </div>
                  <div className="field">
                    <label>Sample expected stdout</label>
                    <textarea value={qSampleOut} onChange={(e) => setQSampleOut(e.target.value)} placeholder="0 1" />
                  </div>

                  <div className="field full">
                    <label>Hidden / additional grading test cases</label>
                    {qTestCases.map((tc, idx) => (
                      <div className="tc-row" key={idx}>
                        <textarea
                          style={{ minHeight: 54 }}
                          placeholder="stdin"
                          value={tc.stdin}
                          onChange={(e) => {
                            const next = [...qTestCases];
                            next[idx] = { ...tc, stdin: e.target.value };
                            setQTestCases(next);
                          }}
                        />
                        <textarea
                          style={{ minHeight: 54 }}
                          placeholder="expected stdout"
                          value={tc.expected_stdout}
                          onChange={(e) => {
                            const next = [...qTestCases];
                            next[idx] = { ...tc, expected_stdout: e.target.value };
                            setQTestCases(next);
                          }}
                        />
                        <input
                          type="number"
                          min={1}
                          title="Weight"
                          value={tc.weight}
                          onChange={(e) => {
                            const next = [...qTestCases];
                            next[idx] = { ...tc, weight: Number(e.target.value) || 1 };
                            setQTestCases(next);
                          }}
                        />
                        <select
                          value={tc.is_hidden ? "hidden" : "visible"}
                          onChange={(e) => {
                            const next = [...qTestCases];
                            next[idx] = { ...tc, is_hidden: e.target.value === "hidden" };
                            setQTestCases(next);
                          }}
                        >
                          <option value="hidden">Hidden</option>
                          <option value="visible">Sample</option>
                        </select>
                        <button
                          className="btn danger small"
                          onClick={() => setQTestCases((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                    <div>
                      <button
                        className="btn secondary small"
                        onClick={() =>
                          setQTestCases((prev) => [
                            ...prev,
                            { stdin: "", expected_stdout: "", weight: 2, is_hidden: true },
                          ])
                        }
                      >
                        ＋ Add test case
                      </button>
                    </div>
                  </div>
                </div>
                <div style={{ marginTop: 14 }}>
                  <button className="btn" onClick={handleCreateQuestion}>Save question</button>
                </div>
              </div>

              <div className="panel">
                <h3>
                  Saved questions <span className="pill">{questions.length} questions</span>
                </h3>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr><th>QUESTION</th><th>DIFFICULTY</th><th>LANGUAGES</th><th>TEST CASES</th><th>POINTS</th><th>ACTION</th></tr>
                    </thead>
                    <tbody>
                      {questions.map((q) => (
                        <tr key={q.id}>
                          <td><strong>{q.title}</strong></td>
                          <td>{q.difficulty}</td>
                          <td className="muted">{q.allowed_languages.join(", ")}</td>
                          <td className="muted">{q.test_cases?.length ?? 0} cases</td>
                          <td>{q.points}</td>
                          <td>
                            <button className="btn danger small" onClick={() => handleDeleteQuestion(q.id)}>
                              Delete
                            </button>
                          </td>
                        </tr>
                      ))}
                      {questions.length === 0 && (
                        <tr><td colSpan={6} className="empty">No questions in bank yet.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}

          {/* ASSESSMENTS & WINDOWS */}
          {tab === "assessments" && (
            <section>
              <div className="page-head">
                <div>
                  <div className="eyebrow">TEST CONFIGURATION</div>
                  <h1>Assessments &amp; time windows</h1>
                  <p className="sub">Assign question sets and enforce each candidate&apos;s individual schedule server-side.</p>
                </div>
                <div className="actions">
                  <button className="btn secondary" onClick={() => setShowAssignModal(true)}>
                    ＋ Assign candidate window
                  </button>
                  <button className="btn" onClick={() => setShowAssessmentModal(true)}>
                    ＋ New assessment
                  </button>
                </div>
              </div>

              <div className="notice">
                Deadlines are enforced server-side. Candidates can only enter during their assigned window, code drafts autosave every 10 seconds, and expiring timers automatically grade and submit drafts.
              </div>

              <div className="panel">
                <h3>Candidate time windows</h3>
                <p className="hint">Adjust start/end timestamps independently for any member.</p>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr><th>CANDIDATE</th><th>ASSESSMENT</th><th>START</th><th>END</th><th>STATUS</th><th>ACTION</th></tr>
                    </thead>
                    <tbody>
                      {windows.map((w) => (
                        <tr key={w.id}>
                          <td><strong>{w.profiles?.full_name ?? "Member"}</strong></td>
                          <td>{w.assessments?.name ?? "Assessment"}</td>
                          <td>{fmtDate(w.starts_at)}</td>
                          <td>{fmtDate(w.ends_at)}</td>
                          <td>
                            <span className={`status ${w.status === "Submitted" ? "approved" : w.status === "Expired" ? "rejected" : "pending"}`}>
                              {w.status}
                            </span>
                          </td>
                          <td>
                            <button
                              className="btn secondary small"
                              onClick={() => {
                                setEditingWindow(w);
                                setEditStart(toDatetimeLocal(w.starts_at));
                                setEditEnd(toDatetimeLocal(w.ends_at));
                              }}
                            >
                              Edit window
                            </button>
                          </td>
                        </tr>
                      ))}
                      {windows.length === 0 && (
                        <tr><td colSpan={6} className="empty">No candidate windows scheduled yet.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="panel">
                <h3>Assessment sets</h3>
                <div className="list">
                  {assessments.map((a) => (
                    <div className="list-item" key={a.id}>
                      <div>
                        <strong>{a.name}</strong>
                        <small>
                          {a.question_count ?? 0} questions · {a.duration_minutes} min · {a.assigned_count ?? 0} candidates assigned
                        </small>
                      </div>
                      <div className="actions">
                        <select
                          style={{
                            background: "#0c1425",
                            color: "var(--text)",
                            border: "1px solid var(--line)",
                            borderRadius: 8,
                            padding: "6px 8px",
                            fontSize: 12,
                          }}
                          value={a.status}
                          onChange={(e) => handleAssessmentStatus(a.id, e.target.value)}
                        >
                          <option>Draft</option>
                          <option>Upcoming</option>
                          <option>Live</option>
                          <option>Completed</option>
                        </select>
                        <button
                          className="btn secondary small"
                          style={{ color: "#f87171", borderColor: "rgba(248, 113, 113, 0.35)" }}
                          onClick={() => handleDeleteAssessment(a.id, a.name)}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                  {assessments.length === 0 && <div className="empty">No assessments yet.</div>}
                </div>
              </div>
            </section>
          )}

          {/* SUBMISSIONS */}
          {tab === "submissions" && (
            <section>
              <div className="page-head">
                <div>
                  <div className="eyebrow">EVALUATION LOG</div>
                  <h1>Submissions</h1>
                  <p className="sub">Inspect test verdicts, source code, and Gemini AI code quality feedback.</p>
                </div>
              </div>
              <AdminCodeSubmissionsPanel defaultProgramId={activeProgramId} />
              <details style={{ marginTop: 18 }}>
                <summary className="muted" style={{ cursor: "pointer", fontSize: 12 }}>
                  Archived legacy assessment submissions
                </summary>
                <div style={{ marginTop: 10 }}>
                  <div className="panel">
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr><th>CANDIDATE</th><th>QUESTION</th><th>LANG</th><th>TESTS</th><th>AI</th><th>POINTS</th><th>VERDICT</th><th>CODE</th></tr>
                    </thead>
                    <tbody>
                      {submissions.map((s) => (
                        <tr key={s.id}>
                          <td><strong>{s.profiles?.full_name ?? "Member"}</strong></td>
                          <td>{s.questions?.title ?? "Question"}</td>
                          <td>{s.language}</td>
                          <td>{s.passed_tests}/{s.total_tests} ({s.test_score}%)</td>
                          <td>{s.ai_score !== null ? `${s.ai_score}%` : "—"}</td>
                          <td className="rank">{s.final_points}</td>
                          <td>
                            <span className={`status ${s.verdict === "Accepted" ? "approved" : s.verdict === "Partial" ? "pending" : "rejected"}`}>
                              {s.verdict}
                            </span>
                          </td>
                          <td>
                            <button className="btn secondary small" onClick={() => setInspectSub(s)}>
                              Inspect
                            </button>
                          </td>
                        </tr>
                      ))}
                      {submissions.length === 0 && (
                        <tr><td colSpan={8} className="empty">No submissions recorded yet.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
                </div>
              </details>
            </section>
          )}

          {/* LEADERBOARD */}
          {tab === "leaderboard" && (
            <section>
              <div className="page-head">
                <div>
                  <div className="eyebrow">PERFORMANCE</div>
                  <h1>Leaderboard</h1>
                  <p className="sub">Auto-calculated from verified test scores and platform promotion rules.</p>
                </div>
                <span className="pill">↻ Live Postgres ranking</span>
              </div>

              <div className="panel">
                <h3>Overall community rankings</h3>
                <p className="hint">Visible to all approved community members.</p>
                {leaderboard.map((c, i) => (
                  <div className="leader" key={c.id}>
                    <div className="medal">{i === 0 ? "♛" : i + 1}</div>
                    <div className="person">
                      <div className="mini">{initials(c.full_name)}</div>
                      <div>
                        <strong>{c.full_name}</strong>
                        <small className="muted" style={{ display: "block" }}>
                          {c.rank_title} · {c.completed_assessments} completed
                        </small>
                      </div>
                    </div>
              <PointsLeaderboardPanel isAdmin={true} programId={activeProgramId} />
                    <div className="progress">
                      <span style={{ width: `${Math.min(100, Math.round((c.points / maxPoints) * 100))}%` }} />
                    </div>
                    <div className="rank">{c.points} pts</div>
                  </div>
                ))}
                {leaderboard.length === 0 && <div className="empty">No ranked members yet.</div>}
              </div>
            </section>
          )}

          {/* PROGRAMS (MULTI-PROGRAM MANAGEMENT) */}
          {tab === "programs" && (
            <section>
              <div className="page-head">
                <div>
                  <div className="eyebrow">MULTI-PROGRAM ARCHITECTURE</div>
                  <h1>Programs</h1>
                  <p className="sub">
                    Each program has isolated candidates, question banks, assessments, and leaderboards. All admins can access every program.
                  </p>
                </div>
                {activeProgram && (
                  <button className="btn secondary" onClick={() => setActiveProgramId("")}>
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
                    <button className="btn" onClick={handleCreateProgram}>
                      ＋ Create program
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
                          {p.description || "Isolated program workspace"} · {p.candidate_count ?? 0} candidates · {p.question_count ?? 0} questions · {p.assessment_count ?? 0} assessments
                        </small>
                      </div>
                      <div className="actions">
                        <button
                          className="btn secondary small"
                          onClick={() => {
                            setActiveProgramId(p.id);
                            setTab("overview");
                            notify(`Switched workspace to ${p.name}`);
                          }}
                        >
                          Open workspace
                        </button>
                        {isSuperAdmin && programs.length > 1 && (
                          <button
                            className="btn danger small"
                            onClick={() => handleDeleteProgram(p.id, p.name)}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  {programs.length === 0 && <div className="empty">No programs found.</div>}
                </div>
              </div>
            </section>
          )}

          {/* PROGRAM LIVE CHAT ROOM */}
          {tab === "chat" && (
            <section>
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
          {tab === "zip_submissions" && (
            <section>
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
              <LiveRoomPanel
                isAdmin={true}
                programs={programs}
                defaultProgramId={activeProgramId}
                defaultProgramName={activeProgram?.name ?? "All programs"}
              />
            </section>
          )}

          {/* TASK MANAGER (MODULE 6: PROGRAM TASK ALLOCATION & LATE PENALTY) */}
          {tab === "tasks" && (
            <section>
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
          {tab === "bans" && (
            <section>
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
          {/* FILE SECURITY (MODULE 5: VIRUSTOTAL + MCAFEE + MAGIC BYTES + SHA-256 CACHE) */}
          {tab === "security" && (
            <section>
              <div className="page-head">
                <div>
                  <div className="eyebrow">MALWARE &amp; FILE SECURITY</div>
                  <h1>File Security Scanner</h1>
                  <p className="sub">
                    Every upload is validated with magic-byte checks, hashed with SHA-256 for zero-quota caching, and scanned via VirusTotal (70+ engines including McAfee/Trellix).
                  </p>
                </div>
                <span className="pill">
                  {vtConfigured
                    ? "● VirusTotal + McAfee Active"
                    : "⚠ Local Checks Only (Add VIRUSTOTAL_API_KEY)"}
                </span>
              </div>

              <div className="stats">
                <div className="card">
                  <div className="stat-top">Total scanned <span>🛡</span></div>
                  <div className="stat-num">{securityScans.length}</div>
                  <div className="trend">SHA-256 deduplicated</div>
                </div>
                <div className="card">
                  <div className="stat-top">Verified clean <span>✓</span></div>
                  <div className="stat-num">
                    {securityScans.filter((s) => s.verdict === "clean").length}
                  </div>
                  <div className="muted" style={{ fontSize: 11 }}>Cleared for storage &amp; download</div>
                </div>
                <div className="card">
                  <div className="stat-top">Blocked threats <span>✕</span></div>
                  <div className="stat-num">
                    {
                      securityScans.filter(
                        (s) => s.verdict === "malicious" || s.verdict === "suspicious"
                      ).length
                    }
                  </div>
                  <div className="muted" style={{ fontSize: 11 }}>Malicious or suspicious files rejected</div>
                </div>
                <div className="card">
                  <div className="stat-top">Queued / unscanned <span>◷</span></div>
                  <div className="stat-num">
                    {
                      securityScans.filter(
                        (s) => s.verdict === "queued" || s.verdict === "unscanned"
                      ).length
                    }
                  </div>
                  <div className="muted" style={{ fontSize: 11 }}>Click Re-check to poll VirusTotal</div>
                </div>
              </div>

              <div className="panel">
                <h3>On-demand file scan</h3>
                <p className="hint">
                  Test any allowed file (PDF, DOCX, CSV, TXT, MD, PNG, JPG — max 20 MB) against magic-byte inspection and VirusTotal/McAfee before distributing it. Avoid uploading confidential secrets since VirusTotal Public API is shared with the security community.
                </p>
                <div className="actions" style={{ alignItems: "center" }}>
                  <label className="btn secondary" style={{ cursor: "pointer" }}>
                    Select file to scan
                    <input
                      type="file"
                      accept=".pdf,.docx,.csv,.txt,.md,.png,.jpg,.jpeg"
                      style={{ display: "none" }}
                      onChange={handleStandaloneScan}
                    />
                  </label>
                  <span className="muted" style={{ fontSize: 12 }}>
                    {standaloneScanStatus}
                  </span>
                </div>
              </div>

              <div className="panel">
                <h3>Scan audit log &amp; SHA-256 cache</h3>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>FILE</th>
                        <th>SHA-256</th>
                        <th>VERDICT</th>
                        <th>DETECTIONS</th>
                        <th>MCAFEE / TRELLIX</th>
                        <th>SCANNED</th>
                        <th>ACTION</th>
                      </tr>
                    </thead>
                    <tbody>
                      {securityScans.map((s) => (
                        <tr key={s.id}>
                          <td>
                            <strong>{s.file_name}</strong>
                            <small className="muted" style={{ display: "block" }}>
                              {Math.max(1, Math.round(s.file_size / 1024))} KB · {s.mime_type}
                            </small>
                          </td>
                          <td className="muted" style={{ fontFamily: "monospace", fontSize: 12 }}>
                            {s.sha256.slice(0, 14)}…
                          </td>
                          <td>
                            <span
                              className={`status ${
                                s.verdict === "clean"
                                  ? "approved"
                                  : s.verdict === "malicious" || s.verdict === "suspicious"
                                  ? "rejected"
                                  : "pending"
                              }`}
                            >
                              {s.verdict.toUpperCase()}
                            </span>
                          </td>
                          <td>
                            {s.total_engines > 0
                              ? `${s.malicious_count} malicious / ${s.total_engines}`
                              : "Pending"}
                          </td>
                          <td className="muted">{s.mcafee_result || "—"}</td>
                          <td className="muted">{fmtDate(s.scanned_at)}</td>
                          <td>
                            <div className="actions">
                              {(s.verdict === "queued" || s.verdict === "unscanned") && (
                                <button
                                  className="btn secondary small"
                                  onClick={() => handleRefreshScan(s.id)}
                                >
                                  Re-check
                                </button>
                              )}
                              {s.storage_path &&
                                s.verdict !== "malicious" &&
                                s.verdict !== "suspicious" && (
                                  <a
                                    className="btn secondary small"
                                    href={`/api/files/download?path=${encodeURIComponent(
                                      s.storage_path
                                    )}`}
                                  >
                                    Safe download
                                  </a>
                                )}
                              {s.vt_permalink && (
                                <a
                                  className="btn secondary small"
                                  href={s.vt_permalink}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  VT report ↗
                                </a>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {securityScans.length === 0 && (
                        <tr>
                          <td colSpan={7} className="empty">
                            No files scanned yet. Upload a question brief/CSV or test a file above.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}

          {/* SETTINGS */}
          {tab === "settings" && settings && (
            <section>
              <div className="page-head">
                <div>
                  <div className="eyebrow">CONFIGURATION</div>
                  <h1>Settings</h1>
                  <p className="sub">Rules persisted in PostgreSQL governing judging and automatic rank promotions.</p>
                </div>
              </div>

              <div className="panel">
                <h3>Supported programming languages</h3>
                <p className="hint">Executed via OnlineCompiler.io isolated gVisor sandboxes.</p>
                <div className="actions">
                  {["C", "C++", "Python", "Java"].map((lang) => (
                    <label className="checkbox-pill" key={lang}>
                      <input
                        type="checkbox"
                        checked={settings.supported_languages.includes(lang)}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            supported_languages: e.target.checked
                              ? [...settings.supported_languages, lang]
                              : settings.supported_languages.filter((x) => x !== lang),
                          })
                        }
                      />
                      {lang}
                    </label>
                  ))}
                </div>
              </div>

              <div className="panel">
                <h3>Automatic ranking &amp; evaluation policy</h3>
                <div className="form-grid">
                  <div className="field">
                    <label>Promotion threshold (%)</label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={settings.promotion_threshold}
                      onChange={(e) =>
                        setSettings({ ...settings, promotion_threshold: Number(e.target.value) })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>Minimum completed assessments</label>
                    <input
                      type="number"
                      min={1}
                      value={settings.min_completed_assessments}
                      onChange={(e) =>
                        setSettings({ ...settings, min_completed_assessments: Number(e.target.value) })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>Evaluation mode</label>
                    <select
                      value={settings.evaluation_mode}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          evaluation_mode: e.target.value as "tests_only" | "tests_and_ai",
                        })
                      }
                    >
                      <option value="tests_and_ai">Test cases (85%) + Gemini AI quality (15%)</option>
                      <option value="tests_only">Test cases only (100%)</option>
                    </select>
                  </div>
                </div>
                <div style={{ marginTop: 14 }}>
                  <button className="btn" onClick={handleSaveSettings}>Save policy</button>
                </div>
              </div>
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
              <button className="btn success" onClick={handleConfirmProgramAction}>
                {programActionModal.mode === "approve" ? "Approve & assign" : "Confirm demotion"}
              </button>
              <button className="btn secondary" onClick={() => setProgramActionModal(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CREATE ASSESSMENT MODAL */}
      {showAssessmentModal && (
        <div className="modal-back" onClick={() => setShowAssessmentModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3 style={{ margin: 0 }}>Create assessment</h3>
              <button className="close" onClick={() => setShowAssessmentModal(false)}>×</button>
            </div>
            <div className="form-grid">
              <div className="field full">
                <label>Assessment name</label>
                <input value={aName} onChange={(e) => setAName(e.target.value)} placeholder="e.g. DSA Screening — Round 1" />
              </div>
              <div className="field full">
                <label>Description</label>
                <input value={aDesc} onChange={(e) => setADesc(e.target.value)} placeholder="Short instructions for candidates" />
              </div>
              <div className="field">
                <label>Duration (minutes)</label>
                <input type="number" value={aDuration} onChange={(e) => setADuration(Number(e.target.value))} />
              </div>
              <div className="field">
                <label>Status</label>
                <select value={aStatus} onChange={(e) => setAStatus(e.target.value as "Draft" | "Upcoming" | "Live")}>
                  <option>Live</option>
                  <option>Upcoming</option>
                  <option>Draft</option>
                </select>
              </div>
              <div className="field full">
                <label>Select questions from bank</label>
                <div className="actions">
                  {questions.map((q) => (
                    <label className="checkbox-pill" key={q.id}>
                      <input
                        type="checkbox"
                        checked={aSelectedQuestions.includes(q.id)}
                        onChange={(e) =>
                          setASelectedQuestions((prev) =>
                            e.target.checked ? [...prev, q.id] : prev.filter((id) => id !== q.id)
                          )
                        }
                      />
                      {q.title} ({q.points} pts)
                    </label>
                  ))}
                  {questions.length === 0 && <span className="muted">Create questions first.</span>}
                </div>
              </div>
              <div className="field full">
                <label>Assign initial time window</label>
                <select
                  value={aAssignMode}
                  onChange={(e) => setAAssignMode(e.target.value as "none" | "all_approved" | "single")}
                >
                  <option value="all_approved">All approved candidates</option>
                  <option value="single">Single candidate</option>
                  <option value="none">Do not assign yet</option>
                </select>
              </div>
              {aAssignMode === "single" && (
                <div className="field full">
                  <label>Candidate</label>
                  <select value={aCandidateId} onChange={(e) => setACandidateId(e.target.value)}>
                    <option value="">Choose candidate...</option>
                    {approvedCandidates.map((c) => (
                      <option key={c.id} value={c.id}>{c.full_name} ({c.email})</option>
                    ))}
                  </select>
                </div>
              )}
              {aAssignMode !== "none" && (
                <>
                  <div className="field">
                    <label>Window start</label>
                    <input type="datetime-local" value={aStart} onChange={(e) => setAStart(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Window end</label>
                    <input type="datetime-local" value={aEnd} onChange={(e) => setAEnd(e.target.value)} />
                  </div>
                </>
              )}
            </div>
            <div className="actions" style={{ marginTop: 18 }}>
              <button className="btn" onClick={handleCreateAssessment}>Create assessment</button>
              <button className="btn secondary" onClick={() => setShowAssessmentModal(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* ASSIGN WINDOW MODAL */}
      {showAssignModal && (
        <div className="modal-back" onClick={() => setShowAssignModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3 style={{ margin: 0 }}>Assign candidate window</h3>
              <button className="close" onClick={() => setShowAssignModal(false)}>×</button>
            </div>
            <div className="form-grid">
              <div className="field full">
                <label>Approved member</label>
                <select value={assignUserId} onChange={(e) => setAssignUserId(e.target.value)}>
                  <option value="">Choose member...</option>
                  {approvedCandidates.map((c) => (
                    <option key={c.id} value={c.id}>{c.full_name} ({c.email})</option>
                  ))}
                </select>
              </div>
              <div className="field full">
                <label>Assessment</label>
                <select value={assignAssessmentId} onChange={(e) => setAssignAssessmentId(e.target.value)}>
                  <option value="">Choose assessment...</option>
                  {assessments.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Start time</label>
                <input type="datetime-local" value={assignStart} onChange={(e) => setAssignStart(e.target.value)} />
              </div>
              <div className="field">
                <label>End time</label>
                <input type="datetime-local" value={assignEnd} onChange={(e) => setAssignEnd(e.target.value)} />
              </div>
            </div>
            <div className="actions" style={{ marginTop: 18 }}>
              <button className="btn" onClick={handleAssignWindow}>Assign window</button>
              <button className="btn secondary" onClick={() => setShowAssignModal(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* EDIT WINDOW MODAL */}
      {editingWindow && (
        <div className="modal-back" onClick={() => setEditingWindow(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3 style={{ margin: 0 }}>Edit candidate window</h3>
              <button className="close" onClick={() => setEditingWindow(null)}>×</button>
            </div>
            <p className="muted">
              {editingWindow.profiles?.full_name} · {editingWindow.assessments?.name}
            </p>
            <div className="form-grid">
              <div className="field">
                <label>Start time</label>
                <input type="datetime-local" value={editStart} onChange={(e) => setEditStart(e.target.value)} />
              </div>
              <div className="field">
                <label>End time</label>
                <input type="datetime-local" value={editEnd} onChange={(e) => setEditEnd(e.target.value)} />
              </div>
            </div>
            <div className="actions" style={{ marginTop: 18 }}>
              <button className="btn" onClick={handleSaveWindow}>Save time window</button>
              <button className="btn secondary" onClick={() => setEditingWindow(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* INSPECT SUBMISSION MODAL */}
      {inspectSub && (
        <div className="modal-back" onClick={() => setInspectSub(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3 style={{ margin: 0 }}>
                {inspectSub.profiles?.full_name} — {inspectSub.questions?.title}
              </h3>
              <button className="close" onClick={() => setInspectSub(null)}>×</button>
            </div>
            <div className="actions" style={{ marginBottom: 12 }}>
              <span className="pill">{inspectSub.language}</span>
              <span className="pill">Tests: {inspectSub.passed_tests}/{inspectSub.total_tests}</span>
              <span className="pill">Points: {inspectSub.final_points}</span>
              <span className="pill">{inspectSub.verdict}</span>
            </div>
            {inspectSub.ai_feedback && (
              <div className="notice">
                <strong>AI Review ({inspectSub.ai_score ?? "—"}%):</strong> {inspectSub.ai_feedback}
              </div>
            )}
            <pre className="code-block" style={{ maxHeight: 380 }}>{inspectSub.source_code}</pre>
          </div>
        </div>
      )}

      {toastMsg && (
        <div className={`toast ${toastMsg.isError ? "error" : ""}`}>{toastMsg.text}</div>
      )}
    </div>
  );
}
