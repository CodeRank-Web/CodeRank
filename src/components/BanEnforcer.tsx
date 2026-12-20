"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

const EXEMPT_PREFIXES = ["/banned", "/login", "/signin", "/sign-in", "/auth"];

export default function BanEnforcer() {
  const pathname = usePathname() || "/";
  const [blocking, setBlocking] = useState(false);

  useEffect(() => {
    if (EXEMPT_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
      setBlocking(false);
      return;
    }

    let cancelled = false;

    async function checkBan() {
      try {
        const res = await fetch("/api/auth/ban-status", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as {
          banned?: boolean;
          reason?: string;
          expiresAt?: string | null;
        };
        if (!cancelled && data.banned) {
          setBlocking(true);
          const params = new URLSearchParams();
          if (data.reason) params.set("reason", data.reason);
          if (data.expiresAt) params.set("expires", data.expiresAt);
          window.location.replace(`/banned?${params.toString()}`);
        }
      } catch {
        // Ignore transient network errors
      }
    }

    checkBan();
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  if (!blocking) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 99999,
        background: "#070b14",
        color: "#e6edf7",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: 15,
      }}
    >
      Access restricted. Redirecting...
    </div>
  );
}
