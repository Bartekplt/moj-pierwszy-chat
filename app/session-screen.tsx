"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { isProtectedPage } from "../lib/auth/return-path.ts";

const logoutEvent = "laba:signed-out";

function hideProtectedScreen() {
  document.documentElement.dataset.protectedScreenHidden = "true";
}

export function leaveProtectedScreen() {
  hideProtectedScreen();
  try {
    localStorage.setItem(logoutEvent, crypto.randomUUID());
    localStorage.removeItem(logoutEvent);
  } catch {
    // Nawigacja działa także wtedy, gdy przeglądarka blokuje pamięć lokalną.
  }
  window.location.replace("/login");
}

export default function SessionScreen() {
  const pathname = usePathname();

  useEffect(() => {
    if (!isProtectedPage(pathname)) return;

    function revalidateRestoredScreen(event: PageTransitionEvent) {
      if (!event.persisted) return;
      hideProtectedScreen();
      window.location.reload();
    }

    function signOutOtherTabs(event: StorageEvent) {
      if (event.key !== logoutEvent || !event.newValue) return;
      hideProtectedScreen();
      window.location.replace("/login");
    }

    window.addEventListener("pagehide", hideProtectedScreen);
    window.addEventListener("pageshow", revalidateRestoredScreen);
    window.addEventListener("storage", signOutOtherTabs);
    return () => {
      window.removeEventListener("pagehide", hideProtectedScreen);
      window.removeEventListener("pageshow", revalidateRestoredScreen);
      window.removeEventListener("storage", signOutOtherTabs);
    };
  }, [pathname]);

  return null;
}
