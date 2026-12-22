"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("CodeRank route error:", error);
  }, [error]);

  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
    >
      <div className="panel" style={{ maxWidth: 460, width: "100%", textAlign: "center" }}>
        <div className="eyebrow" style={{ marginBottom: 8 }}>SOMETHING WENT WRONG</div>
        <h1 style={{ margin: "0 0 10px", fontSize: 24 }}>Unexpected Error</h1>
        <p className="muted" style={{ marginBottom: 20 }}>
          {error.message || "An unexpected error occurred while loading this page."}
        </p>
        <div className="actions" style={{ justifyContent: "center", gap: 10 }}>
          <button type="button" className="btn primary" onClick={() => reset()}>
            Try again
          </button>
          <Link href="/" className="btn secondary">
            Back to home
          </Link>
        </div>
      </div>
    </main>
  );
}
