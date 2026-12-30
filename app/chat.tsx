"use client";

import Mark from "./brand-mark";
import { exampleQuestion } from "./example-question";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type FileUIPart } from "ai";
import { useEffect, useRef, useState, type FormEvent } from "react";
import MessageAnalysis from "./analysis";
import type { Analysis } from "../lib/analysis";
import ProfileOnboarding, { type OnboardingResult } from "./profile-onboarding";
import GeneratedImageView from "./generated-image";
import SpreadsheetResult from "./spreadsheet-result";
import CurrencyResult from "./currency-result";
import ChatNavigation from "./chat-navigation";
import styles from "./chat-layout.module.css";
import { leaveProtectedScreen, redirectExpiredSession } from "./session-screen";
import ToolSteps from "./tool-steps";
import KnowledgeSources from "./knowledge-sources";
import { conversationHref, markChatInterrupted, prepareAgentMessages, type ChatMessage, type MemoryPreview } from "../lib/chat";
import { IMAGE_PROMPTS, imageFailureToShow, isGeneratedImage, matchesImageType, photoSelectionError } from "../lib/images";
import { DOCUMENT_INPUT_ERROR, DOCUMENT_LIMIT, DOCUMENT_REQUEST_ERROR, DOCUMENT_TYPES, documentType, matchesDocumentType } from "../lib/documents";
import { chatLengthError } from "../lib/text-limit";

const promptLengthError = "Opis obrazu może mieć najwyżej 500 znaków.";
const promptTooLong = (text: string) => Array.from(text).length > 500;

// Błędy po rozpoczęciu odpowiedzi nie oznaczają odrzucenia wiadomości.
class RejectedMessage extends Error {}

const transport = new DefaultChatTransport<ChatMessage>({
  api: "/api/agent",
  prepareSendMessagesRequest: ({ id, messages, body }) => ({
    body: { mode: "chat", conversationId: id, newConversation: body?.newConversation, messages: prepareAgentMessages(messages) },
  }),
  fetch: async (url, options) => {
    const body = options?.body;
    if (typeof body === "string" && DOCUMENT_TYPES.some((type) => body.includes(`data:${type};base64,`)) &&
        new Blob([body]).size > 4_400_000) throw new RejectedMessage(DOCUMENT_REQUEST_ERROR);
    const response = await fetch(url, options);
    if (response.status === 401) redirectExpiredSession("/login");
    if (!response.ok) {
      const contentType = response.headers.get("content-type");
      const message = contentType?.includes("application/json")
        ? (await response.json().catch(() => null))?.error
        : contentType?.startsWith("text/plain") ? await response.text() : null;
      if (response.status === 413) throw new RejectedMessage("Rozmowa z załącznikami jest za duża. Zacznij nową rozmowę lub wybierz mniejszy plik.");
      throw new RejectedMessage(typeof message === "string" && message.trim()
        ? message : "Nie udało się wysłać wiadomości. Spróbuj ponownie.");
    }
    return response;
  },
});

