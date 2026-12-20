"use client";

import { useRouter } from "next/navigation";

export default function SignOutButton({ small = true }: { small?: boolean }) {
  const router = useRouter();

  async function handleSignOut() {
    await fetch("/api/auth/signout", { method: "POST" });
    router.push("/");
    router.refresh();
  }

  return (
    <button className={`btn secondary ${small ? "small" : ""}`} onClick={handleSignOut}>
      Sign out
    </button>
  );
}
