export function authConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  return url && key ? { url, key } : null;
}

export const authCookieOptions = {
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
} as const;
