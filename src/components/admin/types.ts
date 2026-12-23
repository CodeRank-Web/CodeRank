import type { PlatformSettings, Profile, Program, Question } from "@/lib/types";

export type AdminTab =
  | "overview"
  | "programs"
  | "candidates"
  | "questions"
  | "submissions"
  | "leaderboard"
  | "worldview"
  | "tasks"
  | "chat"
  | "zip_submissions"
  | "live"
  | "bans"
  | "settings";

export interface OverviewData {
  stats: {
    totalCandidates: number;
    pendingApprovals: number;
    totalQuestions?: number;
    activeTasks?: number;
    totalSubmissions: number;
  };
  recentCandidates: Profile[];
  recentTasks?: Array<{
    id: string;
    title: string;
    points: number;
    due_at: string | null;
    assigned_count: number;
    completed_count: number;
  }>;
  topLeaders: Array<{
    id: string;
    full_name: string;
    email: string;
    rank_title: string;
    points: number;
    task_points?: number;
    question_points?: number;
    solved_questions?: number;
    completed_tasks?: number;
  }>;
}

export interface AdminInitialData {
  programs: Program[];
  overview: OverviewData | null;
  candidates?: Profile[];
  questions?: Question[];
  leaderboard?: Profile[];
  settings?: PlatformSettings | null;
  deferredHydration?: boolean;
}

export interface DraftTestCase {
  stdin: string;
  expected_stdout: string;
  weight: number;
  is_hidden: boolean;
}

export interface ConfirmActionModalState {
  candidateId: string;
  name: string;
  email: string;
  role: Profile["role"];
  action: "make_admin" | "revoke";
}

export function initials(name: string) {
  return (
    name
      .split(" ")
      .filter(Boolean)
      .map((x) => x[0]?.toUpperCase())
      .slice(0, 2)
      .join("") || "CR"
  );
}

export function fmtDate(iso: string) {
  if (!iso) return "Not set";
  return new Date(iso).toLocaleString();
}

export const PROGRAMMING_LANGUAGES = [
  "JavaScript", "TypeScript", "Python", "C++", "C", "Java", "C#", "Go", "Rust", "Kotlin",
  "Swift", "Dart", "PHP", "Ruby", "Scala", "R", "Perl", "Lua", "Bash", "SQL",
  "Haskell", "Elixir", "Erlang", "Clojure", "OCaml", "F#", "Groovy", "Zig", "Nim", "Crystal",
  "D", "Julia", "Pascal", "Fortran", "Lisp", "Prolog", "COBOL", "Objective-C", "Visual Basic.NET", "Assembly",
] as const;

export const ALL_LANGUAGE_OPTIONS = ["All", ...PROGRAMMING_LANGUAGES] as const;

export function isLanguageChecked(selected: string[], lang: string): boolean {
  const isLegacyAllOnly = selected.length === 1 && selected[0] === "All";
  if (lang === "All") {
    return isLegacyAllOnly || PROGRAMMING_LANGUAGES.every((l) => selected.includes(l));
  }
  return isLegacyAllOnly || selected.includes(lang);
}

export function toggleLanguageSelection(current: string[], lang: string, checked: boolean): string[] {
  const isLegacyAllOnly = current.length === 1 && current[0] === "All";
  const base = isLegacyAllOnly
    ? [...PROGRAMMING_LANGUAGES]
    : current.filter((x) => x !== "All");

  if (lang === "All") {
    return checked ? ["All", ...PROGRAMMING_LANGUAGES] : [];
  }

  const next = checked
    ? Array.from(new Set([...base, lang]))
    : base.filter((x) => x !== lang);

  if (PROGRAMMING_LANGUAGES.every((l) => next.includes(l))) {
    return ["All", ...PROGRAMMING_LANGUAGES];
  }
  return next;
}
