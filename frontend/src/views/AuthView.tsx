import { useState, useEffect, type FormEvent } from "react";
import {
  ShieldCheck,
  FileText,
  LockKeyhole,
  Eye,
  EyeOff,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
} from "lucide-react";
import {
  createAccount,
  login,
  resetPassword,
  type Session,
} from "../lib/serverAuth";
import { api } from "../lib/api";
export function PasswordField({
  label,
  value,
  onChange,
  autoComplete = "new-password",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete?: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <label className="auth-label">
      {label}
      <span className="password-wrap">
        <input
          aria-label={label}
          type={visible ? "text" : "password"}
          required
          maxLength={128}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
        />
        <button
          type="button"
          aria-label={visible ? "Hide password" : "Show password"}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </span>
    </label>
  );
}
export function RecoveryCode({
  code,
  onDone,
}: {
  code: string;
  onDone: () => void;
}) {
  return (
    <div className="recovery-box">
      <CheckCircle2 size={28} />
      <h2>Save your recovery code</h2>
      <p>
        This one-time code is needed to reset the local account password. Keep
        it privately; it cannot be retrieved later.
      </p>
      <code>{code}</code>
      <button className="df-button primary" onClick={onDone}>
        I have saved the code <ArrowRight size={16} />
      </button>
    </div>
  );
}
export function AuthView({
  onLogin,
  message,
}: {
  onLogin: (s: Session) => void;
  message?: string;
}) {
  const [mode, setMode] = useState<"login" | "setup" | "reset">("login");
  const [setupCode, setSetupCode] = useState("");
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    let alive = true;
    api<{ required: boolean }>("/auth/setup-status")
      .then((x) => {
        if (alive && x.required) setMode("setup");
      })
      .catch((e) => {
        if (alive) setError(String(e));
      })
      .finally(() => {
        if (alive) setChecking(false);
      });
    return () => {
      alive = false;
    };
  }, []);
  const [email, setEmail] = useState(""),
    [name, setName] = useState(""),
    [password, setPassword] = useState(""),
    [confirm, setConfirm] = useState(""),
    [code, setCode] = useState(""),
    [recovery, setRecovery] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const change = (next: typeof mode) => {
    setMode(next);
    setError("");
    setPassword("");
    setConfirm("");
    setCode("");
  };
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || checking) return;
    setError("");
    setBusy(true);
    try {
      if (mode === "login") onLogin(await login(email, password));
      else {
        if (password !== confirm) throw Error("Passwords do not match.");
        if (mode === "setup") {
          const result = await createAccount(
            { email, name, department: setupCode, password },
            true,
          );
          setRecovery(result.recoveryCode);
        } else setRecovery(await resetPassword(email, code, password));
        setPassword("");
        setConfirm("");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to continue.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-layout">
      <section className="auth-aside">
        <div className="auth-brand">
          <span className="brand-mark">
            <ShieldCheck size={24} />
          </span>
          <strong>
            MedAudit <em>AI</em>
          </strong>
        </div>
        <div className="auth-story">
          <div className="auth-art" aria-hidden="true">
            <div className="art-sheet">
              <FileText size={54} />
              <span />
              <span />
              <span />
            </div>
            <div className="art-check">
              <ShieldCheck size={42} />
            </div>
          </div>
          <h1>
            Clinical review,
            <br />
            with evidence.
          </h1>
          <p>
            One workspace for clinical documents, discrepancies and human review
            decisions.
          </p>
          <div className="auth-feature">
            <CheckCircle2 size={19} /> Case-based document review
          </div>
          <div className="auth-feature">
            <CheckCircle2 size={19} /> Traceable source evidence
          </div>
          <div className="auth-feature">
            <CheckCircle2 size={19} /> Reviewer-led decisions
          </div>
        </div>
        <footer>
          <LockKeyhole size={16} /> Local clinical document review
        </footer>
      </section>
      <section className="auth-main">
        <div className="auth-form-card">
          <div className="auth-mobile-brand">
            <ShieldCheck size={24} /> MedAudit AI
          </div>
          {recovery ? (
            <RecoveryCode
              code={recovery}
              onDone={() => {
                setRecovery("");
                change("login");
              }}
            />
          ) : (
            <>
              <span className="auth-kicker">
                {mode === "setup"
                  ? "Initial setup"
                  : mode === "reset"
                    ? "Account recovery"
                    : "Welcome back"}
              </span>
              <h2>
                {mode === "setup"
                  ? "Create administrator"
                  : mode === "reset"
                    ? "Reset your password"
                    : "Sign in to MedAudit AI"}
              </h2>
              <p>
                {mode === "setup"
                  ? "Create the first local administrator. Reviewer accounts are registered by an administrator."
                  : mode === "reset"
                    ? "Enter your registered email and saved recovery code. No email is sent. Reviewers who lose their code can request a reset from their administrator."
                    : "Enter your account credentials to open your workspace."}
              </p>
              {message && (
                <div className="auth-message" role="status">
                  {message}
                </div>
              )}
              <form onSubmit={submit} className="auth-form">
                {mode === "setup" && (
                  <label className="auth-label">
                    Server setup code
                    <input
                      type="password"
                      required
                      value={setupCode}
                      onChange={(e) => setSetupCode(e.target.value)}
                    />
                  </label>
                )}
                {mode === "setup" && (
                  <label className="auth-label">
                    Full name
                    <input
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      autoComplete="name"
                      maxLength={100}
                    />
                  </label>
                )}
                <label className="auth-label">
                  Email address
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="username"
                    placeholder="name@example.local"
                  />
                </label>
                {mode === "reset" && (
                  <label className="auth-label">
                    Recovery code
                    <input
                      required
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      autoComplete="off"
                    />
                  </label>
                )}
                <PasswordField
                  label={mode === "reset" ? "New password" : "Password"}
                  value={password}
                  onChange={setPassword}
                  autoComplete={
                    mode === "login" ? "current-password" : "new-password"
                  }
                />
                {mode !== "login" && (
                  <>
                    <PasswordField
                      label="Confirm password"
                      value={confirm}
                      onChange={setConfirm}
                    />
                    <small>
                      At least 12 characters. Keep your credentials private.
                    </small>
                  </>
                )}
                {mode === "login" && (
                  <button
                    type="button"
                    className="auth-link align-right"
                    onClick={() => change("reset")}
                  >
                    Forgot password?
                  </button>
                )}
                {error && (
                  <div className="auth-error" role="alert">
                    {error}
                  </div>
                )}
                <button
                  className="df-button primary auth-submit"
                  disabled={busy || checking}
                  type="submit"
                >
                  {checking
                    ? "Checking local server…"
                    : busy
                      ? "Please wait…"
                      : mode === "setup"
                        ? "Create administrator"
                        : mode === "reset"
                          ? "Reset password"
                          : "Sign in"}{" "}
                  <ArrowRight size={17} />
                </button>
              </form>
              {mode === "reset" && (
                <button className="auth-link" onClick={() => change("login")}>
                  <ArrowLeft size={16} /> Back to sign in
                </button>
              )}
              {mode === "login" && (
                <p className="auth-help">
                  Need an account? Contact your local administrator.
                </p>
              )}
            </>
          )}
          <div className="auth-disclaimer">
            <LockKeyhole size={17} />
            <span>
              Server-authenticated local accounts. Synthetic clinical records
              only.
            </span>
          </div>
        </div>
      </section>
    </main>
  );
}