const elapsedSeconds = new Intl.NumberFormat("pl-PL", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function ResponseDetails({ message }: { message: ChatMessage }) {
  const { metadata, parts } = message;
  const stats = metadata?.statistics;
  const hasTools = metadata?.toolSteps?.length ?? metadata?.usedTools?.length;
  const imageModels = parts.flatMap(part =>
    (part.type === "tool-generujObraz" || (part.type === "dynamic-tool" && part.toolName === "generujObraz")) &&
    part.state === "output-available" && isGeneratedImage(part.output)
      ? [{ id: part.toolCallId, model: part.output.modelId }] : []);
  const showModel = metadata?.modelId || metadata?.vision;
  if (!stats && !hasTools && !showModel && !imageModels.length) return null;

  return (
    <details className="response-details" onToggle={({ currentTarget }) => {
      if (currentTarget.open) currentTarget.scrollIntoView({ block: "nearest" });
    }}>
      <summary>Szczegóły odpowiedzi</summary>
      <ToolSteps metadata={metadata} />
      <dl>
        {showModel && <div><dt>Model</dt><dd>{metadata?.modelId || "brak danych"}</dd></div>}
        {imageModels.map(({ id, model }, index) => (
          <div key={id}><dt>Model obrazu{imageModels.length > 1 ? ` ${index + 1}` : ""}</dt><dd>{model || "brak danych"}</dd></div>
        ))}
        {stats && <>
          <div><dt>Kroki</dt><dd>{stats.steps}</dd></div>
          <div><dt>Wywołania narzędzi</dt><dd>{stats.toolCalls}</dd></div>
          <div><dt>Czas odpowiedzi</dt><dd>{elapsedSeconds.format(stats.elapsedMs / 1000)} s</dd></div>
        </>}
      </dl>
    </details>
  );
}

export default function Chat({ initialConversationId, initialMessages, initialConversationExists = false,
  historyUnavailable = false, initialProfileName = null, initialConversationTitle, onboardingKey, accountEmail, canManageKnowledge, googleProfile }: {
  initialConversationId: string;
  initialMessages: ChatMessage[];
  initialConversationExists?: boolean;
  historyUnavailable?: boolean;
  initialProfileName?: string | null;
  initialConversationTitle?: string | null;
  onboardingKey?: string;
  accountEmail?: string;
  canManageKnowledge: boolean;
  googleProfile: { name?: string; avatar?: string } | null;
}) {
  const [conversationId, setConversationId] = useState(initialConversationId);
  const [onboardingResult, setOnboardingResult] = useState<OnboardingResult | null>(null);
  const showOnboarding = onboardingKey !== undefined && onboardingResult === null;
  const [newConversationName, setNewConversationName] = useState<string | null>(null);
  const [startingConversation, setStartingConversation] = useState(false);
  const profileName = conversationId === initialConversationId ? initialProfileName : newConversationName;
  const historyBlocked = historyUnavailable && conversationId === initialConversationId;
  const [mode, setMode] = useState<"chat" | "analysis">("chat");
  const [analysisDraft, setAnalysisDraft] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<Analysis | null>(null);
  const [message, setMessage] = useState("");
  const [leaving, setLeaving] = useState(false);
  const [decision, setDecision] = useState<{
    fingerprint: string; state: "saving" | "saved" | "dismissed" | "failed"; error?: string;
  }>();
  const saving = decision?.state === "saving";
  const decided = useRef<string | null>(null);

  async function decide(preview: MemoryPreview, accept: boolean) {
    const { fingerprint } = preview;
    if (decided.current === fingerprint || waiting || leaving) return;
    decided.current = fingerprint;
    if (!accept) {
      setDecision({ fingerprint, state: "dismissed" });
      return;
    }
    setDecision({ fingerprint, state: "saving" });
    try {
      const response = await fetch("/api/agent", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "confirm-memory", preview }),
        signal: AbortSignal.timeout(25_000),
      });
      if (response.status === 401) redirectExpiredSession("/login");
      if (response.status === 204) {
        setDecision({ fingerprint, state: "saved" });
        return;
      }
      const result = await response.json().catch(() => null);
      if (typeof result?.error === "string" && result.error) {
        setDecision({ fingerprint, state: "failed", error: result.error });
        return;
      }
    } catch {
      // Po utracie połączenia nie ponawiamy zapisu, bo mógł już się zakończyć.
    }
    setDecision({ fingerprint, state: "failed", error: "Nie udało się potwierdzić zapisu. Sprawdź, czy zmiana jest już widoczna." });
  }
  const [logoutError, setLogoutError] = useState("");
  const [attachment, setAttachment] = useState<FileUIPart>();
  const lengthError = chatLengthError(message.trim());
  const sentDraft = useRef<{
    id: string; conversationId: string; text: string; attachment?: FileUIPart; rejected: boolean;
  } | null>(null);
  const [imageError, setImageError] = useState("");
  const imageFeedback = useRef<HTMLParagraphElement>(null);
  const [readingAttachment, setReadingAttachment] = useState(false);
  const [imageRequested, setGenerating] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const documentInput = useRef<HTMLInputElement>(null);
  const requestPending = useRef(false);
  const stopRequested = useRef(false);
  const persistedConversationId = useRef(initialConversationExists ? initialConversationId : null);
  const { messages, sendMessage: sendChatMessage, status, error, clearError, stop, setMessages } = useChat<ChatMessage>({
    id: conversationId,
    messages: conversationId === initialConversationId ? initialMessages : [],
    generateId: () => crypto.randomUUID(),
    transport,
    onError: (reason) => {
      if (reason instanceof RejectedMessage && sentDraft.current) sentDraft.current.rejected = true;
    },
    onFinish: ({ isAbort, isError, message, messages: history }) => {
      const draft = sentDraft.current;
      const last = history.at(-1);
      if (isError && !isAbort && !leaving && draft?.rejected && draft.conversationId === conversationId &&
          last?.role === "user" && last.id === draft.id) {
        setMessages(history.slice(0, -1));
        setMessage(draft.text);
        setAttachment(draft.attachment);
        return;
      }
      if (message.metadata?.persisted) {
        persistedConversationId.current = conversationId;
        if (window.location.pathname === "/") {
          window.history.replaceState(null, "", conversationHref(conversationId));
        }
      }
      if (isAbort && stopRequested.current) setMessages((history) => markChatInterrupted(history, message));
    },
  });
  const generating = imageRequested || (status === "streaming" && messages.at(-1)?.parts.some((part) =>
    (part.type === "tool-generujObraz" || (part.type === "dynamic-tool" && part.toolName === "generujObraz")) &&
    (part.state === "input-streaming" || part.state === "input-available"),
  )) === true;
  const agentWorking = status === "submitted" || status === "streaming";
  const waiting = agentWorking || generating || readingAttachment || startingConversation || saving;
  const last = messages.at(-1);
  const preview = last?.role === "assistant" && !last.metadata?.interrupted && !agentWorking && !error
    ? last.metadata?.memoryPreview : undefined;
  const currentDecision = preview && decision?.fingerprint === preview.fingerprint ? decision : undefined;
  const emptyChat = !historyBlocked && messages.length === 0;
  const showExample = emptyChat && !message && !attachment && !waiting;
  const conversation = useRef<HTMLElement>(null);
  const draft = message.trim() && attachment ? "niewysłaną wiadomość i załącznik"
    : message.trim() ? "niewysłaną wiadomość" : attachment || readingAttachment ? "załącznik" : "";
  const hasAnalysis = Boolean(analysisDraft.trim() || analysisResult || analyzing);
  const protectWork = Boolean(draft || hasAnalysis || agentWorking || saving);

  useEffect(() => {
    if (!protectWork || leaving) return;
    function beforeUnload(event: BeforeUnloadEvent) {
      if (!document.documentElement.hasAttribute("data-protected-screen-hidden")) event.preventDefault();
    }
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [protectWork, leaving]);

  function confirmLeave(action = "Opuścić tę stronę?") {
    if (!protectWork) return true;
    const consequences = [
      draft && `Stracisz ${draft} z czatu.`,
      agentWorking && "Przerwiesz odpowiedź Bogusia.",
      saving && "Zapis jest w toku.",
      analyzing && "Przerwiesz analizę wiadomości klienta.",
      hasAnalysis && (analysisResult ? "Stracisz wiadomość klienta i szkic odpowiedzi." : "Stracisz treść wiadomości klienta."),
    ];
    return window.confirm([action, ...consequences].filter(Boolean).join(" "));
  }

  function switchToChat() {
    if (analyzing && !window.confirm("Przerwać analizę i przejść do czatu? Treść wiadomości klienta zostanie w formularzu.")) return;
    setAnalyzing(false);
    setMode("chat");
  }

  useEffect(() => {
    conversation.current?.scrollTo({ top: conversation.current.scrollHeight });
  }, [messages, status, generating]);

  useEffect(() => {
    if (imageError) imageFeedback.current?.scrollIntoView({ block: "nearest" });
  }, [imageError]);

  useEffect(() => {
    if (error instanceof RejectedMessage && !waiting && !leaving) document.getElementById("message")?.focus();
  }, [error, waiting, leaving]);

  useEffect(() => {
    if (onboardingResult && onboardingResult !== "returning") {
      document.getElementById("message")?.focus();
    }
  }, [onboardingResult]);

  async function stopAgent() {
    if (!agentWorking || stopRequested.current) return;
    stopRequested.current = true;
    try { await stop(); }
    finally { stopRequested.current = false; }
  }

  async function logout() {
    if (leaving || !confirmLeave("Wylogować się?")) return;
    setLeaving(true);
    setLogoutError("");
    stop();
    try {
      const response = await fetch("/api/logout", { method: "POST" });
      if (!response.ok && response.status !== 401) throw new Error("Wylogowanie nie powiodło się");
      setMessages([]);
      setAnalysisDraft("");
      setAnalysisResult(null);
      leaveProtectedScreen();
    } catch {
      setLogoutError("Nie udało się wyjść. Spróbuj ponownie.");
      setLeaving(false);
    }
  }

  async function startConversation() {
    if (waiting || analyzing || leaving || requestPending.current) return;
    if (draft && !window.confirm(`Rozpocząć nową rozmowę i odrzucić ${draft} z czatu?`)) return;
    requestPending.current = true;
    setStartingConversation(true);
    let name: string | null = null;
    try {
      const response = await fetch("/api/profile", { cache: "no-store", signal: AbortSignal.timeout(5_000) });
      if (response.status === 401) {
        redirectExpiredSession("/");
        return;
      }
      if (response.ok) {
        const profile = await response.json();
        if (typeof profile.name === "string") name = profile.name;
      }
    } catch {
      // Rozmowa może się zacząć również przy chwilowym błędzie odczytu profilu.
    } finally {
      requestPending.current = false;
      setStartingConversation(false);
    }
    const id = crypto.randomUUID();
    window.history.replaceState(null, "", "/?new=1");
    setNewConversationName(name);
    setConversationId(id);
    setMode("chat");
    setMessage("");
    setAttachment(undefined);
    setImageError("");
  }

  async function sendDraft(text: string, generateImage = false) {
    const id = crypto.randomUUID();
    sentDraft.current = { id, conversationId, text: message, attachment, rejected: false };
    requestPending.current = true;
    setImageError("");
    setGenerating(generateImage);
    setMessage("");
    setAttachment(undefined);
    try {
      await sendChatMessage({
        id, role: "user", parts: [...(attachment ? [attachment] : []), { type: "text", text }],
      }, { body: { newConversation: persistedConversationId.current !== conversationId } });
    } finally {
      sentDraft.current = null;
      requestPending.current = false;
      setGenerating(false);
    }
  }

  function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = message.trim();
    if ((!text && !attachment) || lengthError || historyBlocked || waiting || leaving || requestPending.current) return;
    const defaultText = attachment?.mediaType.startsWith("image/") ? "Opisz to zdjęcie." : "Podsumuj załączony dokument.";
    void sendDraft(text || defaultText);
  }

  async function selectAttachment(file: File | undefined, document: boolean) {
    if (historyBlocked || waiting || leaving || requestPending.current) return;
    if (!file) return;
    if (error instanceof RejectedMessage) clearError();
    setImageError("");
    const mediaType = document ? documentType(file.name) : file.type;
    const validationError = document
      ? (!mediaType || file.name.length > 200 || /[\x00-\x1f\x7f]/.test(file.name) ||
        !file.size || file.size > DOCUMENT_LIMIT ? DOCUMENT_INPUT_ERROR : null)
      : photoSelectionError(file);
    if (validationError || !mediaType) {
      setImageError(validationError ?? DOCUMENT_INPUT_ERROR);
      return;
    }
    setReadingAttachment(true);
    try {
      const signature = new Uint8Array(await file.slice(0, 12).arrayBuffer());
      if (!(document ? matchesDocumentType(signature, mediaType) : matchesImageType(signature, mediaType))) {
        setImageError(document ? DOCUMENT_INPUT_ERROR : "Ten plik nie jest poprawnym zdjęciem JPG, PNG lub WebP. Wybierz inne zdjęcie.");
        return;
      }
      const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Nie udało się odczytać pliku."));
        reader.readAsDataURL(file.slice(0, file.size, mediaType));
      });
      setAttachment({ type: "file", url, mediaType, filename: file.name });
    } catch {
      setImageError("Nie udało się odczytać pliku. Wybierz go ponownie.");
    } finally { setReadingAttachment(false); }
  }

  function generatePicture() {
    const prompt = message.trim();
    if (!prompt || attachment || historyBlocked || waiting || leaving || requestPending.current) return;
    if (promptTooLong(message)) {
      setImageError(promptLengthError);
      document.getElementById("message")?.focus();
      return;
    }
    void sendDraft("Wygeneruj obraz: " + prompt, true);
  }

  return (
    <main className={styles.shell} data-mode={mode}>
      <ChatNavigation title={showOnboarding ? "Na początek" : mode === "analysis" ? "Wiadomość klienta" : (
        conversationId === initialConversationId ? initialConversationTitle?.trim() || "Czat" : "Nowa rozmowa"
      )} name={googleProfile?.name || accountEmail || "Konto"} avatar={googleProfile?.avatar}
        disableNew={waiting || analyzing || leaving} disableLogout={leaving || generating || startingConversation || saving}
        confirmLeave={confirmLeave}
        leaving={leaving} canManageKnowledge={canManageKnowledge} onNew={showOnboarding ? undefined : startConversation} onLogout={logout} />
      <div className={styles.content}>
        {!showOnboarding && <div className={styles.modeBar}>
          <nav className={styles.modes} aria-label="Tryb pracy">
            <button type="button" aria-pressed={mode === "chat"} disabled={waiting || leaving}
              onClick={switchToChat}>Czat</button>
            <button type="button" aria-pressed={mode === "analysis"} disabled={waiting || leaving}
              onClick={() => setMode("analysis")}>Wiadomość klienta</button>
          </nav>
          <button type="button" className={styles.mobileNew} aria-label="Nowa rozmowa" disabled={waiting || analyzing || leaving}
            onClick={startConversation}><span aria-hidden="true">+</span> Nowa<span className={styles.mobileNewFull}>rozmowa</span></button>
        </div>}
        {logoutError && <p className={`error ${styles.logoutError}`} role="alert">{logoutError}</p>}
      {showOnboarding ? (
        <section className="conversation onboarding-step" aria-label="Uzupełnij profil">
          <ProfileOnboarding storageKey={onboardingKey} onComplete={setOnboardingResult} />
        </section>
      ) : mode === "analysis" ? (
        <MessageAnalysis leaving={leaving} message={analysisDraft} onMessageChange={setAnalysisDraft}
          waiting={analyzing} setWaiting={setAnalyzing}
          result={analysisResult} onResultChange={setAnalysisResult} />
      ) : <div className="chat-panel">
      <section ref={conversation} className="conversation" aria-label="Rozmowa" role="log"
        aria-live="polite" aria-busy={waiting}>
        <div className={styles.transcript}>
        {emptyChat && (
          <div className="conversation-empty">
            <Mark />
            <h2>{profileName ? `Cześć, ${profileName}!` : "Cześć!"}</h2>
            <p>{showExample ? "Opisz zadanie albo wybierz przykładowe pytanie poniżej." : "Opisz, w czym mogę Ci pomóc."}</p>
            {(onboardingResult === "saved" || onboardingResult === "already-complete") && <p className="onboarding-status" role="status">
              {onboardingResult === "saved" ? "Odpowiedzi zapisane w profilu." : "Profil jest już uzupełniony."}
            </p>}
          </div>
        )}
        {messages.map((item) => (
          <div className={`message ${item.role}`} key={item.id}>
            <span className="speaker">{item.role === "user" ? "Ty" : "Boguś"}</span>
            {item.parts.map((part, index) => {
              if (part.type === "text") return <span key={index}>{part.text}</span>;
              if (part.type === "tool-generujObraz" || (part.type === "dynamic-tool" && part.toolName === "generujObraz")) {
                if (part.state === "output-available" && isGeneratedImage(part.output)) {
                  return <GeneratedImageView key={part.toolCallId} id={part.toolCallId} image={part.output} />;
                }
                if (part.state === "output-error") {
                  const failure = imageFailureToShow(item.parts, index, item.id === messages.at(-1)?.id &&
                    (status === "submitted" || status === "streaming"));
                  return failure ? <p className="error" role="alert" key={part.toolCallId}>{failure}</p> : null;
                }
              }
              if (part.type === "file" && part.mediaType.startsWith("image/")) return (
                <img key={index} className="photo-thumbnail" src={part.url} alt={part.filename || "Zdjęcie w rozmowie"} />
              );
              if (part.type === "file" && DOCUMENT_TYPES.includes(part.mediaType)) return <p className="status" key={index}>📎 {part.filename}</p>;
              if (part.type === "tool-arkusze" || (part.type === "dynamic-tool" && part.toolName === "arkusze")) {
                if (part.state === "output-available") return <SpreadsheetResult key={part.toolCallId} output={part.output} disabled={waiting || leaving} />;
              }
              if (part.type === "tool-waluty" || (part.type === "dynamic-tool" && part.toolName === "waluty")) {
                if (part.state === "output-available") return <CurrencyResult key={part.toolCallId} output={part.output} />;
              }
              return null;
            })}
            {preview && item.id === last?.id && (
              <div className="sources">
                {currentDecision?.state === "saved" ? (
                  <strong role="status">{preview.draft.kind === "note" ? "Notatka zapisana." : "Profil zaktualizowany."}</strong>
                ) : currentDecision?.state === "dismissed" ? (
                  <span role="status">Anulowano. Niczego nie zapisano.</span>
                ) : (
                  <>
                    <strong>{preview.draft.kind === "note" ? "Treść notatki" : "Proponowane zmiany w profilu"}</strong>
                    {preview.draft.kind === "note" ? <div className={styles.previewText}>{preview.draft.text}</div> :
                      Object.entries(preview.draft.facts).map(([label, value]) => <div className={styles.previewText} key={label}>{label} — {value}</div>)}
                    {currentDecision?.state === "failed" ? <p role="alert" className="error">{currentDecision.error}</p> :
                      <div className="image-actions">
                        <button type="button" disabled={waiting || leaving} onClick={() => void decide(preview, true)}>
                          {saving ? "Zapisuję…" : preview.draft.kind === "note" ? "Zapisz notatkę" : "Zapisz w profilu"}
                        </button>
                        <button type="button" className="secondary" disabled={waiting || leaving}
                          onClick={() => void decide(preview, false)}>Anuluj</button>
                      </div>}
                  </>
                )}
              </div>
            )}
            {item.role === "assistant" && item.metadata?.knowledgeSources && (
              <KnowledgeSources sources={item.metadata.knowledgeSources} />
            )}
            {item.role === "assistant" && item.parts.some((part) => part.type === "source-url") && (
              <div className="sources">
                <strong>Źródła</strong>
                <ul>
                  {item.parts.filter((part) => part.type === "source-url").map((source, index) => (
                    <li key={`${source.sourceId}-${index}`}>
                      {/^(https?):\/\//i.test(source.url) ? (
                        <a href={source.url} target="_blank" rel="noopener noreferrer">
                          {source.title?.trim() || source.url}
                        </a>
                      ) : <span>{source.title?.trim() || source.url}</span>}
                    </li>
                  ))}
                </ul>
                {item.metadata?.retrievedAt && (
                  <small>pobrano: <time dateTime={item.metadata.retrievedAt}>
                    {new Date(item.metadata.retrievedAt).toLocaleString("pl-PL", {
                      timeZone: "Europe/Warsaw", dateStyle: "short", timeStyle: "medium",
                    })}
                  </time></small>
                )}
              </div>
            )}
            {item.metadata?.interrupted && (
              <>
                {!!item.metadata.partialResults?.length && (
                  <div className="sources">
                    <strong>Zebrane informacje</strong>
                    <ul>{item.metadata.partialResults.map((result) => <li key={result}>{result}</li>)}</ul>
                  </div>
                )}
                <small className="model-caption">Przerwane przez użytkownika</small>
              </>
            )}
            {item.role === "assistant" && <ResponseDetails message={item} />}
          </div>
        ))}
        </div>
      </section>
      <div className="composer-panel">
      <div className={styles.composerBody}>
      {historyBlocked && <p className="error" role="alert">Nie udało się wczytać historii. Odśwież stronę lub wybierz „Nowa rozmowa”.</p>}
      {waiting && !saving && (
        <p className="activity" role="status">
          <span className="activity-dot" aria-hidden="true" />
          {startingConversation ? "Otwieram nową rozmowę…" : generating ? "Generuję obraz…" : readingAttachment ? "Wczytuję załącznik…" : status === "submitted" ? "Czekam na odpowiedź…" : "Boguś pisze…"}
        </p>
      )}
      {error && <p id="message-error" className="error" role="alert">{!error.message || /^(failed to fetch|load failed|networkerror|fetch failed|an error occurred|unexpected token|error:)/i.test(error.message)
        ? "Nie udało się odebrać odpowiedzi. Sprawdź połączenie i spróbuj ponownie." : error.message}</p>}
      {imageError && !(lengthError && imageError === promptLengthError) &&
        <p ref={imageFeedback} id="image-feedback" className="error" role="alert">{imageError}</p>}
      {lengthError && <p id="message-length" className="error" role="alert">{lengthError}</p>}
      <form className="chat-form" onSubmit={sendMessage}>
        {showExample && <button type="button" className="secondary prompt-suggestion"
          disabled={historyBlocked || leaving} onClick={() => {
            setMessage(exampleQuestion);
            document.getElementById("message")?.focus();
          }}>{exampleQuestion}</button>}
        <label htmlFor="message">Wiadomość</label>
        <div className="composer">
          <input
            id="message"
            name="message"
            placeholder="Napisz wiadomość…"
            value={message}
            aria-invalid={Boolean(lengthError || imageError === promptLengthError)}
            aria-describedby={lengthError ? "message-length" : imageError === promptLengthError ? "image-feedback" :
              error instanceof RejectedMessage ? "message-error" : undefined}
            onChange={(event) => {
              const text = event.target.value;
              if (error instanceof RejectedMessage) clearError();
              setMessage(text);
              if (imageError === promptLengthError && !promptTooLong(text)) setImageError("");
            }}
            autoComplete="off"
            disabled={historyBlocked || waiting || leaving}
          />
          {agentWorking ? (
            <button type="button" className="secondary" onClick={() => void stopAgent()} disabled={leaving}>Stop</button>
          ) : (
            <button type="submit" disabled={historyBlocked || waiting || leaving || !!lengthError || (!message.trim() && !attachment)}>
              {waiting ? "Czekaj…" : "Wyślij"}
            </button>
          )}
        </div>
        {attachment && <div className="photo-preview">
          {attachment.mediaType.startsWith("image/")
            ? <img className="photo-thumbnail" src={attachment.url} alt="Wybrane zdjęcie" />
            : <span>📎 {attachment.filename}</span>}
          <button type="button" className="secondary" disabled={waiting || leaving} onClick={() => {
            if (error instanceof RejectedMessage) clearError();
            setAttachment(undefined);
          }}>Usuń załącznik</button>
        </div>}
        {!historyBlocked && <details className={styles.tools}>
          <summary><span className={styles.chevron} aria-hidden="true" /> Załączniki i obrazy</summary>
        <div className="image-suggestions" role="group" aria-label="Podpowiedzi opisów obrazu">
          <small>Pomysły na obraz — kliknij, aby wstawić opis:</small>
          {IMAGE_PROMPTS.map((suggestion) => (
            <button type="button" className="secondary prompt-suggestion" key={suggestion.label}
              title={suggestion.prompt} disabled={waiting || leaving}
              onClick={() => {
                if (requestPending.current || message === suggestion.prompt) return;
                if (message.trim() && !window.confirm("Zastąpić wpisaną wiadomość gotowym opisem obrazu?")) return;
                if (error instanceof RejectedMessage) clearError();
                setMessage(suggestion.prompt);
                setImageError("");
                document.getElementById("message")?.focus();
              }}>{suggestion.label}</button>
          ))}
        </div>
        <div className="image-actions">
          <input hidden type="file" ref={fileInput} accept="image/jpeg,image/png,image/webp"
            onChange={(event) => {
              void selectAttachment(event.target.files?.[0], false);
              event.target.value = "";
            }} disabled={waiting || leaving}
            aria-label="Wybierz zdjęcie JPG, PNG lub WebP do 4 MB" />
          <button type="button" className="secondary" disabled={waiting || leaving} onClick={() => fileInput.current?.click()}>Dodaj zdjęcie</button>
          <input hidden type="file" ref={documentInput} accept=".pdf,.xlsx"
            onChange={(event) => {
              void selectAttachment(event.target.files?.[0], true);
              event.target.value = "";
            }} disabled={waiting || leaving} aria-label="Wybierz PDF lub XLSX do 2 MB" />
          <button type="button" className="secondary" disabled={waiting || leaving} onClick={() => documentInput.current?.click()}>Dodaj dokument</button>
          <button type="button" className="secondary" disabled={waiting || leaving || !message.trim() || !!lengthError || !!attachment}
            onClick={generatePicture}>Wygeneruj obraz</button>
          <small>Zdjęcie: JPG, PNG, WebP do 4 MB. Dokument: PDF lub XLSX do 2 MB. Opis obrazu: do 500 znaków.</small>
        </div>
        </details>}
      </form>
      </div>
      </div>
      </div>}
      </div>
    </main>
  );
}
