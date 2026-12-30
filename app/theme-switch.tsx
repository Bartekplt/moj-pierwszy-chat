"use client";

import { useEffect, useState } from "react";
import { themeStorageKey } from "./theme";

type Theme = "system" | "light" | "dark";

const options = [
  ["light", "Motyw jasny", "M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"],
  ["dark", "Motyw ciemny", "M20.7 14A9 9 0 0 1 10 3.3 9 9 0 1 0 20.7 14Z"],
  ["system", "Motyw systemowy", "M4 4h16q1 0 1 1v11H3V5q0-1 1-1ZM12 16v4m-4 0h8"],
] as const;

export default function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>("system");

  useEffect(() => {
    function syncTheme() {
      const saved = document.documentElement.dataset.theme;
      setTheme(saved === "light" || saved === "dark" ? saved : "system");
    }
    function syncTabs(event: StorageEvent) {
      if (event.key !== themeStorageKey) return;
      if (event.newValue === "light" || event.newValue === "dark") document.documentElement.dataset.theme = event.newValue;
      else delete document.documentElement.dataset.theme;
      syncTheme();
    }
    syncTheme();
    window.addEventListener("storage", syncTabs);
    return () => window.removeEventListener("storage", syncTabs);
  }, []);

  function selectTheme(nextTheme: Theme) {
    setTheme(nextTheme);

    const root = document.documentElement;
    if (nextTheme === "system") delete root.dataset.theme;
    else root.dataset.theme = nextTheme;

    try {
      if (nextTheme === "system") localStorage.removeItem(themeStorageKey);
      else localStorage.setItem(themeStorageKey, nextTheme);
    } catch {
      // Zmiana działa w bieżącej karcie również przy zablokowanym zapisie.
    }
  }

  return (
    <div className="theme-switch" role="group" aria-label="Motyw kolorystyczny">
      {options.map(([value, name, path]) => (
        <button type="button" key={value} data-mode={value} aria-pressed={theme === value}
          aria-label={name} title={name} onClick={() => selectTheme(value)}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8"><path d={path} /></svg>
        </button>
      ))}
    </div>
  );
}
