"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { AuthError } from "@supabase/supabase-js";
import { browserAuth } from "../../lib/auth/browser.ts";
import WorkspaceHeader from "../workspace-header";

const labels = { login: "Zaloguj się", signup: "Załóż konto" };
const unavailable = "Logowanie jest teraz niedostępne. Spróbuj ponownie później.";
type Mode = keyof typeof labels;
type LoginError = { field?: "email" | "password"; message: string };

function loginError(error: AuthError): LoginError {
  switch (error.code) {
    case "invalid_credentials": return { message: "Nieprawidłowy adres e-mail lub hasło." };
    case "email_exists":
    case "user_already_exists": return { field: "email", message: "Masz już konto z tym adresem. Zaloguj się." };
    case "weak_password": return { field: "password", message: "Wybierz silniejsze hasło. Użyj co najmniej 8 znaków." };
    case "email_not_confirmed": return { field: "email", message: "Najpierw potwierdź adres e-mail." };
    case "email_address_invalid": return { field: "email", message: "Wpisz poprawny adres e-mail." };
    case "signup_disabled": return { message: "Rejestracja jest obecnie wyłączona." };
    default: return { message: error.status === 429
      ? "Za dużo prób. Spróbuj ponownie za chwilę."
      : "Nie udało się wykonać tej operacji. Spróbuj ponownie." };
  }
}

export default function LoginForm({ initialMode, configurationError, confirmationFailed, googleError, destination }: {
  initialMode: Mode;
  configurationError: string;
  confirmationFailed: boolean;
  googleError: string;
  destination: string;
}) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState<LoginError | null>(googleError ? { message: googleError } : confirmationFailed
    ? { message: "Nie udało się potwierdzić adresu. Otwórz aktualny link w przeglądarce użytej do rejestracji." } : null);
  const [notice, setNotice] = useState("");
  const feedback = useRef<HTMLParagraphElement>(null);
  const formError = configurationError ? unavailable : error?.field ? undefined : error?.message;

  useEffect(() => {
    if (error?.field) document.getElementById(error.field)?.focus();
    feedback.current?.scrollIntoView({ block: "nearest" });
  }, [error, notice]);

  function selectMode(next: Mode) {
    if (next === mode) return;
    setMode(next);
    setPassword("");
    setError(null);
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
    setError(null);
    setNotice("");
    const emailField = event.currentTarget.elements.namedItem("email");
    if (emailField instanceof HTMLInputElement && !emailField.validity.valid) {
      setError({ field: "email", message: email.trim() ? "Wpisz poprawny adres e-mail." : "Wpisz adres e-mail." });
      return;
    }
    if (password.length < 8) {
      setError({ field: "password", message: password ? "Użyj co najmniej 8 znaków." : "Wpisz hasło." });
      return;
    }
    const client = browserAuth();
    if (!client) {
      setError({ message: unavailable });
      return;
    }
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
        setError(loginError(authError));
      } else if (data.session) {
        window.location.replace(destination);
        leaving = true;
      } else if (mode === "signup") {
        setNotice("Sprawdź pocztę i potwierdź adres e-mail, aby przejść do czatu. Jeśli masz już konto, zaloguj się.");
      } else {
        setError({ message: "Nie udało się zalogować. Spróbuj ponownie." });
      }
    } catch {
      setError({ message: "Nie udało się połączyć. Spróbuj ponownie." });
    } finally {
      if (!leaving) {
        submitting.current = false;
        setPending(false);
      }
    }
  }

  return (
    <main className="access">
      <WorkspaceHeader hideChatLink />
      <section className="login">
        <h1>{mode === "signup" ? "Załóż konto" : "Witaj ponownie"}</h1>
        <p>{mode === "signup" ? "Zacznij pierwszą rozmowę z Bogusiem." : "Zaloguj się, by wrócić do rozmów z Bogusiem."}</p>
        <div className="mode-switch auth-tabs" role="tablist" aria-label="Dostęp do konta">
          {(Object.keys(labels) as Mode[]).map((tab) => (
            <button key={tab} type="button" id={`auth-tab-${tab}`} role="tab" aria-selected={mode === tab}
              aria-controls="auth-panel" tabIndex={mode === tab ? 0 : -1} disabled={pending}
              className={mode === tab ? "" : "secondary"} onClick={() => selectMode(tab)} onKeyDown={navigateTabs}>
              {labels[tab]}
            </button>
          ))}
        </div>
        <div role="tabpanel" id="auth-panel" aria-labelledby={`auth-tab-${mode}`}>
          {formError && <p ref={feedback} className="error" role="alert">{formError}</p>}
          {notice && <p ref={feedback} className="status" role="status">{notice}</p>}
          <form className="login-form login-fields" method="post" aria-busy={pending} noValidate onSubmit={submit}>
            <label htmlFor="email">Adres e-mail</label>
            <input id="email" placeholder="np. anna@sklep.pl" name="email" type="email" autoComplete="username" maxLength={254}
              aria-invalid={error?.field === "email"} aria-describedby={error?.field === "email" ? "email-error" : undefined}
              value={email} onChange={(event) => {
                setEmail(event.target.value);
                if (error?.field === "email") setError(null);
              }} disabled={pending || !!configurationError} required />
            {error?.field === "email" && <p ref={feedback} className="error" role="alert" id="email-error">{error.message}</p>}
            <label htmlFor="password">Hasło <span className="field-note">min. 8 znaków</span></label>
            <input id="password" name="password" type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"}
              aria-invalid={error?.field === "password"} aria-describedby={error?.field === "password" ? "password-error" : undefined}
              minLength={8} maxLength={1024} value={password} onChange={(event) => {
                setPassword(event.target.value);
                if (error?.field === "password") setError(null);
              }}
              disabled={pending || !!configurationError} required />
            {error?.field === "password" && <p ref={feedback} className="error" role="alert" id="password-error">{error.message}</p>}
            <button type="submit" disabled={pending || !!configurationError}>
              {pending ? (mode === "signup" ? "Zakładam konto…" : "Loguję…") : labels[mode]}
            </button>
          </form>
          <form action="/auth/google" method="post" className="google-login">
            <input type="hidden" name="next" value={destination} />
            <button type="submit" className="secondary" disabled={pending || !!configurationError}>
              {mode === "signup" ? "Kontynuuj z Google" : "Zaloguj przez Google"}
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
