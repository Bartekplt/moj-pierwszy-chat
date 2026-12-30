import type { CSSProperties, ReactNode } from "react";
import Mark from "../brand-mark";
import brand from "../brand.module.css";
import { Orders, Product, Reply, Compare, Finale } from "./art";
import Player from "./player";
import s from "./reel.module.css";

const scenes = [
  { start: 0, lines: ["Gdzie znika", "cały dzień?"], Art: Orders },
  { start: 3, time: "08:30", lines: ["Tworzę opis", "i grafikę", "plecaka."], Art: Product },
  { start: 5.3, time: "11:15", lines: ["Klient pyta", "o zwrot?", "Pomogę odpisać."], Art: Reply },
  { start: 7.6, time: "15:00", lines: ["Porównuję", "progi darmowej", "dostawy."], Art: Compare },
];
const endCard = 10;
const duration = 15;

function TimeLabel({ time }: { time: string }) {
  const [hours, minutes] = time.split(":").map(Number);
  return (
    <time className={s.time}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <circle cx="12" cy="12" r="10"/>
        <path d="M12 12V6" transform={`rotate(${minutes * 6} 12 12)`}/>
        <path d="M12 12V8" transform={`rotate(${hours * 30 + minutes / 2} 12 12)`}/>
      </svg>
      {time}
    </time>
  );
}

function publicAddress() {
  const address = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!address) return null;
  try {
    const url = new URL(address.includes("://") ? address : "https://" + address);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return null;
    return url.host + url.pathname.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export default function Reel({ endAction }: { endAction?: ReactNode }) {
  const address = publicAddress();
  return (
    <div className={`${s.page} ${brand.palette}`}
      style={{ "--duration": duration + "s", "--outro": endCard + "s" } as CSSProperties}>
      <div className={s.transcript}>
        {scenes.map(scene => <p key={scene.start}>{scene.time && <time>{scene.time} </time>}{scene.lines.join(" ")}</p>)}
        <p>Boguś. Zajmij się strategią, resztę zrobię ja. {address}</p>
      </div>
      <Player endAction={endAction}>
        <span className={s.film}>
          <span className={s.header}>
            <span className={s.brand}><Mark />Boguś</span>
          </span>
          {scenes.map(({ start, time, lines, Art }, index) => (
            <span className={s.shot} key={start} style={{
              "--start": start + "s", "--end": (scenes[index + 1]?.start ?? endCard) + "s",
            } as CSSProperties}>
              {time ? <TimeLabel time={time}/> : <span className={s.label}>E-commerce</span>}
              <span className={s.headline} data-compact={lines.some(line => line.length > 13)}>
                {lines.map(line => <span key={line}>{line}</span>)}
              </span>
              <Art />
            </span>
          ))}
          <span className={s.finale}>
            <Finale />
            <span className={s.lockup}><Mark />Boguś</span>
            <span className={s.claim}>Zajmij się<br/>strategią,<br/><em>resztę zrobię ja</em></span>
            {address && <span className={s.address} data-site="">{address}</span>}
          </span>
          <span className={s.track} />
        </span>
      </Player>
    </div>
  );
}
