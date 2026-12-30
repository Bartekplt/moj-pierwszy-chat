"use client";

import dynamic from "next/dynamic";
import { useId, useRef, useState, type ReactNode } from "react";
import s from "./landing.module.css";

const Reel = dynamic(() => import("./rolka/reel"), {
  loading: () => <span className={s.loading} role="status">Ładowanie rolki…</span>,
});

export default function ReelPreview({ endAction }: { endAction: ReactNode }) {
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [playing, setPlaying] = useState(false);

  function open() {
    dialog.current?.showModal();
    setPlaying(true);
  }

  return (
    <>
      <button className={`secondary ${s.watch}`} type="button" aria-haspopup="dialog" onClick={open}>
        <svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="1.7" />
          <path d="M10 8.6a.5.5 0 0 1 .76-.43l5.5 3.4a.5.5 0 0 1 0 .86l-5.5 3.4a.5.5 0 0 1-.76-.43z" fill="currentColor" />
        </svg>
        Zobacz, jak działa Boguś
      </button>
      <dialog ref={dialog} className={s.reelDialog} aria-labelledby={title}
        onClose={() => setPlaying(false)}
        onClick={event => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}>
        <div className={s.reelBar}>
          <span id={title}>Boguś w 15 sekund</span>
          <button type="button" className={s.close} aria-label="Zamknij rolkę" onClick={() => dialog.current?.close()}>
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <div className={s.reelBox}>{playing && <Reel endAction={endAction} />}</div>
      </dialog>
    </>
  );
}
