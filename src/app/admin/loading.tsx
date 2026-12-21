export default function WorkspaceLoading() {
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
      <div className="panel" style={{ maxWidth: 360, width: "100%", textAlign: "center" }}>
        <div className="eyebrow">CODERANK</div>
        <h3 style={{ marginTop: 8, marginBottom: 6 }}>Loading workspace...</h3>
        <p className="muted" style={{ fontSize: 12, margin: 0 }}>
          Syncing live data from Supabase
        </p>
      </div>
    </div>
  );
}
