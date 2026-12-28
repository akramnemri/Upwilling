import type { CollectionAfterReadHook, CollectionConfig } from "payload";
import { describe, expect, it } from "vitest";

import { withPublicAddress } from "./public-address";

const COLLECTION: CollectionConfig = { slug: "media", fields: [] };

function read(doc: object): unknown {
  const hook = withPublicAddress(COLLECTION, "https://media.example.test").hooks?.afterRead?.[0];
  return hook?.({ doc } as Parameters<CollectionAfterReadHook>[0]);
}

describe("withPublicAddress", () => {
  it("changes nothing without an address", () => {
    expect(withPublicAddress(COLLECTION, undefined)).toBe(COLLECTION);
  });

  it("points a file and its sizes to the bucket, folders included", () => {
    expect(
      read({
        filename: "été 1.png",
        url: "/api/media/file/x",
        prefix: "a/b",
        _objectKey: "k",
        sizes: { large: { filename: "l.webp", url: null }, share: { filename: null, url: null } },
      }),
    ).toMatchObject({
      url: "https://media.example.test/a/b/k/%C3%A9t%C3%A9%201.png",
      sizes: {
        large: { url: "https://media.example.test/a/b/k/l.webp" },
        share: { filename: null, url: null },
      },
    });
  });

  it("leaves a document read without its file name as it is", () => {
    expect(read({ alt: "x" })).toEqual({ alt: "x" });
  });
});
