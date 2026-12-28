import { describe, expect, it } from "vitest";

import { parseVideoLink } from "./video-link";

const YOUTUBE = "https://www.youtube.com/watch?v=abcdefghijk";

describe("parseVideoLink", () => {
  it.each([
    ["https://www.youtube.com/watch?v=abcdefghijk&t=12s&si=tracking", YOUTUBE],
    ["https://youtu.be/abcdefghijk?si=tracking", YOUTUBE],
    ["https://m.youtube.com/watch?v=abcdefghijk", YOUTUBE],
    ["https://www.youtube-nocookie.com/embed/abcdefghijk", YOUTUBE],
    [" https://youtube.com/shorts/abcdefghijk ", YOUTUBE],
    ["https://vimeo.com/123456789", "https://vimeo.com/123456789"],
    ["https://vimeo.com/123456789/0a1b2c3d4e?share=copy", "https://vimeo.com/123456789/0a1b2c3d4e"],
  ])("accepts %s and keeps the video only", (address, href) => {
    expect(parseVideoLink(address)?.href).toBe(href);
  });

  it.each([
    "http://www.youtube.com/watch?v=abcdefghijk",
    "https://www.youtube.com/@channel",
    "https://www.youtube.com/watch?v=<script>",
    "https://youtube.com.example.test/watch?v=abcdefghijk",
    "https://example.test/?u=https://youtu.be/abcdefghijk",
    "https://vimeo.com/channels/staffpicks",
    "javascript:alert(1)",
    "",
    null,
    42,
  ])("refuses %s", (address) => {
    expect(parseVideoLink(address)).toBeNull();
  });
});
