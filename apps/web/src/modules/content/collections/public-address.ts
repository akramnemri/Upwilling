import type { CollectionConfig } from "payload";

type StoredFile = { filename?: unknown; url?: unknown };
type StoredMedia = StoredFile & {
  prefix?: unknown;
  _objectKey?: unknown;
  sizes?: Record<string, StoredFile | null | undefined> | null;
};

/** The object's key in the bucket, as the storage plugin writes it: optional folders, then the file name. */
function publicAddress(origin: string, folders: readonly unknown[], filename: string): string {
  const path = [...folders, filename]
    .filter((part): part is string => typeof part === "string" && part !== "")
    .flatMap((part) => part.split("/"))
    .filter((segment) => segment !== "")
    .map(encodeURIComponent)
    .join("/");
  return `${origin}/${path}`;
}

/**
 * Gives a collection's files, and their resized versions, an address on the public bucket (ADR-008, Task 5.9) instead
 * of `/api/media/file/…`. Computed at each read, never stored. The site containers have no R2 credentials, so the
 * storage plugin, which could do the same, is off there.
 *
 * **Public files only.** Payload no longer checks anything once a browser has such an address.
 */
export function withPublicAddress(
  collection: CollectionConfig,
  origin: string | undefined,
): CollectionConfig {
  if (origin === undefined) {
    return collection;
  }
  const rewrite = (doc: StoredMedia): StoredMedia => {
    const folders = [doc.prefix, doc._objectKey];
    const withUrl = <File extends StoredFile>(file: File): File =>
      typeof file.filename === "string" && file.filename !== ""
        ? { ...file, url: publicAddress(origin, folders, file.filename) }
        : file;
    return {
      ...withUrl(doc),
      ...(doc.sizes
        ? {
            sizes: Object.fromEntries(
              Object.entries(doc.sizes).map(([name, size]) => [name, size && withUrl(size)]),
            ),
          }
        : {}),
    };
  };
  return {
    ...collection,
    hooks: {
      ...collection.hooks,
      afterRead: [
        ...(collection.hooks?.afterRead ?? []),
        ({ doc }: { doc: StoredMedia }) => rewrite(doc),
      ],
    },
  };
}
