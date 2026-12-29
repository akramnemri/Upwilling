import { COURSE_IMAGE_TYPES } from "../definitions";

/** A file already in the course, as the import needs it. */
export type KnownFile = {
  readonly id: number;
  readonly filename: string;
  readonly mimeType: string;
};

/** The file's name at the end of a path or an address, Windows paths included. */
export function baseName(path: string): string {
  const name = path.split(/[/\\]/).at(-1) ?? "";
  try {
    return decodeURIComponent(name).normalize("NFC");
  } catch {
    // A « % » that encodes nothing.
    return name.normalize("NFC");
  }
}

export const isImage = ({ mimeType }: KnownFile): boolean =>
  (COURSE_IMAGE_TYPES as readonly string[]).includes(mimeType);

/**
 * The file of the course with this name: the exact one, else the only one that differs by its capitals, else the only
 * one Payload renamed. When another course already has a `schema.png`, Payload stores this one as `schema-1.png`.
 */
export function findFile(files: readonly KnownFile[], wanted: string): KnownFile | undefined {
  const named = (matches: (filename: string) => boolean) =>
    files.filter(({ filename }) => matches(filename.normalize("NFC")));
  const [exact] = named((filename) => filename === wanted);
  if (exact !== undefined) {
    return exact;
  }
  const lower = wanted.toLowerCase();
  const dot = lower.lastIndexOf(".");
  const [stem, extension] = dot < 0 ? [lower, ""] : [lower.slice(0, dot), lower.slice(dot)];
  const renamed = (filename: string) => {
    const name = filename.toLowerCase();
    return (
      name.startsWith(`${stem}-`) &&
      name.endsWith(extension) &&
      /^\d+$/.test(name.slice(stem.length + 1, name.length - extension.length))
    );
  };
  for (const candidates of [named((name) => name.toLowerCase() === lower), named(renamed)]) {
    if (candidates.length > 0) {
      return candidates.length === 1 ? candidates[0] : undefined;
    }
  }
  return undefined;
}
