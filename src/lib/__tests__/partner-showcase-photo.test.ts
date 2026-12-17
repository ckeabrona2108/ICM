import assert from "node:assert/strict";
import test from "node:test";

import { parseShowcasePhotoPath, showcasePhotoPath, MAX_SHOWCASE_PHOTO_BYTES } from "@/lib/partner-showcase-photo";
import { readShowcasePhotoUpload } from "@/lib/partner-showcase-photo-storage";
import { portfolioSchema, profileSchema } from "@/lib/partner-showcase-schema";

const fakePartnerId = "22222222-2222-4222-8222-222222222222";
const localImage = showcasePhotoPath(fakePartnerId, `${"a".repeat(64)}.png`);
const photo = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR42mNgAAIAAAUAAen63NgAAAAASUVORK5CYII=", "base64");

function requestPhoto(bytes: Buffer, contentType = "image/png", contentLength?: number) {
  const headers = new Headers({ "content-type": contentType });
  if (contentLength != null) headers.set("content-length", String(contentLength));
  return new Request("http://127.0.0.1/api/partner/showcase/media", {
    method: "POST",
    headers,
    body: new Uint8Array(bytes)
  });
}

test("showcase schemas accept only scoped local image paths and existing external links", () => {
  assert.deepEqual(parseShowcasePhotoPath(localImage), { partnerId: fakePartnerId, fileName: `${"a".repeat(64)}.png` });
  assert.equal(parseShowcasePhotoPath(`${localImage}?draft=1`), null);
  assert.equal(parseShowcasePhotoPath("/api/somewhere-else/photo.png"), null);
  const profile = {
    slug: "demo-profile", brandName: "Studio", summary: "Demo", specialties: ["Студия звукозаписи"],
    logoUrl: localImage, coverUrl: "https://example.test/cover.jpg", photos: [localImage]
  };
  assert.equal(profileSchema.safeParse(profile).success, true);
  assert.equal(profileSchema.safeParse({ ...profile, coverUrl: "/files/secret.png" }).success, false);
  const portfolio = { title: "Work", url: localImage, rightsConfirmed: true };
  assert.equal(portfolioSchema.safeParse({ ...portfolio, kind: "image" }).success, true);
  assert.equal(portfolioSchema.safeParse({ ...portfolio, kind: "video" }).success, false);
});

test("showcase upload validates actual image signature, dimensions and streamed size", async () => {
  const valid = await readShowcasePhotoUpload(requestPhoto(photo));
  assert.ok("extension" in valid);
  assert.equal(valid.extension, "png");

  const forgedFile = await readShowcasePhotoUpload(requestPhoto(Buffer.from("<svg></svg>")));
  assert.ok("status" in forgedFile);
  assert.equal(forgedFile.status, 415);

  const tooWide = Buffer.from(photo);
  tooWide.writeUInt32BE(5000, 16);
  const boundedDimensions = await readShowcasePhotoUpload(requestPhoto(tooWide));
  assert.ok("status" in boundedDimensions);
  assert.equal(boundedDimensions.status, 422);

  const tooLarge = Buffer.alloc(MAX_SHOWCASE_PHOTO_BYTES + 1);
  const boundedBytes = await readShowcasePhotoUpload(requestPhoto(tooLarge, "image/png", 12));
  assert.ok("status" in boundedBytes);
  assert.equal(boundedBytes.status, 413);
});
