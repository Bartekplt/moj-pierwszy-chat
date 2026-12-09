import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { chatIdPattern, conversationHref } from "../lib/chat";
import { AUTH_CONFIGURATION_ERROR, isAuthConfigured, SESSION_COOKIE, verifySession } from "../lib/server/session.ts";
import { loadConversation, loadUserProfile } from "../lib/supabase";
import Chat from "./chat";
import Login from "./login";

export default async function Home({ searchParams }: PageProps<"/">) {
  const cookieStore = await cookies();
  if (!isAuthConfigured()) return <Login configurationError={AUTH_CONFIGURATION_ERROR} />;
  if (!verifySession(cookieStore.get(SESSION_COOKIE)?.value)) return <Login />;
  const params = await searchParams;
  if (params.new === "1") redirect(conversationHref(randomUUID()));
  if (params.conversation !== undefined &&
      (typeof params.conversation !== "string" || !chatIdPattern.test(params.conversation))) redirect("/history");
  const requestedId = params.conversation;
  const emptyId = requestedId ?? randomUUID();
  const [conversation, profile] = await Promise.all([
    loadConversation(requestedId).catch(() => undefined),
    loadUserProfile().catch(() => null),
  ]);
  const id = conversation?.id ?? emptyId;
  return <Chat key={id} initialConversationId={id} initialMessages={conversation?.messages ?? []}
    initialConversationExists={Boolean(conversation)} historyUnavailable={conversation === undefined}
    initialProfileName={profile?.name ?? null} />;
}
