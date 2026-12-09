import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, verifySession } from "../../lib/server/session";
import { commercePreferenceExample, commercePreferenceFields, isCommercePreference, profilePreferenceLabel } from "../../lib/server/user-profile";
import { loadStoredUserProfile } from "../../lib/supabase";
import ProfileEditor from "./profile-editor";

export const metadata = { title: "Mój profil | Mój chatbot" };

export default async function ProfilePage() {
  if (!verifySession((await cookies()).get(SESSION_COOKIE)?.value)) redirect("/");

  const profile = await loadStoredUserProfile().catch(() => undefined);
  const savedPreferences = profile?.preferences;
  const values = new Map(savedPreferences && typeof savedPreferences === "object" && !Array.isArray(savedPreferences)
    ? Object.entries(savedPreferences) : []);
  const keys = new Set([...commercePreferenceFields, ...values.keys()]);
  const preferences = [...keys].map((key) => {
    const value = values.get(key);
    const label = profilePreferenceLabel(key) || "Preferencja bez nazwy";
    return {
      key,
      label: label.charAt(0).toLocaleUpperCase("pl-PL") + label.slice(1),
      value: typeof value === "string" ? value : JSON.stringify(value) ?? "",
      stored: values.has(key),
      placeholder: isCommercePreference(key) ? `Np. ${commercePreferenceExample(key)}` : undefined,
    };
  });

  return (
    <main className="workspace profile-workspace">
      <header className="chat-header history-header">
        <div className="brand">
          <span className="chat-mark" aria-hidden="true" />
          <h1>Mój profil</h1>
        </div>
        <Link className="workspace-link" href="/" prefetch={false}>Wróć do czatu</Link>
      </header>
      {profile === undefined
        ? <p className="error" role="alert">Nie udało się wczytać profilu. Odśwież stronę, aby spróbować ponownie.</p>
        : <ProfileEditor name={profile?.name ?? ""} preferences={preferences} />}
    </main>
  );
}
