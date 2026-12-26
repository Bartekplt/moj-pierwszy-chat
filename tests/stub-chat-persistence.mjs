import { registerHooks } from "node:module";

export function stubChatPersistence(test) {
  const hook = registerHooks({ resolve(specifier, context, next) {
    return specifier.endsWith("/lib/supabase.ts")
      ? { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent("export async function prepareChatConversation() { return { id: 1, title: null }; } export async function saveChatTurn() {} export async function loadUserProfile() { return null; }")}` }
      : next(specifier, context);
  } });
  test.after(() => hook.deregister());
}
