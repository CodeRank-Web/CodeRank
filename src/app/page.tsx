import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import LoginCard from "@/components/LoginCard";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const profile = await getCurrentProfile();
  if (profile) {
    if ((profile.role === "admin" || profile.role === "superadmin") && profile.status === "approved") {
      redirect("/admin");
    }
    if (profile.status === "approved") {
      redirect("/portal");
    }
    redirect("/pending");
  }

  const sp = await searchParams;
  return <LoginCard errorParam={sp.error} />;
}
