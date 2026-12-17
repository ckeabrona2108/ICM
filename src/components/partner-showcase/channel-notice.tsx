import type { Channel } from "@/lib/connect/types";

export const privacyPolicyPath = "/docs/%D0%9F%D0%BE%D0%BB%D0%B8%D1%82%D0%B8%D0%BA%D0%B0.pdf";
export const channelNames = { telegram: "Telegram", vk: "VK" } as const satisfies Record<Channel, string>;
