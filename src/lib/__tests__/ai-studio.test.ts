import assert from "node:assert/strict";
import test from "node:test";

import {
  formatAiTokenAmount,
  formatTokenUsdValue,
  getAiStudioSubscriptionBonusTokensByTariffId,
  getAiStudioEntitlements,
  hasAiStudioAccess,
  resolveAiStudioGenerationCostTokens,
  resolveAiStudioPlan
} from "@/lib/ai-studio";

test("professional subscriber gets PRO access and limits", () => {
  const input = {
    isSubscribed: true,
    subscribeLevel: "professional" as const,
    expiresAt: new Date(Date.now() + 86_400_000)
  };

  assert.equal(resolveAiStudioPlan(input), "PRO");
  assert.equal(hasAiStudioAccess(input), true);

  const entitlements = getAiStudioEntitlements(input);
  assert.equal(entitlements.monthlyBonusTokens, 2000);
  assert.equal(entitlements.dailyLimits.imagesPerDay, 20);
  assert.equal(entitlements.dailyLimits.audioPerDay, 10);
  assert.equal(entitlements.dailyLimits.videoPerDay, 5);
  assert.equal(entitlements.dailyLimits.chatMessagesPerDay, 100);
  assert.equal(entitlements.fileLimits.videoMb, 200);
});

test("enterprise and premium map to ENTERPRISE access", () => {
  const premium = {
    isSubscribed: true,
    subscribeLevel: "premium" as const,
    expiresAt: new Date(Date.now() + 86_400_000)
  };
  const enterprise = {
    isSubscribed: true,
    subscribeLevel: "enterprise" as const,
    expiresAt: new Date(Date.now() + 86_400_000)
  };

  assert.equal(resolveAiStudioPlan(premium), "ENTERPRISE");
  assert.equal(resolveAiStudioPlan(enterprise), "ENTERPRISE");
  assert.equal(getAiStudioEntitlements(enterprise).dailyLimits.imagesPerDay, null);
  assert.equal(getAiStudioEntitlements(enterprise).fileLimits.videoMb, 1024);
});

test("expired or inactive subscriptions lose access", () => {
  const expired = {
    isSubscribed: true,
    subscribeLevel: "professional" as const,
    expiresAt: new Date(Date.now() - 86_400_000)
  };
  const inactive = {
    isSubscribed: false,
    subscribeLevel: "enterprise" as const,
    expiresAt: new Date(Date.now() + 86_400_000)
  };

  assert.equal(resolveAiStudioPlan(expired), "FREE");
  assert.equal(resolveAiStudioPlan(inactive), "FREE");
  assert.equal(hasAiStudioAccess(expired), false);
  assert.equal(getAiStudioEntitlements(inactive).monthlyBonusTokens, 0);
});

test("token formatting stays human readable", () => {
  assert.equal(formatAiTokenAmount(4850).replace(/\s/g, ""), "4850");
  assert.equal(formatTokenUsdValue(10000), "$10.00");
});

test("subscription tokens are a monthly allowance, yearly plans included", () => {
  assert.equal(getAiStudioSubscriptionBonusTokensByTariffId("pro", "monthly"), 2000);
  assert.equal(getAiStudioSubscriptionBonusTokensByTariffId("enterprise", "monthly"), 4000);
  assert.equal(getAiStudioSubscriptionBonusTokensByTariffId("pro", "yearly"), 2000);
  assert.equal(getAiStudioSubscriptionBonusTokensByTariffId("enterprise", "yearly"), 4000);
  assert.equal(getAiStudioSubscriptionBonusTokensByTariffId("standard", "monthly"), 0);
});

test("video duration pricing matches the AI Studio matrix", () => {
  // Video price = model cost per second at the chosen resolution × duration × 1000 × AI_VIDEO_PRICE_FACTOR (0.4), up to 5.
  assert.equal(
    resolveAiStudioGenerationCostTokens({
      section: "video",
      modelCode: "kling/v4/text-to-video",
      modelPriceTokens: 790,
      parameters: { Duration: "5 sec" }
    }),
    315
  );
  assert.equal(
    resolveAiStudioGenerationCostTokens({
      section: "video",
      modelCode: "google/gemini-omni-flash/v1.2/text-to-video",
      modelPriceTokens: 140,
      parameters: { Duration: "10 sec" }
    }),
    330
  );
  // 1080p costs more than 720p: Kling 4.0 is $0.235/s at 1080p.
  assert.equal(
    resolveAiStudioGenerationCostTokens({
      section: "video",
      modelCode: "kling/v4/text-to-video",
      modelPriceTokens: 790,
      parameters: { Duration: "5 sec", Quality: "1080p" }
    }),
    470
  );
  // A resolution the model does not offer is priced as the one actually sent (the cheapest from 480p up).
  assert.equal(
    resolveAiStudioGenerationCostTokens({
      section: "video",
      modelCode: "kling/v4/flash/text-to-video",
      modelPriceTokens: 470,
      parameters: { Duration: "5 sec", Quality: "1080p" }
    }),
    190
  );
  assert.equal(
    resolveAiStudioGenerationCostTokens({
      section: "image",
      modelCode: "flux-pro/v1.1-ultra",
      modelPriceTokens: 60
    }),
    60
  );
});
