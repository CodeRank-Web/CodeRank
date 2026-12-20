import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getActiveBan } from "@/lib/bans";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ banned: false });
    }

    const activeBan = await getActiveBan(user.id);
    if (!activeBan) {
      return NextResponse.json({ banned: false });
    }

    return NextResponse.json({
      banned: true,
      reason: activeBan.reason,
      expiresAt: activeBan.expires_at,
    });
  } catch {
    return NextResponse.json({ banned: false });
  }
}
