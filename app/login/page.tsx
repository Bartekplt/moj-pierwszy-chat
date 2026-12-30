import { redirect } from "next/navigation";
import { safeReturnPath } from "../../lib/auth/return-path.ts";
import { authConfigurationError } from "../../lib/server/auth.ts";
import { pageAuth } from "../../lib/server/page-auth.ts";
import LoginForm from "./login-form";

export const metadata = { title: "Dostęp do konta | Boguś" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { configured, session } = await pageAuth();
  const { confirmation, google, next, mode } = await searchParams;
  const destination = safeReturnPath(next);
  if (session) redirect(destination);
  const googleError = google === "cancelled" ? "Logowanie przez Google zostało anulowane."
    : google === "failed" ? "Nie udało się zalogować przez Google. Spróbuj ponownie." : "";
  return <LoginForm initialMode={mode === "signup" ? "signup" : "login"} configurationError={configured ? "" : authConfigurationError}
    confirmationFailed={confirmation === "failed"} googleError={googleError} destination={destination} />;
}
