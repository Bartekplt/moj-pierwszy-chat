"use client";

import Mark from "./brand-mark";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { onboardingIntro, onboardingQuestions, profileAnswerError } from "../lib/profile-onboarding.ts";

export type OnboardingResult = "saved" | "already-complete" | "skipped" | "returning";

export default function ProfileOnboarding({ storageKey, onComplete }: {
  storageKey: string;
  onComplete: (result: OnboardingResult) => void;
}) {
  const submitting = useRef(false);
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const fieldErrors = Object.fromEntries(onboardingQuestions.map(({ key }) => [key, profileAnswerError(drafts[key] ?? "", key)]));
  const invalid = Object.values(fieldErrors).some(Boolean);

  useEffect(() => {
    try {
      if (localStorage.getItem(storageKey) === "1") {
        onComplete("returning");
        return;
      }
    } catch {
      // Formularz działa również przy zablokowanej pamięci przeglądarki.
    }
    setReady(true);
  }, [storageKey, onComplete]);

  function skip() {
    if (submitting.current) return;
    try {
      localStorage.setItem(storageKey, "1");
    } catch {
      // Pominięcie nadal działa do zamknięcia strony.
    }
    onComplete("skipped");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || invalid) return;
    const answers = Object.fromEntries(onboardingQuestions.map(({ key }) => [key, drafts[key]?.trim()]));
    if (Object.values(answers).some((value) => !value)) {
      setError("Odpowiedz na oba pytania.");
      return;
    }

    submitting.current = true;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(answers),
      });
      if (response.status === 401) {
        window.location.replace("/login");
      } else if (response.status === 409) {
        onComplete("already-complete");
      } else if (response.ok) {
        onComplete("saved");
      } else {
        const body = await response.json().catch(() => null);
        setError(body?.error || "Nie udało się zapisać odpowiedzi. Spróbuj ponownie.");
      }
    } catch {
      setError("Nie udało się zapisać odpowiedzi. Spróbuj ponownie.");
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  if (!ready) return <p className="status" role="status">Otwieram czat…</p>;

  return (
    <div className="conversation-empty profile-onboarding">
      <Mark />
      <h2>Opowiedz mi o sklepie</h2>
      <p>{onboardingIntro}</p>
      <form onSubmit={submit} aria-busy={pending}>
        {onboardingQuestions.map(({ key, question, example }) => (
          <div key={key}>
            <label htmlFor={`onboarding-${key}`}>{question}</label>
            <input id={`onboarding-${key}`} name={key} placeholder={example} value={drafts[key] ?? ""}
              aria-invalid={Boolean(fieldErrors[key])} aria-describedby={fieldErrors[key] ? `onboarding-${key}-error` : undefined}
              disabled={pending} required onChange={event => {
                setDrafts({ ...drafts, [key]: event.target.value });
                setError("");
              }} />
            {fieldErrors[key] && <div className="error" id={`onboarding-${key}-error`} role="alert">{fieldErrors[key]}</div>}
          </div>
        ))}
        <div className="onboarding-actions">
          <button type="submit" disabled={pending || invalid}>{pending ? "Zapisuję…" : "Zapisz i przejdź do czatu"}</button>
          <button type="button" className="secondary" disabled={pending} onClick={skip}>Pomiń</button>
        </div>
        {error && <div className="error" role="alert">{error}</div>}
      </form>
    </div>
  );
}
