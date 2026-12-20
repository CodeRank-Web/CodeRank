import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import SignOutButton from "@/components/SignOutButton";
import Link from "next/link";

export default async function PendingPage() {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/");
  if (profile.status === "approved") {
    redirect(profile.role === "admin" || profile.role === "superadmin" ? "/admin" : "/portal");
  }

  const isRejected = profile.status === "rejected";

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="brand" style={{ padding: 0 }}>
          <div className="logo">C</div> CodeRank
        </div>
        <h1>{isRejected ? "Access Not Approved" : "Awaiting Admin Approval"}</h1>
        <p className="sub" style={{ marginBottom: 18 }}>
          Signed in as <strong>{profile.email}</strong>.
        </p>
        <div className="notice">
          {isRejected
            ? "Your access request was marked as rejected by an administrator. Contact your community lead if this was a mistake."
            : "Your account is currently pending review. Once an admin approves your Gmail address, refresh this page to enter the assessment portal."}
        </div>
        <div className="actions" style={{ marginTop: 18 }}>
          <Link href="/" className="btn">
            Refresh status
          </Link>
          <SignOutButton small={false} />
        </div>
      </div>
    </div>
  );
}
