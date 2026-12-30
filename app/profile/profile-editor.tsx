"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type FormEvent } from "react";
import { profileAnswerError } from "../../lib/profile-onboarding.ts";
import type { ProfileEdit } from "../../lib/server/user-profile";

type Preference = { key: string; label: string; value: string; stored: boolean; placeholder?: string };
type Feedback = { row: string; text: string; error?: boolean; invalid?: boolean };

function withoutDraft(drafts: Record<string, string>, row: string) {
  const next = { ...drafts };
  delete next[row];
  return next;
}

export default function ProfileEditor({ name, preferences }: { name: string; preferences: Preference[] }) {
  const router = useRouter();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<Feedback>();
  const [saving, setSaving] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const submitting = useRef(false);
  const pending = saving || refreshing;
  const hasSaved = !!name || preferences.some(({ stored }) => stored);

  async function submit(row: string, edit: ProfileEdit | null) {
    if (pending || submitting.current) return;
    submitting.current = true;
    setSaving(true);
    setFeedback({ row, text: edit?.value ? "Zapisuję…" : "Usuwam…" });
    const failure = edit ? "Nie udało się zmienić profilu. Spróbuj ponownie." : "Nie udało się wyczyścić profilu. Spróbuj ponownie.";
    try {
      const response = await fetch("/api/profile", edit ? {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(edit),
      } : { method: "DELETE" });
      if (response.status === 401) {
        window.location.replace("/");
        return;
      }
      if (!response.ok) {
        const invalid = response.status === 422;
        const text = invalid ? "Wpisz krótką odpowiedź bez poufnych danych."
          : response.status === 409 ? "Profil się zmienił. Odśwież stronę i spróbuj ponownie." : failure;
        setFeedback({ row, text, error: true, invalid });
        return;
      }
      startTransition(() => {
        router.refresh();
        setDrafts(previous => edit ? withoutDraft(previous, row) : {});
        setFeedback({ row, text: !edit ? "Wyczyszczono profil." : edit.value === null ? "Usunięto z profilu." : "Zapisano." });
      });
    } catch {
      setFeedback({ row, text: failure, error: true });
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  function message(row: string, id?: string) {
    if (feedback?.row !== row) return null;
    return <p id={id} className={feedback.error ? "error" : "status"} role={feedback.error ? "alert" : "status"}>
      {feedback.text}
    </p>;
  }

  function field(preference?: Preference, index = 0) {
    const row = preference ? `preference:${preference.key}` : "name";
    const id = preference ? `profile-pref-${index}` : "profile-name";
    const label = preference?.label ?? "Imię";
    const stored = preference?.stored ?? !!name;
    const original = preference?.value ?? name;
    const value = drafts[row] ?? original;
    const changed = value !== original;
    const showSave = changed && Boolean(value.trim());
    const fieldError = changed ? profileAnswerError(value, preference?.key) : undefined;
    const canSave = showSave && !fieldError && !pending;
    const current = feedback?.row === row;

    function change(next: string) {
      setDrafts(previous => next === original ? withoutDraft(previous, row) : { ...previous, [row]: next });
      if (current) setFeedback(undefined);
    }

    function save(event: FormEvent<HTMLFormElement>) {
      event.preventDefault();
      if (!canSave) return;
      void submit(row, preference ? { field: "preference", key: preference.key, value } : { field: "name", value });
    }

    function remove() {
      const question = preference ? `Usunąć z profilu informację „${label}”?` : "Usunąć imię z profilu?";
      if (pending || !window.confirm(question)) return;
      void submit(row, preference ? { field: "preference", key: preference.key, value: null } : { field: "name", value: null });
    }

    return (
      <form className="profile-row" key={row} onSubmit={save} aria-busy={pending && current}>
        <div className="profile-heading">
          <label htmlFor={id}>{label}</label>
          {stored && !showSave && !fieldError && <button className="secondary profile-remove" type="button" disabled={pending}
            aria-label={`Usuń: ${label}`} onClick={remove}>Usuń</button>}
        </div>
        <input id={id} name="value" value={value} onChange={event => change(event.target.value)}
          aria-describedby={fieldError || current ? `${id}-feedback` : undefined}
          aria-invalid={Boolean(fieldError || (current && feedback.invalid))}
          placeholder={preference ? preference.placeholder : "Dodaj imię"}
          autoComplete={preference ? "off" : "given-name"} required disabled={pending} />
        {fieldError ? <p id={`${id}-feedback`} className="error" role="alert">{fieldError}</p> : message(row, `${id}-feedback`)}
        {changed && <div className="profile-actions">
          {showSave && <button type="submit" disabled={!canSave} aria-label={`Zapisz: ${label}`}>Zapisz</button>}
          <button type="button" className="secondary" disabled={pending} aria-label={`Cofnij zmianę: ${label}`}
            onClick={() => {
              change(original);
              document.getElementById(id)?.focus();
            }}>Cofnij</button>
        </div>}
      </form>
    );
  }

  const removedRow = feedback && feedback.row.startsWith("preference:") &&
    !preferences.some(item => feedback.row === `preference:${item.key}`) ? feedback.row : null;

  return (
    <section className="analysis-panel profile-panel" aria-label="Zapamiętane informacje">
      {field()}
      <h2>Preferencje</h2>
      {preferences.map(field)}
      {removedRow && message(removedRow)}
      {hasSaved && <div className="profile-clear">
        <button className="secondary" type="button" disabled={pending} onClick={() => {
          if (window.confirm("Wyczyścić cały profil? Usuniesz imię, wszystkie preferencje i niezapisane zmiany.")) void submit("clear", null);
        }}>Wyczyść profil</button>
      </div>}
      {message("clear")}
    </section>
  );
}
