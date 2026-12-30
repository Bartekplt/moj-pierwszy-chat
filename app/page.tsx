import { canManageKnowledge } from "../lib/server/admin.ts";
import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { chatIdPattern } from "../lib/chat";
import { loadGoogleProfile } from "../lib/server/google-profile.ts";
import Landing from "./landing";
import { pageAuth } from "../lib/server/page-auth.ts";
import { isEmptyStoredProfile, sanitizeUserProfile } from "../lib/server/user-profile.ts";
import { loadConversation, loadStoredUserProfile } from "../lib/supabase";
import Chat from "./chat";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: PageProps<"/">) {
  const { client, session } = await pageAuth();
  if (!session || !client) return <Landing />;
  const params = await searchParams;
  const requestedId = params.conversation;
  if (requestedId !== undefined && (typeof requestedId !== "string" || !chatIdPattern.test(requestedId))) notFound();
  const draft = requestedId === undefined && params.new === "1";
  const conversation = draft ? null : await loadConversation(client, requestedId).catch(() => undefined);
  if (requestedId && conversation === null) notFound();

  const [storedProfile, googleProfile] = await Promise.all([
    loadStoredUserProfile(client).catch(() => undefined),
    loadGoogleProfile({ client, session }),
  ]);
  const profile = storedProfile ? sanitizeUserProfile(storedProfile.name, storedProfile.preferences) : null;
  const firstVisit = !draft && conversation === null && storedProfile !== undefined && isEmptyStoredProfile(storedProfile);
  const id = conversation?.id ?? requestedId ?? randomUUID();
  return <Chat key={`${session.userId}:${id}`} initialConversationId={id} initialMessages={conversation?.messages ?? []}
    initialConversationExists={Boolean(conversation)} historyUnavailable={conversation === undefined}
    initialConversationTitle={conversation?.title} initialProfileName={profile?.name ?? null}
    onboardingKey={firstVisit ? `bogus:profile-skipped:${session.userId}` : undefined}
    accountEmail={session.email} canManageKnowledge={canManageKnowledge(session)} googleProfile={googleProfile} />;
}
