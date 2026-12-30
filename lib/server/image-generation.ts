import { generateImage, jsonSchema, tool } from "ai";
import { imageModelWithResponseMetadata } from "./image-model.ts";
import type { GeneratedImage } from "../images.ts";
import { classifyImageError, ImageGenerationError } from "./image-errors.ts";
import type { AuthSession } from "./auth.ts";
import { logSecurityEvent } from "./security-store.ts";
import { UsageDenied, type UsageMeter } from "./rate-limit.ts";
import { ChatToolError, imageTimeoutMs } from "./chat-task.ts";

import { assistantInstructions } from "./assistant-persona.ts";
import { blockedResponse, protectedOutput } from "./output-validation.ts";

const containsProtectedOutput = protectedOutput(assistantInstructions);

export function validateImagePrompt(value: unknown) {
  if (value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === 1 && "prompt" in value && typeof value.prompt === "string" &&
    value.prompt.trim() && Array.from(value.prompt).length <= 500) {
    return { success: true as const, value: { prompt: value.prompt.trim() } };
  }
  return { success: false as const, error: new Error("Wpisz opis obrazu: od 1 do 500 znaków.") };
}

export async function generatePicture({ apiKey, prompt, signal, meter }: {
  apiKey: string; prompt: string; signal: AbortSignal; meter?: UsageMeter;
}): Promise<GeneratedImage> {
  const timeout = AbortSignal.timeout(imageTimeoutMs);
  const startedAt = Date.now();
  try {
    const imageModel = imageModelWithResponseMetadata(apiKey);
    const ticket = await meter?.("image", imageModel.model.modelId);
    await ticket?.authorize(Buffer.byteLength(prompt) + 4096 + 128);
    const result = await generateImage({
      model: imageModel.model, prompt, n: 1, maxRetries: 0,
      abortSignal: AbortSignal.any([signal, timeout]),
    });
    if (result.usage) await ticket?.record(result.usage, imageModel.getModelId());
    if (!result.image.mediaType.startsWith("image/")) throw new ImageGenerationError("format");
    return {
      url: `data:${result.image.mediaType};base64,${result.image.base64}`,
      mediaType: result.image.mediaType, modelId: imageModel.getModelId(),
    };
  } catch (error) {
    if (error instanceof UsageDenied) throw error;
    // Limit narzędzia w czacie może upłynąć tuż przed lokalnym limitem modelu.
    const failure = timeout.aborted || signal.reason?.name === "TimeoutError" ? new ImageGenerationError("timeout")
      : signal.aborted ? new ImageGenerationError("cancelled") : classifyImageError(error);
    // Bez treści opisu, klucza, obrazu i surowej odpowiedzi dostawcy.
    console.warn("image_generation_failed", {
      code: failure.code, status: failure.httpStatus, elapsedMs: Date.now() - startedAt,
    });
    throw failure;
  }
}

export function createImageTool(apiKey: string, signal: AbortSignal, meter?: UsageMeter, session?: AuthSession) {
  return tool({
    description: "Generuje jeden obraz na podstawie opisu (do 500 znaków). Użyj, gdy użytkownik prosi o stworzenie grafiki, ilustracji lub obrazu. Zachowaj opis użytkownika; nie rozbudowuj go ponad limit 500 znaków. Obraz automatycznie pojawi się w rozmowie. Nie kopiuj danych obrazu ani linku base64 do odpowiedzi.",
    inputSchema: jsonSchema<{ prompt: string }>({
      type: "object", properties: { prompt: { type: "string", minLength: 1, maxLength: 500 } },
      required: ["prompt"], additionalProperties: false,
    }, { validate: validateImagePrompt }),
    execute: async ({ prompt }, { abortSignal }) => {
      if (containsProtectedOutput(prompt)) {
        if (session) await logSecurityEvent(session, "zatrzymana odpowiedź", "Filtr zablokował opis obrazu.");
        throw new ChatToolError(blockedResponse);
      }
      return generatePicture({ apiKey, prompt, meter, signal: abortSignal ? AbortSignal.any([signal, abortSignal]) : signal });
    },
    toModelOutput: () => ({ type: "text", value: "obraz wygenerowany" }),
  });
}
