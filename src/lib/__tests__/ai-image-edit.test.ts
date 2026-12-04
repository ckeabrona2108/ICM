// @ts-nocheck
import assert from "node:assert/strict";
import test from "node:test";

import { resolveAiStudioGenerationCostTokens } from "@/lib/ai-studio";
import { buildStudioModelInput, imageEditExtraTokens, imageModelCanEdit } from "@/lib/ai-studio-fal-models";

const photo = "https://s3.example.test/a.png";
const photo2 = "https://s3.example.test/b.png";

test("photos switch an image model to its edit endpoint", () => {
  const nano = buildStudioModelInput({ modelId: "google/nano-banana-2.1", prompt: "убери шапку", imageUrls: [photo] });
  assert.equal(nano.endpointId, "google/nano-banana-2.1/edit");
  assert.deepEqual(nano.input.image_urls, [photo]);

  const seedream = buildStudioModelInput({ modelId: "bytedance/seedream/v5.5/text-to-image", prompt: "сделай ночь", imageUrls: [photo, photo2] });
  assert.equal(seedream.endpointId, "bytedance/seedream/v5.5/edit");
  assert.deepEqual(seedream.input.image_urls, [photo, photo2]);

  const ideogram = buildStudioModelInput({ modelId: "ideogram/v4.5", prompt: "другой фон", imageUrls: [photo, photo2] });
  assert.equal(ideogram.endpointId, "ideogram/v4.5/edit");
  assert.equal(ideogram.input.image_url, photo);
  assert.deepEqual(ideogram.input.reference_image_urls, [photo2]);
});

test("without photos the text-to-image endpoint stays", () => {
  const nano = buildStudioModelInput({ modelId: "google/nano-banana-2.1", prompt: "обложка", imageUrls: [] });
  assert.equal(nano.endpointId, "google/nano-banana-2.1");
  assert.equal(nano.input.image_urls, undefined);
});

test("models without an edit endpoint cannot take photos", () => {
  assert.equal(imageModelCanEdit("google/nano-banana-2.1"), true);
  assert.equal(imageModelCanEdit("blackforestlabs/flux-3/text-to-image"), false);
  assert.equal(imageModelCanEdit("krea/v3/text-to-image"), false);
  const flux = buildStudioModelInput({ modelId: "blackforestlabs/flux-3/text-to-image", prompt: "x", imageUrls: [photo] });
  assert.equal(flux.endpointId, "blackforestlabs/flux-3/text-to-image");
});

test("Seedream bills each attached photo, Nano Banana does not", () => {
  assert.equal(imageEditExtraTokens("bytedance/seedream/v5.5/text-to-image", 2), 24);
  assert.equal(imageEditExtraTokens("google/nano-banana-2.1", 3), 0);
  assert.equal(
    resolveAiStudioGenerationCostTokens({
      section: "image",
      modelCode: "bytedance/seedream/v5.5/text-to-image",
      modelPriceTokens: 30,
      referenceImageCount: 1
    }),
    42
  );
  assert.equal(
    resolveAiStudioGenerationCostTokens({ section: "image", modelCode: "google/nano-banana-2.1", modelPriceTokens: 60, referenceImageCount: 1 }),
    60
  );
});

test("Ideogram in Ultra costs more, as the provider bills high quality at $0.22", () => {
  const cost = (Quality) =>
    resolveAiStudioGenerationCostTokens({ section: "image", modelCode: "ideogram/v4.5", modelPriceTokens: 100, parameters: { Quality } });
  assert.equal(cost("Fast"), 100);
  assert.equal(cost("Ultra"), 250);
});
