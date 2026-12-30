// Ograniczenie działa również przy przesyłaniu w częściach bez Content-Length.
export async function readBoundedJson(request: Request, maxBytes: number): Promise<unknown> {
  const size = Number(request.headers.get("content-length"));
  if (size > maxBytes) throw new RangeError("Przekroczony rozmiar danych.");
  if (!request.body) throw new SyntaxError("Brak danych.");
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        void reader.cancel().catch(() => undefined);
        throw new RangeError("Przekroczony rozmiar danych.");
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(text + decoder.decode());
}
