import { loginPath } from "./return-path.ts";

export const googleCallbackPath = "/auth/callback";
export const googleReturnCookie = "laba-google-return";

export function googleLoginErrorPath(destination: unknown, reason: "failed" | "cancelled") {
  const url = new URL(loginPath(destination), "https://app.invalid");
  url.searchParams.set("google", reason);
  return url.pathname + url.search;
}
