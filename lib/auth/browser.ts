import { createBrowserClient } from "@supabase/ssr";
import { authConfig, authCookieOptions } from "./config.ts";

export function browserAuth() {
  const config = authConfig();
  return config && createBrowserClient(config.url, config.key, { cookieOptions: authCookieOptions });
}
