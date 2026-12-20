import SignOutButton from "@/components/SignOutButton";

interface BannedPageProps {
  searchParams: Promise<{ reason?: string; expires?: string }>;
}

export default async function BannedPage({ searchParams }: BannedPageProps) {
  const params = await searchParams;
  const reason = params.reason || "Your account has been restricted by an administrator.";
  const expires = params.expires ? new Date(params.expires).toLocaleString() : null;

  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
        background: "#070b14",
        color: "#e6edf7",
      }}
    >
      <div
        className="panel"
        style={{
          width: "100%",
          maxWidth: 460,
          padding: 28,
          borderRadius: 16,
          background: "#0c1425",
          border: "1px solid rgba(244, 63, 94, 0.35)",
        }}
      >
        <div
          className="eyebrow"
          style={{
            fontSize: 11,
            letterSpacing: "0.12em",
            textTransform: "uppercase",
            color: "#fb7185",
            fontWeight: 600,
            marginBottom: 8,
          }}
        >
          ACCESS RESTRICTED
        </div>
        <h1 style={{ margin: "0 0 10px", fontSize: 24 }}>Account Banned</h1>
        <p style={{ margin: "0 0 16px", fontSize: 14, color: "#cbd5e1", lineHeight: 1.5 }}>
          {reason}
        </p>
        <div
          style={{
            padding: "10px 12px",
            borderRadius: 10,
            background: "#080d18",
            border: "1px solid rgba(148, 163, 184, 0.2)",
            fontSize: 13,
            color: "#94a3b8",
            marginBottom: 20,
          }}
        >
          {expires ? (
            <>
              Temporary restriction — access will automatically restore on{" "}
              <strong style={{ color: "#e6edf7" }}>{expires}</strong>.
            </>
          ) : (
            <>This restriction is permanent unless lifted by an administrator.</>
          )}
        </div>
        <SignOutButton />
      </div>
    </main>
  );
}
