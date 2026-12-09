"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import type { ProfileEdit } from "../../lib/server/user-profile";

type Preference = { key: string; label: string; value: string; stored: boolean; placeholder?: string };

export default function ProfileEditor({ name, preferences }: { name: string; preferences: Preference[] }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ text: string; error?: true }>();
  const pending = saving || refreshing;

  async function submit(edit: ProfileEdit | null) {
    if (pending) return;
    setSaving(true);
    setFeedback(undefined);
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
        const { error } = await response.json();
        setFeedback({ text: typeof error === "string" ? error : "Nie udało się zmienić profilu.", error: true });
        return;
      }
      setFeedback({ text: !edit ? "Wyczyszczono profil." : edit.value === null ? "Usunięto z profilu." : "Zapisano zmianę." });
      startTransition(() => router.refresh());
    } catch {
      setFeedback({ text: "Nie udało się zmienić profilu. Spróbuj ponownie.", error: true });
    } finally {
      setSaving(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>, preference?: Preference) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get("value");
    if (typeof value !== "string") return;
    void submit(preference ? { field: "preference", key: preference.key, value } : { field: "name", value });
  }

  function remove(preference?: Preference) {
    const question = preference ? `Usunąć z profilu fakt „${preference.label}”?` : "Usunąć imię z profilu?";
    if (pending || !window.confirm(question)) return;
    void submit(preference ? { field: "preference", key: preference.key, value: null } : { field: "name", value: null });
  }

  return (
    <section className="analysis-panel profile-panel" aria-label="Zapamiętane informacje" aria-busy={pending}>
      <form className="profile-row" onSubmit={save} key={name}>
        <label><span>Imię</span><input name="value" defaultValue={name} placeholder="Dodaj imię"
          maxLength={49} autoComplete="given-name" required disabled={pending} /></label>
        <div className="profile-actions">
          <button type="submit" disabled={pending}>Zapisz imię</button>
          {name && <button className="secondary" type="button" disabled={pending} onClick={() => remove()}>Usuń imię</button>}
        </div>
      </form>
      <h2>Preferencje</h2>
      {preferences.map((preference) => (
        <form className="profile-row" key={JSON.stringify([preference.key, preference.value])} onSubmit={(event) => save(event, preference)}>
          <label><span>{preference.label}</span><input name="value" defaultValue={preference.value} placeholder={preference.placeholder}
            maxLength={90} autoComplete="off" required disabled={pending} /></label>
          <div className="profile-actions">
            <button type="submit" disabled={pending} aria-label={`Zapisz: ${preference.label}`}>Zapisz</button>
            {preference.stored && <button className="secondary" type="button" disabled={pending} aria-label={`Usuń: ${preference.label}`}
              onClick={() => remove(preference)}>Usuń</button>}
          </div>
        </form>
      ))}
      <div className="profile-actions profile-clear">
        <button className="secondary" type="button" disabled={pending || (!name && !preferences.some(({ stored }) => stored))} onClick={() => {
          if (window.confirm("Wyczyścić cały profil? Imię i wszystkie preferencje zostaną usunięte z pamięci agenta.")) void submit(null);
        }}>Wyczyść profil</button>
      </div>
      {feedback && <p className={feedback.error ? "error" : "status"} role={feedback.error ? "alert" : "status"}>{feedback.text}</p>}
    </section>
  );
}
