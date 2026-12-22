"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import LiveRoomPanel from "@/components/LiveRoomPanel";

function LivePopupContent() {
  const searchParams = useSearchParams();
  const roomKind = searchParams.get("roomKind") === "review" ? "review" : "program";
  const programId = searchParams.get("programId") || "";
  const roomSlug = searchParams.get("roomSlug") || "";
  const isAdmin = searchParams.get("isAdmin") === "1";

  return (
    <main style={{ minHeight: "100vh", background: "#060a08", color: "#e6edf7" }}>
      <LiveRoomPanel
        isAdmin={isAdmin}
        defaultProgramId={programId}
        initialRoomKind={roomKind}
        initialRoomSlug={roomSlug}
        autoJoin={true}
        isPopup={true}
      />
    </main>
  );
}

export default function LivePopupPage() {
  return (
    <Suspense
      fallback={
        <main
          style={{
            minHeight: "100vh",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "#060a08",
            color: "#e6edf7",
          }}
        >
          Connecting to Live Room...
        </main>
      }
    >
      <LivePopupContent />
    </Suspense>
  );
}
