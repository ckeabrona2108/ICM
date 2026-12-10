import assert from "node:assert/strict";
import test from "node:test";

import {
  checkSupportImage,
  composeSupportBody,
  parseSupportImageKey,
  sanitizeSupportBody,
  splitSupportBody,
  supportBodyPreview,
  supportImageUrl
} from "@/lib/support-attachments";
import { handleAppBotUpdate, pickSupportPhoto, type AppBotDeps } from "@/lib/telegram-app-bot";

const ME = "11111111-2222-4333-8444-555555555555";
const OTHER = "99999999-2222-4333-8444-555555555555";
const FILE = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const MY_KEY = `support/${ME}/${FILE}.webp`;
const OTHER_KEY = `support/${OTHER}/${FILE}.jpg`;

test("a body keeps text and screenshot markers apart", () => {
  const body = composeSupportBody("Не грузится обложка", [MY_KEY]);
  assert.equal(body, `Не грузится обложка\n[[img:${MY_KEY}]]`);
  assert.deepEqual(splitSupportBody(body), { text: "Не грузится обложка", images: [MY_KEY] });
  assert.equal(supportBodyPreview(body), "Не грузится обложка\n📎 Скриншот");
  assert.equal(supportBodyPreview(composeSupportBody("", [MY_KEY, MY_KEY.replace("webp", "png")])), "📎 Скриншоты: 2");
  assert.equal(supportBodyPreview("просто текст"), "просто текст");
  assert.equal(supportImageUrl(MY_KEY), `/api/support/images/${ME}/${FILE}.webp`);
});

test("only the sender's own screenshots survive, and no more than five", () => {
  const body = `Смотрите\n[[img:${MY_KEY}]]\n[[img:${OTHER_KEY}]]\n[[img:support/../x.jpg]]`;
  const clean = sanitizeSupportBody(body, ME);
  assert.deepEqual(splitSupportBody(clean).images, [MY_KEY]);
  assert.ok(!clean.includes(OTHER), "someone else's screenshot is dropped");
  const many = Array.from({ length: 7 }, (_, index) => `[[img:support/${ME}/${FILE.slice(0, -1)}${index}.jpg]]`).join("\n");
  assert.equal(splitSupportBody(sanitizeSupportBody(many, ME)).images.length, 5);
  assert.equal(parseSupportImageKey(`support/${ME}/../${FILE}.jpg`), null);
  assert.equal(parseSupportImageKey(`private/${ME}/${FILE}.jpg`), null);
});

test("an upload must really be a small picture, whatever type it claims", () => {
  const png = new Uint8Array(33);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 2, 0, 0, 0, 1, 0]);
  assert.deepEqual(checkSupportImage(png, "image/jpeg"), { ok: true, extension: "png" });
  assert.equal(checkSupportImage(new TextEncoder().encode("<svg onload=alert(1)>"), "image/png").ok, false);
  assert.equal(checkSupportImage(new Uint8Array(0), "image/png").ok, false);
  const huge = new Uint8Array(3 * 1024 * 1024 + 1);
  huge.set(png);
  assert.equal(checkSupportImage(huge, "image/png").ok, false);
});

const PRIVATE = { id: 5, type: "private" };
function deps(calls: string[]): AppBotDeps {
  return {
    miniAppUrl: (to) => `https://x.test/tg?to=${to}`,
    findUserByTelegram: async () => ({ id: ME, name: "Иван" }),
    listRecentReleases: async () => ({ releases: [], drafts: 0 }),
    listSmartLinks: async () => [],
    getBalance: async () => null,
    sendSupportMessage: async (_userId, ticketId, text) => {
      calls.push(`message:${ticketId}:${text}`);
      return "sent";
    },
    openSupportTicket: async (_userId, text) => {
      calls.push(`ticket:${text}`);
      return { id: "t" };
    },
    saveSupportPhoto: async (_userId, photo) => {
      calls.push(`photo:${photo.file_id}`);
      return MY_KEY;
    }
  };
}
const SIZES = [
  { file_id: "small", width: 90, height: 160 },
  { file_id: "mid", width: 720, height: 1280 },
  { file_id: "big", width: 1440, height: 2560 }
];

test("the bot keeps the biggest photo size that fits 1600 px", () => {
  assert.equal(pickSupportPhoto(SIZES)?.file_id, "mid");
  assert.equal(pickSupportPhoto([{ file_id: "only", width: 3000, height: 2000 }])?.file_id, "only");
  assert.equal(pickSupportPhoto([]), null);
});

test("a photo in the bot is offered to support and sent with its caption", async () => {
  const calls: string[] = [];
  const offer = await handleAppBotUpdate(
    { message: { message_id: 3, chat: PRIVATE, from: { id: 5 }, caption: "Ошибка при оплате", photo: SIZES } },
    deps(calls)
  );
  assert.match(String(offer?.text), /скриншот в поддержку/u);
  assert.match(String(offer?.text), /обложка/u);
  assert.equal(calls.length, 0);

  await handleAppBotUpdate(
    {
      callback_query: {
        id: "q",
        from: { id: 5 },
        data: "support_send",
        message: { message_id: 4, chat: PRIVATE, reply_to_message: { message_id: 3, caption: "Ошибка при оплате", photo: SIZES } }
      }
    },
    deps(calls)
  );
  assert.deepEqual(calls, ["photo:mid", `ticket:Ошибка при оплате\n[[img:${MY_KEY}]]`]);
});

test("a photo replying to a support message goes into that ticket", async () => {
  const calls: string[] = [];
  const ticket = "0a1b2c3d-1111-4222-8333-444455556666";
  await handleAppBotUpdate(
    {
      message: {
        message_id: 7,
        chat: PRIVATE,
        from: { id: 5 },
        photo: SIZES,
        reply_to_message: {
          message_id: 6,
          text: "Ответ поддержки",
          entities: [{ type: "text_link", url: `https://x.test/dashboard/support?ticket=${ticket}` }]
        }
      }
    },
    deps(calls)
  );
  assert.deepEqual(calls, ["photo:mid", `message:${ticket}:[[img:${MY_KEY}]]`]);
});
