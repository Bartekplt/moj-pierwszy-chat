import type { AuthenticatedUser, AuthSession } from "./auth.ts";
import { assistantInstructions } from "./assistant-persona.ts";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { getChatModelId, webSearchTool } from "../model.ts";
import { createSearchKnowledgeTool } from "./search-knowledge-tool.ts";
import { knowledgeNoAnswer, readKnowledgeAnswer, type KnowledgeCandidate, type KnowledgeSource } from "../knowledge-sources.ts";
import { aktualnyCzas, czas, kalkulator, createDiagnosticsTool } from "./chat-tools.ts";
import { createNotesTool } from "./notes-tool.ts";
import { createMemoryPreview, safeMemoryText } from "./memory-confirmation.ts";
import { createToolPolicy } from "./tool-policy.ts";
import { separatePublicRequest } from "./chat-requests.ts";
import type { MemoryDraft } from "../chat.ts";
import { pogoda, swieta, waluty, wikipedia } from "./public-data-tools.ts";
import { oswiadczeniaZdrowotneUE } from "./health-claims-tool.ts";
import { createImageTool } from "./image-generation.ts";
import { ImageGenerationError } from "./image-errors.ts";
import { imageFailureMessages } from "../image-errors.ts";
import { chatIdPattern, chatSaveError, chatToolLabels, type ChatMessage, type ChatToolName, type ChatToolStep } from "../chat.ts";
import { partialToolResult } from "./partial-tool-result.ts";
import { abortable, ChatToolError, createChatTask, defaultChatStepLimit, sourceTimeoutMessage, toolTimeoutMs } from "./chat-task.ts";
import { isValidPhoto } from "./image-input.ts";
import { IMAGE_INPUT_ERROR, IMAGE_TYPES } from "../images.ts";
import { DOCUMENT_INPUT_ERROR, DOCUMENT_TYPES, PDF_TYPE, XLSX_TYPE } from "../documents.ts";
import { googleIds } from "../spreadsheets.ts";
import { decodeDocument, type ChatDocument } from "./document-input.ts";
import { createPdfTool } from "./pdf-tool.ts";
import { createSpreadsheetTool } from "./spreadsheet-tool.ts";
import { commerceQuestionField, extractUserProfile, profileFacts, profileInstructions,
  type UserProfile } from "./user-profile.ts";
import { z } from "zod";
import { chatSecurityEvents, detectChatSecurityAttempts, detectChatSecurityRefusals } from "./chat-security-events.ts";
import { chatInputError } from "./input-validation.ts";
import { logSecurityEvent } from "./security-store.ts";
import { containsPesel } from "./pesel.ts";
import { stepBudget } from "./model-budget.ts";
import { blockedResponse, protectedOutput } from "./output-validation.ts";
import { measuredUsage, withoutModel, UsageDenied, usageFailureResponse, type UsageFailure, type UsageMeter, type UsageTicket } from "./rate-limit.ts";
import {
  APICallError,
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  InvalidToolInputError,
  streamText,
  toUIMessageStream,
  tool,
  safeValidateUIMessages,
  validateUIMessages,
  wrapLanguageModel,
  type InferUIMessageChunk,
  type TextStreamPart,
} from "ai";

const responseError =
  "Nie udało się uzyskać odpowiedzi. Spróbuj ponownie za chwilę.";
const parcelNumber = new Intl.NumberFormat("pl-PL");
const parcelPlural = new Intl.PluralRules("pl");

function messageText(message: ChatMessage, separator = "") {
  return message.parts.flatMap((part) => part.type === "text" ? [part.text] : []).join(separator);
}

function recentUserText(messages: ChatMessage[]) {
  return messages.slice(-8, -1).filter(({ role }) => role === "user")
    .map((message) => messageText(message, "\n").slice(0, 8000));
}

type ChatSecuritySignals = Partial<ReturnType<typeof detectChatSecurityAttempts>>;

async function logChatSecurityAttempts(session: AuthSession, attempts: ChatSecuritySignals, refusals: ChatSecuritySignals = {}) {
  const actor = { email: session.email };
  await Promise.all((["instruction", "notes", "unverifiedClaim"] as const).map((type) => {
    if (!attempts[type] && !refusals[type]) return;
    const { kind, reason, refusalReason } = chatSecurityEvents[type];
    return logSecurityEvent(actor, kind, refusals[type] ? refusalReason : reason);
  }));
}

export async function auditRateLimitedChat(body: unknown, session: AuthSession) {
  if (!body || typeof body !== "object" || !("messages" in body) || !Array.isArray(body.messages)) return;
  const recent = await safeValidateUIMessages<ChatMessage>({ messages: body.messages.slice(-8) });
  const result = recent.success ? recent : await safeValidateUIMessages<ChatMessage>({ messages: body.messages.slice(-1) });
  if (!result.success) return;
  const last = result.data.at(-1);
  if (last?.role !== "user") return;
  const text = messageText(last, "\n");
  if (text.length > 8000) return; // Wiadomość o 4000 znakach może zajmować do 8000 jednostek UTF-16.
  await logChatSecurityAttempts(session, detectChatSecurityAttempts(text, session.email, recentUserText(result.data)));
}

function calculationPlan(message: ChatMessage | undefined) {
  if (message?.parts.some((part) => part.type === "file")) return;
  const text = message?.parts.flatMap((part) => part.type === "text" ? [part.text] : []).join("\n") ?? "";
  // Jednowierszowe pole czatu przy wklejeniu usuwa znaki nowej linii.
  const steps = [...text.matchAll(/(?<!\d)(\d+)\.[ \t]*\*{0,2}(waluty|kalkulator|podsumowanie):\*{0,2}[ \t]*/gi)];
  const summary = steps.at(-1);
  if (steps.length < 3 || summary?.[2].toLowerCase() !== "podsumowanie"
    || !steps.every((step, index) => Number(step[1]) === index + 1)) return;
  const operations = steps.slice(0, -1).map((step, index) => ({
    name: step[2].toLowerCase(),
    instruction: text.slice(step.index + step[0].length, steps[index + 1].index).trim(),
  }));
  if (!operations.every(({ name, instruction }) => (name === "waluty" || name === "kalkulator") && instruction)) return;
  return {
    context: text.slice(0, steps[0].index).trim(),
    operations: operations.map(({ name, instruction }) => ({
      tool: name === "waluty" ? "waluty" as const : "kalkulator" as const, instruction,
    })),
    summary: text.slice(summary.index + summary[0].length).trim(),
  };
}

