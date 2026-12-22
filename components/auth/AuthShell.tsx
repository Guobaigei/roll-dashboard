import Link from "next/link";
import type { ReactNode } from "react";

import { InteractiveGridBackground } from "@/components/ui/InteractiveGridBackground";

type AuthShellMode = "login" | "register" | "authorize" | "setup";

type AuthShellProps = {
  children: ReactNode;
  eyebrow: string;
  title: string;
  copy: string;
  mode: AuthShellMode;
};

const modeMeta: Record<
  AuthShellMode,
  { label: string; command: string; metrics: readonly string[] }
> = {
  login: {
    label: "ROLL_IDENTITY_GATE",
    command: "roll login",
    metrics: ["PHONE_OR_EMAIL", "ARGON2_VERIFY", "DEVICE_SESSION"],
  },
  register: {
    label: "INVITE_ONLY_SETUP",
    command: "roll register --invite ROLL-XXXX",
    metrics: ["INVITE_REQUIRED", "PHONE_PRIMARY", "IDENTITY_ROOT"],
  },
  authorize: {
    label: "OAUTH2_PKCE_GRANT",
    command: "roll login --pkce S256",
    metrics: ["LOOPBACK_ONLY", "SHORT_LIVED_JWT", "SINGLE_DEVICE"],
  },
  setup: {
    label: "ACCOUNT_ACTIVATION",
    command: "roll account activate",
    metrics: ["ONE_TIME_TOKEN", "ARGON2_HASH", "PHONE_BINDING"],
  },
};

export function AuthShell({ children, eyebrow, title, copy, mode }: AuthShellProps) {
  const meta = modeMeta[mode];

  return (
    <main className="auth-main">
      <InteractiveGridBackground />
      <section className="auth-shell" aria-labelledby="auth-title">
        <div className="auth-copy-panel">
          <Link className="auth-brand" href="/" aria-label="返回 Roll 首页">
            <span className="brand-mark">R</span>
            <span>Roll Agent</span>
          </Link>

          <div className="auth-copy-content">
            <p className="eyebrow">{eyebrow}</p>
            <h1 id="auth-title">{title}</h1>
            <p>{copy}</p>
          </div>

          <div className="auth-terminal-card" aria-hidden="true">
            <div className="terminal-header">
              <div className="terminal-dots">
                <span className="dot dot-red" />
                <span className="dot dot-yellow" />
                <span className="dot dot-green" />
              </div>
              <span className="terminal-title">{meta.label}</span>
              <span className="terminal-badge">SECURE</span>
            </div>
            <div className="auth-terminal-body">
              <div>
                <span className="prompt">$</span>
                <code>{meta.command}</code>
              </div>
              {meta.metrics.map((metric) => (
                <div key={metric}>
                  <span className="auth-signal" />
                  <code>{metric}</code>
                  <strong>PASS</strong>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="auth-form-panel">{children}</div>
      </section>
    </main>
  );
}
