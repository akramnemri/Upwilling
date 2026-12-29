/** A long lesson is 30 KB: this is about 15,000 words. */
export const MAX_MARKDOWN_BYTES = 100 * 1024;

export type MarkdownText =
  { readonly ok: true; readonly text: string } | { readonly ok: false; readonly problem: string };

const TOO_LARGE = "Fichier trop lourd : 100 Ko de texte au maximum. Découpez la leçon.";

/** The text sent by the browser. Reading stops at the limit, whatever the announced size. */
export async function readMarkdown(
  body: ReadableStream<Uint8Array> | null | undefined,
): Promise<MarkdownText> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (body) {
    const reader = body.getReader();
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      size += part.value.byteLength;
      if (size > MAX_MARKDOWN_BYTES) {
        await reader.cancel();
        return { ok: false, problem: TOO_LARGE };
      }
      chunks.push(part.value);
    }
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
    // A Word document or an image can be valid UTF-8 by chance, but not without this character.
    return text.includes("\0")
      ? { ok: false, problem: "Ce fichier n’est pas un texte Markdown." }
      : { ok: true, text };
  } catch {
    return {
      ok: false,
      problem: "Ce fichier n’est pas un texte en UTF-8. Enregistrez-le avec l’encodage UTF-8.",
    };
  }
}
