import Mark from "./brand-mark";
import ThemeSwitch from "./theme-switch";
import Link from "./page-link";
import { exampleQuestion } from "./example-question";
import ReelPreview from "./reel-preview";
import s from "./landing.module.css";

function ShopIcons() {
  return <div className={s.icons} aria-hidden="true">
    <svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="13"/><path d="M16 8v8l6 3"/></svg>
    <svg viewBox="0 0 32 32"><rect x="2" y="6" width="28" height="20" rx="4"/><path d="m3 8 11 9q2 1.5 4 0l11-9"/></svg>
    <svg viewBox="0 0 32 32"><path d="M4 28h24M7 23v-5m9 5V13m9 10V9M4 12l8-7 6 2 9-5"/></svg>
  </div>;
}

function Start() {
  const signup = (
    <Link className={s.start} href="/login?mode=signup" prefetch={false}>Zacznij za darmo
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 12h17m-7-7 7 7-7 7"/></svg>
    </Link>
  );

  return (
    <div className={s.actions}>
      {signup}
      <ReelPreview endAction={signup} />
    </div>
  );
}

function Typed({ text }: { text: string }) {
  return <><span className={s.reader}>{text}</span><span aria-hidden="true">{Array.from(text, (letter, i) =>
    <span key={i} style={{ animationDelay: `calc(var(--start) + ${i * 32}ms)` }}>{letter}</span>)}</span></>;
}

const features = [
  ["Opisy i grafiki", "Podaj cechy produktu, a napiszę opis lub stworzę grafikę do sklepu.", "M4 6h24v20H4z M4 22l7-7 5 5 4-4 8 8 M20 11a2 2 0 1 0 4 0 2 2 0 1 0-4 0"],
  ["Odpowiedzi dla klientów", "Na podstawie wiadomości klienta i zasad Twojego sklepu ułożę odpowiedź do sprawdzenia.", "M5 5h22v17H14l-9 6z M10 11h12M10 16h7"],
  ["Analiza konkurencji", "W sekcji „Misje” zestawię oferty trzech sklepów w tabeli i podam źródła.", "M4 27h24M7 21v-6m9 6V5m9 16V10"],
];

const questions = [
  ["Czy Boguś działa na telefonie?", "Tak. Wystarczy przeglądarka, niczego nie musisz instalować."],
  ["Czy jutro mogę wrócić do rozmowy?", "Tak. W menu wybierz „Historia rozmów” i otwórz zapisaną rozmowę."],
  ["Czy Boguś sam wyśle odpowiedź klientowi?", "Nie. Dostajesz szkic, który możesz poprawić i wysłać samodzielnie."],
  ["Czy są limity?", "Tak. Obowiązują limity godzinowe i dzienne. Dzienny limit odnawia się o północy czasu polskiego."],
];

export default function Landing() {
  return <main className={s.page} id="start">
    <div className={s.sky}>
      <header className={s.wrap}>
        <a className={s.logo} href="#start"><Mark /><span>Boguś</span></a>
        <nav><a href="#funkcje">Możliwości</a><a href="#kroki">Jak to działa</a><a href="#pytania">Pytania</a></nav>
        <div className={s.headerActions}><ThemeSwitch /><Link className={s.login} href="/login" prefetch={false}>Zaloguj się</Link></div>
      </header>
      <div className={s.wrap + " " + s.hero}>
        <div>
          <div className={s.label}>Asystent e-commerce</div>
          <h1>Zajmij się strategią, <em>resztę zrobię ja</em></h1>
          <p>Oddaj mi część codziennych zadań i odzyskaj czas na pomysły, które od dawna odkładasz na później.</p>
          <Start />
        </div>
        <aside className={s.demo} aria-label="Przykład rozmowy">
          <ShopIcons />
          <div className={s.demoHeader}><Mark />Boguś<small>Przykład</small></div>
          <p className={s.ask}><Typed text={exampleQuestion}/></p>
          <div className={s.reply}>
            <p><Typed text="Wszystkie trzy sklepy oferują darmową dostawę."/></p>
            <dl className={s.thresholds} aria-label="Progi darmowej dostawy">
              <div><dt>Sklep A</dt><dd>od 99 zł</dd></div>
              <div><dt>Sklep B</dt><dd>od 149 zł</dd></div>
              <div><dt>Sklep C</dt><dd>od 199 zł</dd></div>
            </dl>
          </div>
        </aside>
      </div>
    </div>
    <section className={s.wrap + " " + s.problem}>
      <h2>Gdzie znika cały dzień?</h2>
      <p>Masz pomysł na kampanię, ale klienci czekają na odpowiedzi, a nowa kolekcja na opisy. Podaj mi szczegóły, a przygotuję pierwsze wersje tekstów.</p>
    </section>
    <section id="funkcje" className={s.features}>
      <div className={s.wrap}>
        <h2>Co możesz mi dziś zlecić?</h2>
        {features.map(([title, copy, path]) => <article key={title}>
          <svg width="48" height="48" viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round"><path d={path}/></svg>
          <h3>{title}</h3><p>{copy}</p>
        </article>)}
      </div>
    </section>
    <section id="kroki" className={s.wrap + " " + s.steps}>
      <h2>Jak to działa?</h2>
      <ol>
        <li><h3>Załóż konto</h3>Użyj adresu e-mail i hasła lub konta Google.</li>
        <li><h3>Kliknij przykład</h3>W czacie wybierz pytanie <span>„{exampleQuestion}”</span>.</li>
        <li><h3>Zadaj własne pytanie</h3>Wpisz nazwy sklepów i kliknij „Wyślij”.</li>
      </ol>
    </section>
    <section className={s.cases}>
      <div className={s.wrap}>
        <h2>Twój dzień z Bogusiem</h2>
        <ul>
          <li><time>08:30</time>„Napisz krótki opis plecaka z kieszenią na laptopa.”</li>
          <li><time>11:15</time>„Klient pyta o zwrot. Ułóż odpowiedź na podstawie tego regulaminu.”</li>
          <li><time>15:00</time>„Porównaj progi darmowej dostawy w tych trzech sklepach.”</li>
        </ul>
      </div>
    </section>
    <section id="pytania" className={s.wrap + " " + s.faq}>
      <h2>Pytania i odpowiedzi</h2>
      {questions.map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}
    </section>
    <section className={s.end}><h2>Zrób dziś miejsce na własne pomysły</h2><Start /></section>
    <footer className={s.wrap}><a className={s.logo} href="#start"><Mark />Boguś</a><a href="#start">Wróć na górę ↑</a></footer>
  </main>;
}
