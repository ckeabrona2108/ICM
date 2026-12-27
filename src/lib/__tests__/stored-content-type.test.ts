import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { safeStoredContentType } from "@/lib/stored-content-type";

test("a web page saved as a picture is never served as a page", () => {
  assert.equal(safeStoredContentType("previews/u/cover.png", "text/html"), "image/png");
  assert.equal(safeStoredContentType("uploads/u/TRACK.MP3", "text/html"), "audio/mpeg");
  for (const type of ["text/html", "image/svg+xml", "application/xhtml+xml", "application/ttml+xml", "text/javascript", null]) {
    assert.equal(safeStoredContentType("uploads/u/file.html", type), "application/octet-stream");
    assert.equal(safeStoredContentType("uploads/u/constructor", type), "application/octet-stream");
  }
  assert.equal(safeStoredContentType("uploads/u/no-extension", "image/jpeg; charset=x"), "image/jpeg");
});

test("the type is signed with the upload link and never read from the address", () => {
  assert.match(readFileSync("src/lib/s3.ts", "utf8"), /signableHeaders: new Set\(\["content-type"\]\)/u);
  const route = readFileSync("src/app/api/uploads/object/[...key]/route.ts", "utf8");
  assert.doesNotMatch(route, /searchParams\.get\("contentType"\)/u);
  assert.equal(route.match(/"X-Content-Type-Options": "nosniff"/gu)?.length, 3);
});
