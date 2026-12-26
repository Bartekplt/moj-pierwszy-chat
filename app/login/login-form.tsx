"use client";

import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { AuthError } from "@supabase/supabase-js";
import { browserAuth } from "../../lib/auth/browser.ts";
import ThemeSwitch from "../theme-switch";

const labels = { login: "Zaloguj się", signup: "Załóż konto" };
type Mode = keyof typeof labels;

function errorMessage(error: AuthError) {
  switch (error.code) {
    case "invalid_credentials": return "Nieprawidłowy adres e-mail lub hasło.";
    case "email_exists":
    case "user_already_exists": return "Konto z tym adresem e-mail już istnieje.";
    case "weak_password": return "Hasło jest za krótkie lub za słabe. Użyj co najmniej 8 znaków.";
    case "email_not_confirmed": return "Najpierw potwierdź adres e-mail.";
    case "email_address_invalid": return "Wpisz poprawny adres e-mail.";
    case "signup_disabled": return "Rejestracja jest obecnie wyłączona.";
    default: return error.status === 429
      ? "Za dużo prób. Spróbuj ponownie za chwilę."
      : "Nie udało się wykonać tej operacji. Spróbuj ponownie.";
  }
}

export default function LoginForm({ configurationError, confirmationFailed, googleError, destination }: {
  configurationError: string;
  confirmationFailed: boolean;
  googleError: string;
  destination: string;
}) {
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState(googleError || (confirmationFailed
    ? "Nie udało się potwierdzić adresu e-mail. Sprawdź, czy link jest aktualny i otwórz go w przeglądarce użytej do rejestracji." : ""));
  const [notice, setNotice] = useState("");

  function selectMode(next: Mode) {
    setMode(next);
    setPassword("");
    setError("");
    setNotice("");
  }

  function navigateTabs(event: KeyboardEvent<HTMLButtonElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? "login" : event.key === "End" ? "signup" : mode === "login" ? "signup" : "login";
    selectMode(next);
    document.getElementById(`auth-tab-${next}`)?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || configurationError) return;
    setError("");
    setNotice("");
    if (password.length < 8) {
      setError("Hasło musi mieć co najmniej 8 znaków.");
      return;
    }
    const emailField = event.currentTarget.elements.namedItem("email");
    if (emailField instanceof HTMLInputElement && !emailField.validity.valid) {
      setError("Wpisz poprawny adres e-mail.");
      return;
    }
    const client = browserAuth();
    if (!client) return;
    const credentials = { email: email.trim(), password };
    submitting.current = true;
    setPending(true);
    let leaving = false;
    try {
      const confirmationUrl = new URL("/login/confirm", window.location.origin);
      if (destination !== "/") confirmationUrl.searchParams.set("next", destination);
      const { data, error: authError } = mode === "login"
        ? await client.auth.signInWithPassword(credentials)
        : await client.auth.signUp({
          ...credentials,
          options: { emailRedirectTo: confirmationUrl.href },
        });
      setPassword("");
      if (authError) {
        setError(errorMessage(authError));
      } else if (data.session) {
        window.location.replace(destination);
        leaving = true;
      } else if (mode === "signup") {
        setNotice("Sprawdź pocztę i potwierdź adres e-mail, aby przejść do czatu. Jeśli masz już konto, zaloguj się.");
      } else {
        setError("Nie udało się rozpocząć sesji. Spróbuj ponownie.");
      }
    } catch {
      setError("Nie udało się połączyć. Spróbuj ponownie.");
    } finally {
      if (!leaving) {
        submitting.current = false;
        setPending(false);
      }
    }
  }

  return (
    <main className="login">
      <header className="login-header">
        <div className="brand">
          <span className="chat-mark" aria-hidden="true" />
          <div>
            <h1>Mój chatbot</h1>
            <p>Asystent do codziennej pracy w e-commerce.</p>
          </div>
        </div>
        <ThemeSwitch />
      </header>
      <div className="mode-switch auth-tabs" role="tablist" aria-label="Dostęp do konta">
        {(Object.keys(labels) as Mode[]).map((tab) => (
          <button key={tab} type="button" id={`auth-tab-${tab}`} role="tab" aria-selected={mode === tab}
            aria-controls="auth-panel" tabIndex={mode === tab ? 0 : -1} disabled={pending}
            className={mode === tab ? "" : "secondary"} onClick={() => selectMode(tab)} onKeyDown={navigateTabs}>
            {labels[tab]}
          </button>
        ))}
      </div>
      <form className="login-form" aria-busy={pending} noValidate onSubmit={submit} role="tabpanel" id="auth-panel" aria-labelledby={`auth-tab-${mode}`}>
        <div className="login-fields">
          <label htmlFor="email">Adres e-mail</label>
          <input id="email" name="email" type="email" autoComplete="username" maxLength={254}
            value={email} onChange={(event) => setEmail(event.target.value)} disabled={pending || !!configurationError} required />
          <label htmlFor="password">Hasło</label>
          <input id="password" name="password" type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"}
            minLength={8} maxLength={1024} value={password} onChange={(event) => setPassword(event.target.value)}
            disabled={pending || !!configurationError} required />
          <button type="submit" disabled={pending || !email.trim() || !!configurationError}>
            {pending ? "Chwileczkę…" : labels[mode]}
          </button>
        </div>
      </form>
      {mode === "login" && <form action="/auth/google" method="post" className="google-login">
        <input type="hidden" name="next" value={destination} />
        <button type="submit" className="secondary" disabled={pending || !!configurationError}>
          Zaloguj przez Google
        </button>
      </form>}
      {(configurationError || error) && <p className="error" role="alert">{configurationError || error}</p>}
      {notice && <p className="status" role="status">{notice}</p>}
    </main>
  );
}
