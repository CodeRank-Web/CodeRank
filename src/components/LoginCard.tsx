"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export default function LoginCard({ errorParam }: { errorParam?: string }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(errorParam ? "Sign-in failed. Please try again." : "");

  async function signInWithGoogle() {
    setLoading(true);
    setError("");
    try {
      const supabase = createClient();
      const redirectTo = `${window.location.origin}/api/auth/callback`;
      const { error: authError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo,
          queryParams: { prompt: "select_account" },
        },
      });
      if (authError) {
        setError(authError.message);
        setLoading(false);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start Google sign-in.");
      setLoading(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="brand" style={{ padding: 0 }}>
          <div className="logo">C</div> CodeRank
        </div>
        <h1>Community Coding Assessments</h1>
        <p className="sub" style={{ marginBottom: 22 }}>
          Sign in with your Gmail account to request access, complete timed coding rounds, and track your rank on the community leaderboard.
        </p>

        {error && (
          <div className="notice" style={{ borderColor: "#7a2d3d", background: "#3b1822", color: "#ffdce2" }}>
            {error}
          </div>
        )}

        <button
          className="btn"
          style={{ width: "100%", padding: "12px 16px", fontSize: 15 }}
          onClick={signInWithGoogle}
          disabled={loading}
        >
          {loading ? "Redirecting to Google..." : "Continue with Google"}
        </button>

        <div className="notice" style={{ marginTop: 20, marginBottom: 0 }}>
          New accounts start in <strong>Pending</strong> status until a community admin approves access.
        </div>
      </div>
    </div>
  );
}
