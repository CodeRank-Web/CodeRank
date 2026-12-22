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
    console.error("[CodeRank Workspace Error]", error);
  }, [error]);

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: 24,
        background: "#060a08",
        color: "#e2e8f0",
      }}
    >
      <div
        className="panel"
        style={{
          maxWidth: 460,
          width: "100%",
          padding: 24,
          textAlign: "center",
          display: "grid",
          gap: 12,
        }}
      >
        <div className="eyebrow" style={{ color: "#f87171" }}>
          WORKSPACE RECOVERY
        </div>
        <h2 style={{ margin: 0 }}>Something interrupted this view</h2>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          {error.message || "A temporary network or rendering error occurred. Your drafts and session are safe."}
        </p>
        <div className="actions" style={{ justifyContent: "center", gap: 10, marginTop: 6 }}>
          <button type="button" className="btn" onClick={() => reset()}>
            Try Again
          </button>
          <button
            type="button"
            className="btn secondary"
            onClick={() => window.location.reload()}
          >
            Reload Page
          </button>
        </div>
      </div>
    </div>
  );
}
