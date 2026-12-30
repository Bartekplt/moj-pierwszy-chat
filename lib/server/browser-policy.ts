import { createHash } from "node:crypto";
import { initializeTheme } from "../../app/theme.ts";

// Stały skrypt ustawiający motyw działa przed uruchomieniem Reacta.
const themeHash = createHash("sha256").update(initializeTheme).digest("base64");

export function browserPolicy(nonce?: string) {
  const directives = [
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "frame-src 'none'",
    "script-src-attr 'none'",
    "img-src 'self' data: blob: https://*.googleusercontent.com",
    "font-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
  ];
  // Next odczytuje pierwszą dyrektywę zaczynającą się od script-src.
  // Strony statyczne, w tym /rolka, nie otrzymują nonce z bieżącego żądania.
  if (nonce) directives.unshift(`script-src 'self' 'nonce-${nonce}' 'sha256-${themeHash}'`);
  if (process.env.NODE_ENV === "production") {
    const url = URL.parse(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "");
    const auth = url && ["https:", "http:"].includes(url.protocol) ? " " + url.origin : "";
    directives.push(`connect-src 'self'${auth}`);
    // Po wysłaniu formularza logowania następują przekierowania przez Supabase i Google.
    directives.push(`form-action 'self'${auth} https://accounts.google.com`);
  }
  return directives.join("; ");
}
