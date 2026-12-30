import type { Metadata } from "next";
import localFont from "next/font/local";
import SessionScreen from "./session-screen";
import { initializeTheme } from "./theme";
import brand from "./brand.module.css";
import "./globals.css";

const dmSans = localFont({
  src: "./fonts/dm-sans.woff2",
  weight: "100 1000",
  display: "swap",
  variable: "--font-dm-sans",
});

const title = "Boguś | Zajmij się strategią, resztę zrobię ja";
const description = "Boguś pomaga prowadzić sklep internetowy. Tworzy opisy i grafiki produktów, przygotowuje odpowiedzi dla klientów i porównuje oferty konkurencji.";

function siteUrl() {
  const address = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (address) {
    const url = URL.parse(address.includes("://") ? address : "https://" + address);
    if (url && ["http:", "https:"].includes(url.protocol) && !url.username && !url.password) {
      return new URL(url.origin);
    }
  }
  return new URL("http://localhost:" + (process.env.PORT || "3000"));
}

export const metadata: Metadata = {
  metadataBase: siteUrl(),
  title,
  description,
  openGraph: { type: "website", siteName: "Boguś", locale: "pl_PL", title, description },
  twitter: { card: "summary_large_image", title, description },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pl" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: initializeTheme }} />
      </head>
      <body className={`${dmSans.variable} ${brand.palette}`}>
        <SessionScreen />
        {children}
      </body>
    </html>
  );
}
