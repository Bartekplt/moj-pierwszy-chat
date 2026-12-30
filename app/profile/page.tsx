import WorkspaceHeader from "../workspace-header";
import { requirePageSession } from "../../lib/server/page-auth.ts";
import { commercePreferenceExample, commercePreferenceFields, isCommercePreference, profilePreferenceLabel } from "../../lib/server/user-profile";
import { loadStoredUserProfile } from "../../lib/supabase";
import ProfileEditor from "./profile-editor";

export const dynamic = "force-dynamic";

export const metadata = { title: "Mój profil | Boguś" };

export default async function ProfilePage() {
  const { client } = await requirePageSession("/profile");

  const profile = await loadStoredUserProfile(client).catch(() => undefined);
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
      <WorkspaceHeader />
      <div className="workspace-title">
        <div><h1>Mój profil</h1><p>Zmień wybrane pole i kliknij „Zapisz”.</p></div>
      </div>
      {profile === undefined
        ? <p className="error" role="alert">Nie udało się wczytać profilu. Odśwież stronę, aby spróbować ponownie.</p>
        : <ProfileEditor name={profile?.name ?? ""} preferences={preferences} />}
    </main>
  );
}
