"use client";

import { useEffect } from "react";

export default function WorkspaceError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[CodeRank workspace error]", error);
  }, [error]);

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
    >
      <div className="panel" style={{ maxWidth: 460, width: "100%", textAlign: "center" }}>
        <div className="eyebrow">SOMETHING WENT WRONG</div>
        <h2 style={{ marginTop: 6 }}>Unable to load workspace</h2>
        <p className="muted" style={{ fontSize: 13, marginBottom: 18 }}>
          {error.message || "A temporary network or database error occurred."}
        </p>
        <div className="actions" style={{ justifyContent: "center" }}>
          <button className="btn" onClick={() => reset()}>
            ↻ Try again
          </button>
          <button className="btn secondary" onClick={() => window.location.reload()}>
            Reload page
          </button>
        </div>
      </div>
    </div>
  );
}
