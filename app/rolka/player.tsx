"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import s from "./reel.module.css";

export default function Player({ children, endAction }: { children: ReactNode; endAction?: ReactNode }) {
  const [take, setTake] = useState(0);
  const player = useRef<HTMLButtonElement>(null);
  const action = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function replay(event: KeyboardEvent) {
      if (event.repeat || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key.toLowerCase() !== "r") return;
      if (action.current?.contains(document.activeElement)) player.current?.focus({ preventScroll: true });
      setTake(n => n + 1);
    }
    window.addEventListener("keydown", replay);
    return () => window.removeEventListener("keydown", replay);
  }, []);

  return (
    <>
      <button ref={player} className={s.player} type="button" aria-label="Odtwórz rolkę od początku"
        aria-keyshortcuts="R" onClick={() => setTake(n => n + 1)}>
        <span className={s.frame} key={take} aria-hidden="true">{children}</span>
      </button>
      {endAction && <div ref={action} className={s.endAction} key={take}>{endAction}</div>}
    </>
  );
}
