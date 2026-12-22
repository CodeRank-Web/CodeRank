import Link from "next/link";

export default function NotFound() {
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
        <div className="eyebrow" style={{ marginBottom: 8 }}>404 · NOT FOUND</div>
        <h1 style={{ margin: "0 0 10px", fontSize: 24 }}>Page Not Found</h1>
        <p className="muted" style={{ marginBottom: 20 }}>
          The page you are looking for does not exist or has been moved.
        </p>
        <div className="actions" style={{ justifyContent: "center", gap: 10 }}>
          <Link href="/portal" className="btn primary">
            Go to Portal
          </Link>
          <Link href="/" className="btn secondary">
            Home
          </Link>
        </div>
      </div>
    </main>
  );
}
