import type { AuthenticatedUser } from "./auth.ts";

function nonemptyText(value: unknown) {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  return text && text.length <= 160 ? text : undefined;
}

function googleAvatar(value: unknown) {
  if (typeof value !== "string" || value.length > 2000) return undefined;
  const url = URL.parse(value);
  if (!url || url.protocol !== "https:" || url.port || url.username || url.password) return undefined;
  if (!url.hostname.endsWith(".googleusercontent.com")) return undefined;
  return url.href;
}

export async function loadGoogleProfile({ client, session }: AuthenticatedUser) {
  if (!session.hasGoogleIdentity) return null;
  try {
    const { data, error } = await client.auth.getUser();
    if (error || data.user?.id !== session.userId) return null;
    const google = data.user.identities?.find((identity) => identity.provider === "google")?.identity_data;
    if (!google) return null;
    const name = nonemptyText(google.given_name) ?? nonemptyText(google.name) ?? nonemptyText(google.full_name);
    const avatar = googleAvatar(google.picture) ?? googleAvatar(google.avatar_url);
    return name || avatar ? { name, avatar } : null;
  } catch {
    return null;
  }
}
