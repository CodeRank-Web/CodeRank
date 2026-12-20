import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import AssessmentIDE from "@/components/AssessmentIDE";

export default async function AssessmentPage({
  params,
}: {
  params: Promise<{ windowId: string }>;
}) {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/");
  if (profile.status !== "approved") redirect("/pending");

  const { windowId } = await params;
  return <AssessmentIDE windowId={windowId} />;
}
