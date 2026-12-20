"use client";

import { useState, useEffect, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function SignInPage() {
  const router = useRouter();
  const [step, setStep] = useState<"email" | "otp">("email");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [loading, setLoading] = useState<"google" | "send" | "verify" | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  async function handleGoogleSignIn() {
    setLoading("google");
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (error) {
        setErrorMsg(error.message);
        setLoading(null);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Google sign-in failed.");
      setLoading(null);
    }
  }

  async function handleSendOtp(e?: FormEvent) {
    if (e) e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setErrorMsg("Please enter a valid email address.");
      return;
    }

    setLoading("send");
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithOtp({
        email: cleanEmail,
        options: {
          shouldCreateUser: true,
        },
      });
      if (error) {
        setErrorMsg(error.message);
        return;
      }
      setEmail(cleanEmail);
      setStep("otp");
      setCooldown(60);
      setInfoMsg(`We sent a 6-digit verification code to ${cleanEmail}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to send OTP email.");
    } finally {
      setLoading(null);
    }
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    const cleanOtp = otp.replace(/\s+/g, "");
    if (cleanOtp.length < 6) {
      setErrorMsg("Enter the 6-digit code from your email.");
      return;
    }

    setLoading("verify");
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.verifyOtp({
        email: email.trim().toLowerCase(),
        token: cleanOtp,
        type: "email",
      });
      if (error) {
        setErrorMsg(error.message);
        return;
      }
      router.push("/");
      router.refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "OTP verification failed.");
    } finally {
      setLoading(null);
    }
  }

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
          maxWidth: 420,
          padding: 28,
          borderRadius: 16,
          background: "#0c1425",
          border: "1px solid rgba(148, 163, 184, 0.18)",
          boxShadow: "0 20px 50px rgba(0, 0, 0, 0.45)",
        }}
      >
        <div style={{ marginBottom: 22 }}>
          <div
            className="eyebrow"
            style={{
              fontSize: 11,
              letterSpacing: "0.12em",
              textTransform: "uppercase",
              color: "#60a5fa",
              fontWeight: 600,
              marginBottom: 6,
            }}
          >
            CODERANK ACCESS
          </div>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>Sign in to CodeRank</h1>
          <p style={{ margin: "6px 0 0", fontSize: 13, color: "#94a3b8" }}>
            Continue with Google or verify your email with a one-time code.
          </p>
        </div>

        <button
          type="button"
          className="btn secondary"
          disabled={loading !== null}
          onClick={handleGoogleSignIn}
          style={{
            width: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 10,
            padding: "11px 14px",
            borderRadius: 10,
            fontWeight: 600,
            cursor: loading !== null ? "not-allowed" : "pointer",
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#EA4335"
              d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.4 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12S6.8 21.5 12 21.5c6.9 0 9.1-4.8 9.1-7.3 0-.5-.1-.9-.1-1.3H12z"
            />
          </svg>
          {loading === "google" ? "Redirecting to Google..." : "Continue with Google"}
        </button>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            margin: "20px 0",
            color: "#64748b",
            fontSize: 12,
          }}
        >
          <div style={{ flex: 1, height: 1, background: "rgba(148, 163, 184, 0.2)" }} />
          <span>or sign in with Email OTP</span>
          <div style={{ flex: 1, height: 1, background: "rgba(148, 163, 184, 0.2)" }} />
        </div>

        {step === "email" ? (
          <form onSubmit={handleSendOtp} style={{ display: "grid", gap: 14 }}>
            <div className="field" style={{ display: "grid", gap: 6 }}>
              <label htmlFor="email-input" style={{ fontSize: 13, fontWeight: 500 }}>
                Email address
              </label>
              <input
                id="email-input"
                type="email"
                required
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: 10,
                  background: "#080d18",
                  border: "1px solid rgba(148, 163, 184, 0.25)",
                  color: "#e6edf7",
                  fontSize: 14,
                  boxSizing: "border-box",
                }}
              />
            </div>

            <button
              type="submit"
              className="btn"
              disabled={loading !== null}
              style={{ width: "100%", padding: "11px 14px", borderRadius: 10, fontWeight: 600 }}
            >
              {loading === "send" ? "Sending code..." : "Send OTP code"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} style={{ display: "grid", gap: 14 }}>
            <div className="field" style={{ display: "grid", gap: 6 }}>
              <label htmlFor="otp-input" style={{ fontSize: 13, fontWeight: 500 }}>
                6-digit verification code
              </label>
              <input
                id="otp-input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={8}
                required
                placeholder="123456"
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/[^0-9]/g, ""))}
                style={{
                  width: "100%",
                  padding: "11px 12px",
                  borderRadius: 10,
                  background: "#080d18",
                  border: "1px solid rgba(148, 163, 184, 0.25)",
                  color: "#e6edf7",
                  fontSize: 18,
                  letterSpacing: "0.28em",
                  textAlign: "center",
                  boxSizing: "border-box",
                }}
              />
            </div>

            <button
              type="submit"
              className="btn"
              disabled={loading !== null}
              style={{ width: "100%", padding: "11px 14px", borderRadius: 10, fontWeight: 600 }}
            >
              {loading === "verify" ? "Verifying..." : "Verify & Sign In"}
            </button>

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                fontSize: 12,
                marginTop: 2,
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setStep("email");
                  setOtp("");
                  setErrorMsg(null);
                  setInfoMsg(null);
                }}
                style={{
                  background: "none",
                  border: "none",
                  color: "#94a3b8",
                  cursor: "pointer",
                  padding: 0,
                  textDecoration: "underline",
                }}
              >
                Change email
              </button>

              <button
                type="button"
                disabled={cooldown > 0 || loading !== null}
                onClick={() => handleSendOtp()}
                style={{
                  background: "none",
                  border: "none",
                  color: cooldown > 0 ? "#64748b" : "#60a5fa",
                  cursor: cooldown > 0 ? "not-allowed" : "pointer",
                  padding: 0,
                  fontWeight: 500,
                }}
              >
                {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
              </button>
            </div>
          </form>
        )}

        {infoMsg && (
          <div
            style={{
              marginTop: 14,
              padding: "10px 12px",
              borderRadius: 8,
              background: "rgba(59, 130, 246, 0.12)",
              border: "1px solid rgba(59, 130, 246, 0.35)",
              color: "#93c5fd",
              fontSize: 13,
            }}
          >
            {infoMsg}
          </div>
        )}

        {errorMsg && (
          <div
            style={{
              marginTop: 14,
              padding: "10px 12px",
              borderRadius: 8,
              background: "rgba(244, 63, 94, 0.12)",
              border: "1px solid rgba(244, 63, 94, 0.35)",
              color: "#fda4af",
              fontSize: 13,
            }}
          >
            {errorMsg}
          </div>
        )}
      </div>
    </main>
  );
}
