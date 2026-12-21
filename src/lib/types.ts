export type UserRole = "superadmin" | "admin" | "candidate";
export type UserStatus = "pending" | "approved" | "rejected";

export interface Program {
  id: string;
  name: string;
  slug: string;
  description: string;
  created_by?: string | null;
  created_at: string;
  candidate_count?: number;
  question_count?: number;
  task_count?: number;
  assessment_count?: number;
}

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  avatar_url: string | null;
  role: UserRole;
  status: UserStatus;
  program_id?: string | null;
  programs?: Pick<Program, "id" | "name" | "slug"> | null;
  rank_title: string;
  points: number;
  completed_assessments: number;
  created_at: string;
}

export interface TestCase {
  id: string;
  question_id: string;
  stdin: string;
  expected_stdout: string;
  weight: number;
  is_hidden: boolean;
}

export interface Question {
  id: string;
  program_id?: string;
  programs?: Pick<Program, "id" | "name" | "slug"> | null;
  title: string;
  difficulty: "Easy" | "Medium" | "Hard";
  statement: string;
  allowed_languages: string[];
  points: number;
  sample_input: string;
  sample_output: string;
  attachment_url: string | null;
  created_at: string;
  test_cases?: TestCase[];
  test_case_count?: number;
}

export interface Assessment {
  id: string;
  program_id?: string;
  programs?: Pick<Program, "id" | "name" | "slug"> | null;
  name: string;
  description: string;
  duration_minutes: number;
  status: "Draft" | "Upcoming" | "Live" | "Completed";
  created_at: string;
  question_count?: number;
  assigned_count?: number;
  question_ids?: string[];
}

export interface DraftEntry {
  language: string;
  code: string;
  updatedAt: string;
}

export interface CandidateWindow {
  id: string;
  user_id: string;
  assessment_id: string;
  starts_at: string;
  ends_at: string;
  started_at: string | null;
  submitted_at: string | null;
  status: "Scheduled" | "In Progress" | "Submitted" | "Expired";
  drafts: Record<string, DraftEntry>;
  profiles?: Pick<Profile, "id" | "full_name" | "email" | "program_id">;
  assessments?: Pick<Assessment, "id" | "name" | "duration_minutes" | "status" | "program_id">;
}

export interface Submission {
  id: string;
  window_id: string;
  user_id: string;
  assessment_id: string;
  question_id: string;
  language: string;
  source_code: string;
  passed_tests: number;
  total_tests: number;
  test_score: number;
  ai_score: number | null;
  ai_feedback: string | null;
  final_points: number;
  verdict: string;
  execution_ms: number | null;
  created_at: string;
  profiles?: Pick<Profile, "full_name" | "email" | "program_id">;
  questions?: Pick<Question, "title" | "points">;
  assessments?: Pick<Assessment, "name" | "program_id">;
}

export interface PlatformSettings {
  id: number;
  supported_languages: string[];
  promotion_threshold: number;
  min_completed_assessments: number;
  leaderboard_visibility: string;
  evaluation_mode: "tests_only" | "tests_and_ai";
}

export interface FileSecurityScan {
  id: string;
  sha256: string;
  file_name: string;
  storage_path: string | null;
  mime_type: string;
  file_size: number;
  verdict: "clean" | "suspicious" | "malicious" | "queued" | "unscanned";
  malicious_count: number;
  suspicious_count: number;
  total_engines: number;
  mcafee_result: string | null;
  vt_analysis_id: string | null;
  vt_permalink: string | null;
  uploaded_by: string | null;
  scanned_at: string;
  created_at: string;
}
