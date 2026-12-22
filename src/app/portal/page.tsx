import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import CandidatePortal from "@/components/CandidatePortal";

export const dynamic = "force-dynamic";

export default async function PortalPage() {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/");
  if (profile.status !== "approved") redirect("/pending");

  return (
    <CandidatePortal
      profile={profile}
      initialPoints={profile.points ?? 0}
      initialRankTitle={profile.rank_title || "Beginner"}
    />
  );
}
