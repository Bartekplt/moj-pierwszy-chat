"use client";

import { useRef, useState, type FormEvent } from "react";
import { onboardingAnswerLimit, onboardingIntro, onboardingQuestions } from "../lib/profile-onboarding.ts";

export type OnboardingResult = "saved" | "already-complete";

export default function ProfileOnboarding({ onComplete }: { onComplete: (result: OnboardingResult) => void }) {
  const submitting = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const form = new FormData(event.currentTarget);
    const answers = Object.fromEntries(onboardingQuestions.map(({ key }) => [key, String(form.get(key) ?? "").trim()]));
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

  return (
    <div className="conversation-empty profile-onboarding">
      <span className="chat-mark" aria-hidden="true" />
      <h2>Cześć!</h2>
      <p>{onboardingIntro}</p>
      <form onSubmit={submit} aria-busy={pending}>
        {onboardingQuestions.map(({ key, question, example }) => (
          <div key={key}>
            <label htmlFor={`onboarding-${key}`}>{question}</label>
            <input id={`onboarding-${key}`} name={key} placeholder={example} maxLength={onboardingAnswerLimit}
              disabled={pending} required />
          </div>
        ))}
        <button type="submit" disabled={pending}>{pending ? "Zapisuję…" : "Zapisz odpowiedzi"}</button>
        {error && <div className="error" role="alert">{error}</div>}
      </form>
    </div>
  );
}
