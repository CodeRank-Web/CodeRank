import { NextResponse } from "next/server";
import { getCurrentProfile, isAdminRole } from "@/lib/auth";
import { getActiveBan } from "@/lib/bans";
import { computeUnifiedLeaderboard } from "@/lib/points";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const profile = await getCurrentProfile();
  if (!profile) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (profile.status !== "approved") {
    return NextResponse.json({ error: "Approval required." }, { status: 403 });
  }

  const isAdmin = isAdminRole(profile.role);
  const { searchParams } = new URL(request.url);
  const requestedProgramId = searchParams.get("programId")?.trim() || "";

  const targetProgramId = isAdmin
    ? requestedProgramId
    : profile.program_id || "";

  try {
    // Run ban check (for candidates only) in parallel with leaderboard computation
    const [activeBan, { ranked, pointsByUserId }] = await Promise.all([
      isAdmin ? Promise.resolve(null) : getActiveBan(profile.id),
      computeUnifiedLeaderboard(targetProgramId),
    ]);

    if (activeBan) {
      return NextResponse.json(
        { error: "Your account is currently banned.", ban: activeBan },
        { status: 403 }
      );
    }

    const me = pointsByUserId.get(profile.id) ?? null;
    return NextResponse.json({
      programId: targetProgramId || null,
      mySummary: me,
      leaderboard: ranked,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not load points leaderboard." },
      { status: 500 }
    );
  }
}