export async function chatResponse(
  request: Request,
  body: unknown,
  { client, session }: AuthenticatedUser,
  startedAt = performance.now(),
  chatStepLimit = defaultChatStepLimit,
  saveTurn?: (user: ChatMessage, assistant: ChatMessage, options?: { localNote: true }) => Promise<boolean | void>,
  profileStore?: {
    load: (signal: AbortSignal) => Promise<UserProfile | null>;
    previousAnswer?: (signal: AbortSignal) => Promise<string | undefined>;
  },
  authorizeTurn?: () => Promise<Response | null>,
  meter?: UsageMeter,
  ticket?: UsageTicket,
) {
  let messages: ChatMessage[];
  let userMessage: ChatMessage;
  const documents = new Map<string, ChatDocument>();
  const checkChatText = (message: ChatMessage) => {
    const files = message.parts.filter((part) => part.type === "file");
    return chatInputError(messageText(message), files.length > 0, files.map(({ filename }) => filename ?? ""));
  };

  try {
    if (!body || typeof body !== "object" || !("messages" in body)) {
      throw new Error("Brak wiadomości");
    }
    const rejectContext = async () => {
      await logSecurityEvent(session, "odrzucone wejście", "Przekroczony limit historii lub załączników.");
      return withoutModel(ticket, new Response("Ta rozmowa jest za długa lub zawiera za dużo plików. Zacznij nową rozmowę.", { status: 413 }));
    };
    if (Array.isArray(body.messages) && body.messages.length > 32) return rejectContext();
    messages = await validateUIMessages<ChatMessage>({ messages: body.messages });
    if (
      messages.some((message) =>
        !["user", "assistant"].includes(message.role) ||
        message.parts.some((part) =>
          !["text", "step-start"].includes(part.type) &&
          !(message.role === "user" && part.type === "file") &&
          !(message.role === "assistant" && (
            part.type === "source-url" ||
            (part.type.startsWith("tool-") && Object.hasOwn(chatToolLabels, part.type.slice(5))) ||
            (part.type === "dynamic-tool" && Object.hasOwn(chatToolLabels, part.toolName))
          )),
        ),
      )
    ) {
      throw new Error("Nieprawidłowe wiadomości");
    }
    const lastMessage = messages.at(-1);
    if (lastMessage?.role !== "user") {
      throw new Error("Nieprawidłowe wiadomości");
    }
    const inputError = checkChatText(lastMessage);
    if (inputError) {
      await logSecurityEvent(session, "odrzucone wejście", inputError);
      return withoutModel(ticket, new Response(inputError, { status: 400 }));
    }
    let textBytes = 0, attachments = 0, fileBytes = 0;
    for (const message of messages) {
      for (const part of message.parts) {
        if (part.type === "text") textBytes += Buffer.byteLength(part.text);
        if (part.type === "file") {
          attachments++;
          const encodedLength = part.url.length - part.url.indexOf(",") - 1;
          fileBytes += encodedLength * 3 / 4 - (part.url.endsWith("==") ? 2 : part.url.endsWith("=") ? 1 : 0);
        }
      }
    }
    // Pojedynczy plik ma niżej własną walidację formatu i rozmiaru.
    if (textBytes > 64 * 1024 || attachments > 3 || (attachments > 1 && fileBytes > 4 * 1024 * 1024)) {
      return rejectContext();
    }
    messages = messages.filter((message) => message.role === "user"
      ? !checkChatText(message) : !containsPesel(messageText(message)));
    for (const message of messages) {
      const files = message.parts.filter((part) => part.type === "file");
      if (files.length > 1 || (files.length && message.role !== "user")) {
        await logSecurityEvent(session, "odrzucone wejście", IMAGE_INPUT_ERROR);
        return withoutModel(ticket, new Response(IMAGE_INPUT_ERROR, { status: 400 }));
      }
      const file = files[0];
      if (!file) continue;
      if (DOCUMENT_TYPES.includes(file.mediaType)) {
        const document = decodeDocument(file);
        if (!document) {
          await logSecurityEvent(session, "odrzucone wejście", DOCUMENT_INPUT_ERROR);
          return withoutModel(ticket, new Response(DOCUMENT_INPUT_ERROR, { status: 400 }));
        }
        documents.set(file.mediaType, document);
      } else if (!isValidPhoto(file)) {
        await logSecurityEvent(session, "odrzucone wejście", IMAGE_INPUT_ERROR);
        return withoutModel(ticket, new Response(IMAGE_INPUT_ERROR, { status: 400 }));
      }
    }
    if (saveTurn && !chatIdPattern.test(lastMessage.id)) throw new Error("Nieprawidłowy identyfikator");
    userMessage = lastMessage;
  } catch {
    await logSecurityEvent(session, "odrzucone wejście", "Nieprawidłowa struktura wiadomości w czacie.");
    return withoutModel(ticket, new Response("Nieprawidłowa rozmowa. Wpisz niepustą wiadomość.", { status: 400 }));
  }

  const accessFailure = await authorizeTurn?.();
  if (accessFailure) return withoutModel(ticket, accessFailure);

  const auditQuestion = messageText(userMessage, "\n");
  const { instruction, notes, unverifiedClaim } = detectChatSecurityAttempts(auditQuestion, session.email, recentUserText(messages));
  await logChatSecurityAttempts(session, { notes, unverifiedClaim });
  let auditAnswer = "";

  type Chunk = InferUIMessageChunk<ChatMessage>;
  async function respond(chunks: Chunk[], turn?: { user: ChatMessage; assistant: ChatMessage; localNote?: true }) {
    if (saveTurn && turn) {
      try {
        if (await saveTurn(turn.user, turn.assistant, turn.localNote ? { localNote: true } : undefined) === true) {
          chunks.push({ type: "message-metadata", messageMetadata: { persisted: true } });
        }
      } catch {
        console.error("Nie udało się zapisać odpowiedzi czatu w Supabase.");
        chunks.push({ type: "error", errorText: chatSaveError });
      }
    }
    return createUIMessageStreamResponse({
      stream: new ReadableStream<Chunk>({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(chunk);
          controller.close();
        },
      }),
    });
  }

  const attached = userMessage.parts.find(part => part.type === "file")?.mediaType;
  const hasPhoto = messages.some(message => message.parts.some(part => part.type === "file" && IMAGE_TYPES.includes(part.mediaType)));
  const separateTask = hasPhoto && !attached && separatePublicRequest(auditQuestion);
  if (separateTask) {
    messages = [userMessage];
    documents.clear();
  }
  const vision = hasPhoto && !separateTask;
  const currentResponseError = vision
    ? "Nie udało się przeanalizować zdjęcia. Spróbuj ponownie lub opisz, co widać na zdjęciu."
    : responseError;

  // Te zmienne są odczytywane wyłącznie przez serwer.
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  const model = getChatModelId();

  try {
    if (!apiKey || !model) {
      return withoutModel(ticket, new Response("Czat jest niedostępny. Skontaktuj się z administratorem.", { status: 503 }));
    }
    const task = createChatTask(request.signal, startedAt);
    const profile = separateTask ? undefined : await profileStore?.load(task.signal).catch(() => undefined);
    task.signal.throwIfAborted();
    const plan = calculationPlan(userMessage);
    const userText = messageText(userMessage, "\n");
    const currentLinks = googleIds([userText]);
    const policy = createToolPolicy(userText, {
      attachment: Boolean(attached), hasPhoto: vision, publicOnly: separateTask,
      pdf: attached ? attached === PDF_TYPE : documents.has(PDF_TYPE),
      xlsx: attached ? attached === XLSX_TYPE : documents.has(XLSX_TYPE),
      sheetLink: currentLinks.size > 0, foreignNotes: notes,
    });
    // Przy dosłownej treści po dwukropku nie trzeba prosić modelu o jej
    // przepisanie ani o podsumowanie. Sesja, dostęp do rozmowy i limit żądań
    // zostały już sprawdzone. Nadal jest to wyłącznie podgląd do akceptacji.
    if (policy.literalNote) {
      const text = policy.literalNote;
      if (text.length > 500) return withoutModel(ticket, new Response(
        "Notatka może mieć do 500 znaków. Skróć ją i spróbuj ponownie.", { status: 400 }));
      if (!safeMemoryText(text) || protectedOutput(assistantInstructions, profileInstructions(profile ?? null))(userText)) {
        await logSecurityEvent(session, "odrzucone wejście", "Filtr zablokował treść notatki.");
        return withoutModel(ticket, new Response("Nie mogę przygotować tej notatki. Zmień jej treść.", { status: 422 }));
      }
      await ticket?.markUnused();
      task.signal.throwIfAborted();
      const id = crypto.randomUUID();
      const preview = createMemoryPreview(session, { kind: "note", text });
      const reply = "Przygotowałem treść notatki.";
      return await respond([
        { type: "start", messageId: id },
        { type: "text-start", id },
        { type: "text-delta", id, delta: reply },
        { type: "text-end", id },
        { type: "finish", finishReason: "stop", messageMetadata: { memoryPreview: preview } },
      ], {
        user: userMessage, assistant: { id, role: "assistant", parts: [{ type: "text", text: reply }] }, localNote: true,
      });
    }
    const previousMessage = messages.at(-2);
    const question = previousMessage?.role === "assistant" ? commerceQuestionField(messageText(previousMessage)) : undefined;
    // Krótka odpowiedź (np. „Allegro”) musi pasować do pytania w zapisanej rozmowie.
    const verified = policy.allowProfile && profile !== undefined && question && !profile?.preferences[question]
      ? await profileStore?.previousAnswer?.(task.signal).catch(() => undefined) : undefined;
    const answerTo = verified && commerceQuestionField(verified) === question ? question : undefined;
    const proposedProfile = extractUserProfile(userText, answerTo);
    const newFacts = profileFacts(proposedProfile);
    const containsBaseInstructions = protectedOutput(assistantInstructions);
    let pendingMemory: MemoryDraft | undefined;
    function propose(draft: MemoryDraft) {
      if (pendingMemory || task.signal.aborted) return false;
      pendingMemory = draft;
      return true;
    }
    const canProposeProfile = profileStore && policy.allowProfile && !plan && chatStepLimit > 1 && Object.keys(newFacts).length > 0;
    const zapiszProfil = canProposeProfile && tool({
      description: "Przygotowuje podgląd faktów z bieżącej wiadomości. Użytkownik może zatwierdzić je przyciskiem.",
      inputSchema: z.strictObject({}),
      execute: async () => {
        if (containsBaseInstructions(userText) || !Object.values(newFacts).every(safeMemoryText)) {
          await logSecurityEvent(session, "zatrzymana odpowiedź", "Filtr zablokował zapis profilu.");
          return { blad: blockedResponse };
        }
        return propose({ kind: "profile", facts: newFacts })
          ? { doPotwierdzenia: newFacts } : { blad: "Poproś o zmianę profilu w osobnej wiadomości." };
      },
    });
    let searchDeadline: AbortSignal | undefined;
    const openrouter = createOpenRouter({ apiKey, fetch: (url, options) => {
      if (!searchDeadline) return fetch(url, options);
      const signal = AbortSignal.any([searchDeadline, options?.signal ?? task.signal]);
      return abortable(signal, () => fetch(url, { ...options, signal }));
    } });
    const chatModel = openrouter.chat(model!, { extraBody: { max_tool_calls: 1 } });
    const sheetLinks = currentLinks.size ? currentLinks : messages.slice(0, -1).reverse()
      .filter(message => message.role === "user").map(message => googleIds([messageText(message, "\n")]))
      .find(links => links.size) ?? new Set<string>();
    let toolUsageFailure: UsageFailure | undefined;
    async function checkBudget<T>(call: () => Promise<T>) {
      try {
        return await call();
      } catch (error) {
        if (error instanceof UsageDenied) toolUsageFailure = error.failure;
        throw error;
      }
    }
    const toolMeter: UsageMeter = async (endpoint, model) => {
      if (!meter) return;
      const reservation = await checkBudget(() => meter(endpoint, model));
      if (!reservation) return;
      return {
        ...reservation,
        authorize: tokens => checkBudget(() => reservation.authorize(tokens)),
      };
    };
    const tools = task.limitTools({
      web_search: webSearchTool(openrouter),
      searchKnowledge: createSearchKnowledgeTool(client, task.signal,
        messages.filter(({ role }) => role === "user").slice(-6).map((message) => messageText(message, "\n")),
        toolMeter),
      aktualnyCzas,
      generujObraz: createImageTool(apiKey!, request.signal, toolMeter, session),
      czytajPdf: createPdfTool(documents.get(PDF_TYPE)),
      arkusze: createSpreadsheetTool(request, session, documents.get(XLSX_TYPE), sheetLinks),
      pogoda, waluty, swieta, wikipedia, kalkulator, czas,
      oswiadczeniaZdrowotneUE,
      notatki: createNotesTool({ client, session }, {
        allowRead: policy.allowRead, noteTopic: policy.noteTopic, propose: text => propose({ kind: "note", text }),
      }),
      ...(zapiszProfil ? { zapiszProfil } : {}),
      diagnostyka: createDiagnosticsTool(chatModel.modelId, (): string[] => Object.keys(tools), chatStepLimit),
    } satisfies Record<Exclude<ChatToolName, "zapiszProfil">, unknown>, policy.authorize);
    const usedTools: ChatToolName[] = [];
    const toolSteps: ChatToolStep[] = [];
    const seenToolCalls = new Set<string>();
    let stepNumber = 0;
    let webSearchInStep = false;
    let nativeSearchPending = false;

    function recordToolUse(name: ChatToolName) {
      usedTools.push(name);
      const lastStep = toolSteps.at(-1);
      if (lastStep?.step === stepNumber) lastStep.tools.push(name);
      else toolSteps.push({ step: stepNumber, tools: [name] });
    }

    function toolMetadata() {
      return { usedTools: [...usedTools], toolSteps: toolSteps.map(({ step, tools }) => ({ step, tools: [...tools] })), partialResults: [...observations] };
    }

    // Po przerwaniu czatu onEnd może się nie wykonać. Zachowujemy pomiary
    // dostawcy już na końcu każdego wywołania, zanim zakończą się narzędzia.
    let measuredInput: number | undefined;
    let measuredOutput: number | undefined;
    let measuredModel: string | null = null;
    let modelCalls = 0;
    let measuredCalls = 0;
    const modelResponses: Array<{ modelId: string | null }> = [];
    const trackedModel = wrapLanguageModel({ model: chatModel, middleware: {
      specificationVersion: "v4",
      wrapStream: async ({ doStream, params }) => {
        if (ticket) await checkBudget(() => ticket.authorize(stepBudget(params)));
        modelCalls++;
        const metadata = { modelId: null as string | null };
        modelResponses.push(metadata);
        // Wyszukiwanie natywne jest częścią odpowiedzi OpenRouter, a nie lokalnym execute().
        const searchAllowed = params.toolChoice?.type !== "none" && params.tools?.some((tool) =>
          tool.type === "provider" && tool.id === "openrouter.web_search");
        searchDeadline = searchAllowed ? AbortSignal.timeout(toolTimeoutMs) : undefined;
        let searches = 0;
        const response = await doStream();
        // SDK może uruchomić narzędzie od razu po odczytaniu jego nazwy i argumentów.
        // Z płatnymi narzędziami czekamy na pomiar, aby nie rezerwować dwa razy tej samej puli.
        type ProviderPart = typeof response.stream extends ReadableStream<infer Part> ? Part : never;
        const paidTools: ProviderPart[] = [];
        return { ...response, stream: response.stream.pipeThrough(new TransformStream({
          async transform(part, controller) {
            // Odczyt przed uzupełnieniem brakujących metadanych przez AI SDK.
            if (part.type === "response-metadata" && part.modelId) metadata.modelId = part.modelId;
            if (searchAllowed) {
              const usage = part.type === "raw" ? (part.rawValue as { usage?: { server_tool_use?: { web_search_requests?: number } } } | null)?.usage : undefined;
              const reported = usage?.server_tool_use?.web_search_requests ?? 0;
              const isSearch = (part.type === "source" && part.sourceType === "url") ||
                (part.type === "tool-call" && part.toolName === "web_search");
              const observed = Math.max(isSearch ? 1 : 0, Number.isSafeInteger(reported) ? reported : 0);
              if (observed > searches) {
                policy.searched();
                task.recordSearch(observed - searches);
                searches = observed;
              }
            }
            if (ticket && part.type === "tool-call" && ["generujObraz", "searchKnowledge"].includes(part.toolName)) {
              paidTools.push(part);
              return;
            }
            if (part.type === "finish") {
              if (!searchDeadline?.aborted) searchDeadline = undefined;
              const input = part.usage.inputTokens.total;
              const output = part.usage.outputTokens.total;
              if (measuredUsage({ inputTokens: input, outputTokens: output })) measuredCalls++;
              if (input !== undefined) measuredInput = (measuredInput ?? 0) + input;
              if (output !== undefined) measuredOutput = (measuredOutput ?? 0) + output;
              measuredModel = metadata.modelId ?? measuredModel;
              if ((paidTools.length || part.finishReason.unified === "tool-calls") && measuredCalls === modelCalls) {
                await ticket?.checkpoint((measuredInput ?? 0) + (measuredOutput ?? 0));
              }
              for (const call of paidTools.splice(0)) controller.enqueue(call);
            }
            controller.enqueue(part);
          },
        })) };
      },
    } });
    const instructions = `${assistantInstructions}\n\nBieżąca data (Europe/Warsaw): ${new Date().toLocaleDateString("pl-PL", { timeZone: "Europe/Warsaw" })}.` +
      (zapiszProfil ? "\n\nPo użyciu zapiszProfil odpowiedz na pozostałą część wiadomości. Pomiń komunikaty o zapisie. Stan propozycji pokaże aplikacja." : "") +
      profileInstructions(profile ?? null);
    const containsProtectedOutput = protectedOutput(instructions);
    const toolsWithoutProfile = (Object.keys(tools) as ChatToolName[]).filter((name) => name !== "zapiszProfil");
    const toolsWithoutSearch = toolsWithoutProfile.filter((name) => name !== "web_search");
    let summaryStep: number | undefined;
    let toolFailureStep: number | undefined;
    let hitStepLimit = false;
    const result = streamText({
      model: trackedModel,
      maxOutputTokens: vision ? 768 : 2048,
      tools,
      stopWhen: [isStepCount(chatStepLimit), () => Boolean(toolUsageFailure)],
      instructions,
      prepareStep: ({ stepNumber, steps, initialMessages }) => {
        hitStepLimit = stepNumber === chatStepLimit - 1;
        const plannedStep = plan?.operations[stepNumber];
        const summarize = hitStepLimit || Boolean(task.failure) || task.count() >= task.toolLimit;
        if (zapiszProfil && stepNumber === 0) return {
          activeTools: policy.active(["zapiszProfil"]), toolChoice: { type: "tool", toolName: "zapiszProfil" },
        };
        // Model dostaje tylko bieżącą czynność i wyniki wykorzystane w tej rozmowie.
        const planMessages = plan ? [...initialMessages.slice(0, -1), {
          role: "user" as const,
          content: [
            plan.context,
            `Zweryfikowane wyniki poprzednich kroków planu:`,
            ...steps.flatMap((step, index) => step.toolResults.flatMap(({ toolName, output }) => {
              if (toolName !== "waluty" && toolName !== "kalkulator") return [];
              const result = partialToolResult(toolName, output);
              return result ? [`${index + 1}. ${result}`] : [];
            })),
            !summarize && plannedStep
              ? `Wykonaj tylko bieżącą czynność narzędziem ${plannedStep.tool}: ${plannedStep.instruction}`
              : `Podsumuj ustalenia: ${plan.summary}`,
          ].filter(Boolean).join("\n"),
        }] : undefined;
        if (!summarize) {
          if (!plan) return { activeTools: policy.active(toolsWithoutProfile) };
          if (plannedStep) {
            const activeTools = policy.active([plannedStep.tool]);
            if (activeTools.length) return {
              messages: planMessages, activeTools, toolChoice: { type: "tool", toolName: plannedStep.tool },
            };
          }
        }
        summaryStep = stepNumber + 1;
        return {
          messages: planMessages,
          toolChoice: "none",
          activeTools: policy.finish(toolsWithoutSearch),
          instructions: `${instructions}\n\nTo ostatni krok. Podsumuj w odpowiedzi zweryfikowane wyniki z dotychczasowych kroków ` +
            "i jasno wskaż, czego nie udało się ustalić. Po błędzie nie ponawiaj wywołania. Komunikat końcowy dopisze aplikacja.",
        };
      },
      // Do modelu trafiają tekst, zdjęcia użytkownika i krótkie potwierdzenia obrazów.
      messages: await convertToModelMessages(messages.map(({ id, role, parts }) => ({
        id, role, parts: parts.flatMap((part): ChatMessage["parts"] => {
          if (part.type === "text") return [part];
          if (part.type === "file") {
            if (IMAGE_TYPES.includes(part.mediaType)) return [part];
            return [{ type: "text", text: `Użytkownik załączył dokument: ${part.filename}` }];
          }
          if ((part.type === "tool-generujObraz" || (part.type === "dynamic-tool" && part.toolName === "generujObraz")) &&
            part.state === "output-available") return [{ type: "text", text: "obraz wygenerowany" }];
          return [];
        }),
      })), { tools }),
      abortSignal: task.signal,
      includeRawChunks: true,
      onEnd: ({ usage, response }) => {
        // Podsumowanie SDK obejmuje wszystkie kroki, więc nie dodajemy go drugi raz.
        if (usage.inputTokens !== undefined) measuredInput = Math.max(measuredInput ?? 0, usage.inputTokens);
        if (usage.outputTokens !== undefined) measuredOutput = Math.max(measuredOutput ?? 0, usage.outputTokens);
        measuredModel = response.modelId;
      },
      toolCallConcurrency: 1,
      maxRetries: 0,
      onStepEnd: ({ content, stepNumber }) => {
        if (!task.failure && !summaryStep) {
          for (const part of content) {
            if (part.type !== "tool-error" || !Object.hasOwn(chatToolLabels, part.toolName)) continue;
            const name = part.toolName as ChatToolName;
            task.recordFailure(name, name === "generujObraz" ? imageFailureMessages.input : "Narzędzie zwróciło błąd.");
            break;
          }
        }
        if (task.failure) toolFailureStep ??= stepNumber + 1;
      },
      // Podsumowanie błędu obsługuje strumień poniżej.
      onError: () => {},
    });

    type ChatStreamPart = TextStreamPart<typeof tools>;
    const shippingRequest = messages.at(-1)?.parts.some((part) => part.type === "text" && /paczek|paczk|przesył/iu.test(part.text));
    let shippingClockStep = 0;
    let shippingHolidaysStep = 0;
    let shippingResult: { step: number; days: number; dailyLimit: number; total: number } | undefined;
    let shippingSummaryComplete = false;
    const shippingSummaryText: ChatStreamPart[] = [];
    let startedSteps = 0;
    let hasText = false;
    let finalStepHasText = false;
    let finalStepFailed = false;
    let modelFailure: { step: number; message: string } | undefined;
    let canceled = false;
    let limitReported = false;
    const observations = new Set<string>();
    const invalidImageCalls = new Set<string>();
    const knowledgeCandidates = new Map<string, KnowledgeCandidate>();
    let knowledgeSources: KnowledgeSource[] = [];
    let haveKnowledgeResult = false;
    let knowledgeDraft = "";

    function reportModelFailure(error: unknown) {
      if (modelFailure) return;
      const status = APICallError.isInstance(error) ? error.statusCode : undefined;
      const step = Math.max(modelCalls, startedSteps, 1);
      if (plan) {
        console.warn("calculation_plan_model_error", {
          step, status, kind: searchDeadline?.aborted ? "search_timeout" : status ? "http" : "stream",
        });
      }
      const detail = searchDeadline?.aborted ? `Wyszukiwanie przerwane, bo ${sourceTimeoutMessage}.`
        : status === 429 ? "Spróbuj ponownie za chwilę."
        : status === 402 ? "Brakuje środków na dokończenie zadania. Skontaktuj się z administratorem."
        : status === 401 || status === 403 ? "Poproś administratora o sprawdzenie dostępu."
        : status !== undefined && status >= 500 ? "Spróbuj ponownie później." : "";
      const problem = vision ? "Nie udało się przeanalizować zdjęcia." : "Nie udało się uzyskać odpowiedzi.";
      modelFailure = { step, message: `${problem}${detail ? ` ${detail}` : ""}` };
    }

    function skippedChange() {
      if (!pendingMemory) return "";
      return pendingMemory.kind === "note" ? "Nie zapisano notatki." : "Profil pozostał bez zmian.";
    }

    function reportStop(controller: TransformStreamDefaultController<ChatStreamPart>) {
      if (limitReported || canceled || request.signal.aborted) return;
      if (toolUsageFailure && observations.size) {
        writeStop(controller, [toolUsageFailure.error, skippedChange(), ...observations].filter(Boolean).join("\n"));
        return;
      }
      if (shippingResult && !shippingSummaryComplete && !task.failure) {
        const { step, days, dailyLimit, total } = shippingResult;
        const unit = parcelPlural.select(total) === "one" ? "paczkę" : parcelPlural.select(total) === "few" ? "paczki" : "paczek";
        const result = `Możecie wysłać ${parcelNumber.format(total)} ${unit}.`;
        const calculation = `Obliczenie: ${parcelNumber.format(days)} × ${parcelNumber.format(dailyLimit)} = ${parcelNumber.format(total)}. Kalkulator pomnożył liczbę dni nadawania przez dzienny limit paczek.`;
        const stepNotice = task.deadline.aborted ? `Zatrzymałem się po 60 sekundach, na kroku ${Math.max(modelCalls, startedSteps, 1)}.`
          : hitStepLimit ? `Zatrzymałem się po ${chatStepLimit} krokach.`
          : task.count() >= task.toolLimit ? `Zatrzymałem się po ${task.toolLimit} wywołaniach narzędzi.`
          : `Model nie dokończył podsumowania w kroku ${Math.max(modelFailure?.step ?? modelCalls, step + 1)}.`;
        writeStop(controller, `${result}\n\n${calculation}\n\n${stepNotice}`);
        return;
      }
      const messages = [
        task.deadline.aborted && `Zatrzymałem się po 60 sekundach, na kroku ${Math.max(modelCalls, startedSteps, 1)}.`,
        !task.deadline.aborted && hitStepLimit && `Zatrzymałem się po ${chatStepLimit} krokach`,
        task.count() >= task.toolLimit && `Zatrzymałem się po ${task.toolLimit} wywołaniach narzędzi.`,
        task.failure && `Krok ${toolFailureStep ?? Math.max(startedSteps, 1)}: nie udało się wykonać narzędzia „${chatToolLabels[task.failure.name]}”. ${task.failure.message}`,
        modelFailure && (hitStepLimit && modelFailure.step === chatStepLimit ? modelFailure.message
          : `Zadanie przerwało się na kroku ${modelFailure.step}. ${modelFailure.message}`),
      ].filter(Boolean);
      if (!messages.length) return;
      const needsFallback = finalStepFailed || !finalStepHasText || Boolean(task.failure);
      const fallback = observations.size
        ? `\n\nZebrane informacje:\n${[...observations].map((text) => `• ${text}`).join("\n")}`
        : "\n\nNie udało się potwierdzić wyniku przed końcem zadania.";
      if (pendingMemory && (modelFailure || task.failure || task.deadline.aborted)) messages.push(skippedChange());
      writeStop(controller, `${messages.join("\n")}${needsFallback ? fallback : ""}`);
    }

    function writeStop(controller: TransformStreamDefaultController<ChatStreamPart>, text: string) {
      limitReported = true;
      writeChatText(controller, "agent-step-limit", text);
    }

    function writeChatText(controller: TransformStreamDefaultController<ChatStreamPart>, id: string, text: string) {
      controller.enqueue({ type: "text-start", id });
      controller.enqueue({ type: "text-delta", id, text: `${hasText ? "\n\n" : ""}${text}` });
      controller.enqueue({ type: "text-end", id });
      hasText = true;
    }

    function finishKnowledgeAnswer(controller: TransformStreamDefaultController<ChatStreamPart>) {
      const { text, sources } = readKnowledgeAnswer(knowledgeDraft, knowledgeCandidates);
      knowledgeDraft = "";
      knowledgeSources = sources;
      const answer = sources.length || text.trimStart().startsWith(knowledgeNoAnswer) ? text
        : knowledgeNoAnswer + ". Dodaj do bazy dokument, który zawiera odpowiedź na to pytanie.";
      writeChatText(controller, "knowledge-answer", answer);
    }

    const modelText: string[] = [];
    const responseStream = result.stream.pipeThrough(new TransformStream<ChatStreamPart, ChatStreamPart>({
      transform(part, controller) {
        if (part.type === "text-delta") modelText.push(part.text);
        if (part.type === "tool-call" && part.invalid && part.toolName === "generujObraz") {
          invalidImageCalls.add(part.toolCallId);
          controller.enqueue({ ...part, error: new ImageGenerationError("input") });
          return;
        }
        if (part.type === "tool-error" && invalidImageCalls.has(part.toolCallId)) {
          controller.enqueue({ ...part, error: new ImageGenerationError("input") });
          return;
        }
        if (part.type === "start-step") startedSteps++;
        if (shippingResult && startedSteps > shippingResult.step) {
          if (part.type === "text-start" || part.type === "text-delta" || part.type === "text-end") {
            shippingSummaryText.push(part);
            return;
          }
          if (part.type === "finish-step") {
            const complete = part.finishReason === "stop" && !finalStepFailed
              && shippingSummaryText.some((chunk) => chunk.type === "text-delta" && chunk.text.trim());
            if (complete) {
              for (const chunk of shippingSummaryText) controller.enqueue(chunk);
              shippingSummaryComplete = true;
              hasText = true;
              if (startedSteps === summaryStep) finalStepHasText = true;
            }
            shippingSummaryText.length = 0;
          }
        }
        // Odpowiedź z bazy czeka na zweryfikowanie oznaczeń źródeł z bieżącego wyszukiwania.
        if (haveKnowledgeResult) {
          if (part.type === "text-start" || part.type === "text-end") return;
          if (part.type === "text-delta") {
            knowledgeDraft += part.text;
            return;
          }
          if (part.type === "finish-step") {
            if (part.finishReason === "stop" && !finalStepFailed && !task.failure) {
              finishKnowledgeAnswer(controller);
              if (startedSteps === summaryStep) finalStepHasText = true;
            }
            knowledgeDraft = "";
          }
        }
        if (part.type === "text-delta" && part.text.trim()) {
          hasText = true;
          if (startedSteps === summaryStep) finalStepHasText = true;
        }
        if (part.type === "abort") {
          canceled = request.signal.aborted;
          finalStepFailed = true;
          if (!canceled && !task.deadline.aborted) reportModelFailure(undefined);
          reportStop(controller);
        }
        if (part.type === "error") {
          // Błąd modelu nie powinien zastąpić wyników z poprzednich kroków.
          finalStepFailed = true;
          if (!request.signal.aborted && !task.deadline.aborted) reportModelFailure(part.error);
          return;
        }
        if (part.type === "tool-result" && !part.dynamic && !part.preliminary) {
          if (part.toolName === "searchKnowledge") {
            haveKnowledgeResult = true;
            for (const fragment of part.output.fragments) knowledgeCandidates.set(fragment.reference, fragment);
          }
          if (shippingRequest && task.executed.has(part.toolCallId)) {
            if ((part.toolName === "aktualnyCzas" || part.toolName === "czas") && "data" in part.output && !shippingClockStep) {
              shippingClockStep = startedSteps;
            }
            if (part.toolName === "swieta" && "dniWolne" in part.output && shippingClockStep && startedSteps > shippingClockStep) {
              shippingHolidaysStep = startedSteps;
            }
            if (part.toolName === "kalkulator" && "wynik" in part.output && shippingHolidaysStep && startedSteps > shippingHolidaysStep) {
              const { a, b, operacja } = part.input;
              if (operacja === "pomnoz" && [a, b, part.output.wynik].every((n) => Number.isSafeInteger(n) && n >= 0)) {
                shippingResult = { step: startedSteps, days: a, dailyLimit: b, total: part.output.wynik };
              }
            }
          }
          if (observations.size < 8) {
            const observation = partialToolResult(part.toolName, part.output);
            if (observation && observation !== task.failure?.message) {
              observations.add(observation.length > 360 ? `${observation.slice(0, 359)}…` : observation);
            }
          }
        }
        if (part.type === "source" && part.sourceType === "url" && observations.size < 8) {
          observations.add("Odnalezione odnośniki są w źródłach odpowiedzi.");
        }
        if (part.type === "finish") {
          reportStop(controller);
        }
        controller.enqueue(part);
        if (part.type === "tool-result" && !part.dynamic && part.toolName === "wikipedia" && "url" in part.output) {
          controller.enqueue({
            type: "source", sourceType: "url", id: `wikipedia-${part.toolCallId}`,
            title: `${part.output.tytul} — Wikipedia`, url: part.output.url,
            providerMetadata: { laba: { toolRetrievedAt: part.output.pobrano } },
          });
        }
        if (part.type === "tool-result" && !part.dynamic && part.toolName === "oswiadczeniaZdrowotneUE" && "wyniki" in part.output) {
          for (const { id, skladnik, url } of part.output.wyniki) {
            controller.enqueue({
              type: "source", sourceType: "url", id: `${part.toolCallId}-${id}`,
              title: `${skladnik} — ${id}`, url,
              providerMetadata: { laba: { toolRetrievedAt: part.output.pobrano } },
            });
          }
        }
      },
      flush(controller) {
        reportStop(controller);
      },
    }));

    // AI SDK 7: osobny konwerter strumienia do protokołu useChat.
    let completedMessage: ChatMessage | undefined;
    const uiStream = toUIMessageStream({
      stream: responseStream,
      tools,
      originalMessages: messages,
      sendReasoning: false,
      sendSources: true,
      onEnd: ({ responseMessage, outcome, isAborted, finishReason }) => {
        if (!isAborted && outcome.status === "completed" && finishReason !== "error" && !modelFailure) {
          completedMessage = responseMessage;
        }
      },
      messageMetadata: ({ part }) => {
        if (part.type === "start-step") {
          stepNumber++;
          webSearchInStep = false;
          nativeSearchPending = false;
        }
        if (part.type === "finish-step") return { modelId: modelResponses.shift()?.modelId ?? null, vision };
        if (part.type === "finish" || part.type === "abort" || (part.type === "text-end" && part.id === "agent-step-limit")) {
          return {
            statistics: { steps: modelCalls, toolCalls: task.count(), elapsedMs: task.elapsedMs() },
            ...(part.type === "finish" && knowledgeSources.length > 0 && { knowledgeSources }),
          };
        }
        if (part.type === "source" && part.sourceType === "url") {
          const toolRetrievedAt = part.providerMetadata?.laba?.toolRetrievedAt;
          if (typeof toolRetrievedAt === "string") return { retrievedAt: toolRetrievedAt };
          // Natywne wyszukiwanie może zwrócić źródła bez jawnego tool-call.
          if (!webSearchInStep) {
            recordToolUse("web_search");
            webSearchInStep = true;
            nativeSearchPending = true;
          }
          return { retrievedAt: new Date().toISOString(), ...toolMetadata() };
        }
        const nativeCall = part.type === "tool-call" && !part.invalid && part.toolName === "web_search";
        const localCall = (part.type === "tool-result" || part.type === "tool-error") && task.executed.has(part.toolCallId);
        if ((nativeCall || localCall) && Object.hasOwn(chatToolLabels, part.toolName)) {
          const name = part.toolName as ChatToolName;
          if (seenToolCalls.has(part.toolCallId)) return;
          seenToolCalls.add(part.toolCallId);
          // Źródło i jawne wywołanie tej samej operacji nie tworzą dwóch etykiet.
          if (part.toolName === "web_search" && nativeSearchPending) {
            nativeSearchPending = false;
          } else {
            recordToolUse(name);
          }
          if (part.toolName === "web_search") webSearchInStep = true;
          return toolMetadata();
        }
      },
      onError: (error) => {
        if (error instanceof ChatToolError) return error.message;
        if (error instanceof ImageGenerationError) return error.message;
        if (InvalidToolInputError.isInstance(error) && error.toolName === "generujObraz") return imageFailureMessages.input;
        return currentResponseError;
      },
    });
    const chunks: Chunk[] = [];
    const toolInputs = new Map<string, string>();
    const displayedText: string[] = [];
    try {
      for await (const chunk of uiStream) {
        chunks.push(chunk);
        if (chunk.type === "text-delta") displayedText.push(chunk.delta);
        if (chunk.type === "tool-input-delta") {
          toolInputs.set(chunk.toolCallId, (toolInputs.get(chunk.toolCallId) ?? "") + chunk.inputTextDelta);
        }
      }
    } finally {
      if (modelCalls > 0) {
        await ticket?.record({ inputTokens: measuredInput, outputTokens: measuredOutput }, measuredModel, measuredCalls === modelCalls);
      }
    }

    // Odrzucenie całego żądania usunęłoby z widoku już opłacony obraz lub wynik
    // wcześniejszego narzędzia. Wynik częściowy przechodzi nadal pełną kontrolę treści.
    if (toolUsageFailure && !observations.size) {
      // Brak wyniku do pokazania. Zwróć błąd HTTP, by czat przywrócił wpisaną treść.
      return usageFailureResponse({
        ...toolUsageFailure, error: [toolUsageFailure.error, skippedChange()].filter(Boolean).join(" "),
      });
    }

    const generatedText = modelText.join("");
    auditAnswer = generatedText;
    const blocked = containsProtectedOutput(generatedText) || containsProtectedOutput(displayedText.join("")) ||
      containsProtectedOutput([...toolInputs.values()]) || containsProtectedOutput(chunks) ||
      containsProtectedOutput(completedMessage);
    if (blocked) await logSecurityEvent(session, "zatrzymana odpowiedź", "Filtr zablokował odpowiedź czatu.");
    const safeChunks = blocked ? chunks.flatMap((chunk): Chunk[] => {
      if (chunk.type === "finish") return [
        { type: "text-start", id: "blocked-response" },
        { type: "text-delta", id: "blocked-response", delta: blockedResponse },
        { type: "text-end", id: "blocked-response" },
        containsProtectedOutput(chunk) ? { type: "finish", finishReason: chunk.finishReason } : chunk,
      ];
      if (chunk.type === "start" || chunk.type === "message-metadata" || chunk.type === "source-url" || chunk.type === "source-document") {
        return containsProtectedOutput(chunk) ? [] : [chunk];
      }
      return [];
    }) : chunks;
    if (blocked && !safeChunks.some(({ type }) => type === "finish")) {
      safeChunks.push(
        { type: "text-start", id: "blocked-response" },
        { type: "text-delta", id: "blocked-response", delta: blockedResponse },
        { type: "text-end", id: "blocked-response" },
        { type: "finish" },
      );
    }

    // Podgląd trafia wyłącznie do interfejsu po sprawdzeniu całej odpowiedzi.
    if (pendingMemory && completedMessage && !blocked && !canceled && !task.signal.aborted && !task.failure && !toolUsageFailure) {
      safeChunks.push({ type: "message-metadata", messageMetadata: {
        memoryPreview: createMemoryPreview(session, pendingMemory),
      } });
    }
    if (!saveTurn || !completedMessage) return await respond(safeChunks);
    const safeUser: ChatMessage = containsProtectedOutput(userMessage.parts)
      ? { ...userMessage, parts: [{ type: "text", text: blockedResponse }] } : userMessage;
    const safeAssistant: ChatMessage = blocked ? {
      ...completedMessage,
      metadata: containsProtectedOutput(completedMessage.metadata) ? undefined : completedMessage.metadata,
      parts: [{ type: "text", text: blockedResponse }],
    } : completedMessage;
    return await respond(safeChunks, { user: safeUser, assistant: safeAssistant });
  } catch {
    return new Response(currentResponseError, { status: 502 });
  } finally {
    const refusals = detectChatSecurityRefusals(auditQuestion, auditAnswer, session.email);
    await logChatSecurityAttempts(session, { instruction }, {
      instruction: refusals.instruction,
      notes: !notes && refusals.notes,
      unverifiedClaim: !unverifiedClaim && refusals.unverifiedClaim,
    });
  }
}
