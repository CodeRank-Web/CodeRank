import { NextResponse } from "next/server";
import { getCurrentProfile, isAdminRole } from "@/lib/auth";
import { getActiveBan } from "@/lib/bans";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeUnifiedLeaderboard } from "@/lib/points";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ProfileRow {
  id: string;
  full_name: string | null;
  email: string | null;
  avatar_url: string | null;
  role: string | null;
  status: string | null;
  program_id: string | null;
  rank_title: string | null;
  points: number | null;
  created_at: string | null;
}

interface ProgramRow {
  id: string;
  name: string;
  slug: string;
}

export async function GET() {
  const profile = await getCurrentProfile();
  if (!profile) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (profile.status !== "approved") {
    return NextResponse.json({ error: "Approval required." }, { status: 403 });
  }

  const isAdmin = isAdminRole(profile.role);
  const admin = createAdminClient();

  try {
    const [activeBan, profilesRes, programsRes, leaderboardRes] = await Promise.all([
      isAdmin ? Promise.resolve(null) : getActiveBan(profile.id),
      admin
        .from("profiles")
        .select("id, full_name, email, avatar_url, role, status, program_id, rank_title, points, created_at")
        .eq("status", "approved")
        .order("full_name", { ascending: true }),
      admin.from("programs").select("id, name, slug").order("name", { ascending: true }),
      computeUnifiedLeaderboard(""),
    ]);

    if (activeBan) {
      return NextResponse.json(
        { error: "Your account is currently banned.", ban: activeBan },
        { status: 403 }
      );
    }

    if (profilesRes.error) {
      return NextResponse.json({ error: profilesRes.error.message }, { status: 500 });
    }

    const programs = (programsRes.data ?? []) as ProgramRow[];
    const programMap = new Map(programs.map((p) => [p.id, p]));
    const { pointsByUserId } = leaderboardRes;

    const profileRows = (profilesRes.data ?? []) as ProfileRow[];
    const users = profileRows.map((p) => {
      const live = pointsByUserId.get(p.id);
      const role = p.role || "candidate";
      const prog = p.program_id ? programMap.get(p.program_id) ?? null : null;
      const defaultRankTitle =
        role === "superadmin"
          ? "Superadmin"
          : role === "admin"
          ? "Administrator"
          : "Beginner";

      return {
        id: p.id,
        fullName: p.full_name || p.email || "Member",
        email: p.email || "",
        avatarUrl: p.avatar_url || null,
        role,
        programId: p.program_id || null,
        programName: prog ? prog.name : role === "candidate" ? "Unassigned" : "All Programs",
        rankTitle: live ? live.rankTitle : p.rank_title || defaultRankTitle,
        totalPoints: live ? live.totalPoints : p.points ?? 0,
        taskPoints: live ? live.taskPoints : 0,
        questionPoints: live ? live.questionPoints : 0,
        solvedQuestions: live ? live.solvedQuestions : 0,
        completedTasks: live ? live.completedCount : 0,
        globalRank: live ? live.rank : null,
        joinedAt: p.created_at || null,
      };
    });

    const totalCandidates = users.filter((u) => u.role === "candidate").length;
    const totalAdmins = users.filter((u) => u.role === "admin" || u.role === "superadmin").length;

    return NextResponse.json({
      currentUserId: profile.id,
      programs,
      stats: {
        totalUsers: users.length,
        totalCandidates,
        totalAdmins,
        totalPrograms: programs.length,
      },
      users,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not load Worldview directory." },
      { status: 500 }
    );
  }
}
