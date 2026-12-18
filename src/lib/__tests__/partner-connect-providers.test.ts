import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { boundedJson, matchesSecret, telegramEvent, vkEvent, downloadLimit, documentLimits } from "@/lib/connect/provider-events";
import { openFile, sendDocument, seal, unseal, channelEnabled, type Connection } from "@/lib/connect/providers";

const from = { id:123, first_name:"Alex", is_bot:false };
const msg = { from,chat:{type:"private",id:123}, message_id:7, text:"hi" };

test("Telegram normalizes private messages, callbacks and edits across bots",()=>{
  const data = {update_id:1234,message:msg};
  const first = telegramEvent("bot-a",data)!;
  assert.equal(first.peer,"123");
  assert.equal(first.eventId,telegramEvent("bot-b",data)?.eventId);
  assert.notEqual(first.channelId,telegramEvent("bot-b",data)?.channelId);
  assert.equal(telegramEvent("bot-a",{update_id:1235,edited_message:msg})?.edited,true);
  assert.equal(telegramEvent("bot-a",{...data,message:{...msg,chat:{id:123,type:"group"}}}),null);
  const event = telegramEvent("bot-a",{update_id:1250,callback_query:{id:"55",from,data:"select",message:{...msg,from:{is_bot:true}}}});
  assert.equal(event?.text,"select");
  assert.equal(event?.messageId,"callback-55");
});

test("oversized files retain Telegram metadata and refuse transfer before any IO",async()=>{
  const document = {file_id:"ref",file_unique_id:"wrong",file_size:downloadLimit+1,file_name:"mix.wav",mime_type:"audio/wav"};
  const file = telegramEvent("bot",{update_id:1,message:{...msg,document}})?.attachment;
  assert.deepEqual(file,{fileId:"ref",size:downloadLimit+1,name:"mix.wav",mime:"audio/wav"});
  await assert.rejects(openFile("bot",file!.fileId,file!.size),/облачное/);
  await assert.rejects(sendDocument("bot","123",new ReadableStream(),"demo",documentLimits.vk+1),/облачное/);
});

test("VK accepts private messages and text button actions only for the corresponding peer",()=>{
  const message = {id:0,conversation_message_id:3,from_id:42,peer_id:42,text:"Подтвердить",payload:'{"action":"approve"}'};
  const data = {event_id:"abc",type:"message_new",object:{message}};
  assert.equal(vkEvent("vk",data)?.text,"approve");
  assert.equal(vkEvent("vk",{...data,type:"message_edit"})?.text,"Подтвердить");
  assert.equal(vkEvent("vk",{...data,object:{message:{...message,peer_id:55}}}),null);
});

test("webhook secret and body size are enforced even without Content-Length",async()=>{
  assert.equal(matchesSecret("same","same"),true);
  assert.equal(matchesSecret("same","diff"),false);
  assert.equal(matchesSecret(undefined,""),false);
  const request = new Request("https://example.test",{method:"POST",body:'{"hi":1}'});
  assert.equal(await boundedJson(request.clone(),4),null);
  assert.deepEqual(await boundedJson(request,20),{hi:1});
});

test("sealed tokens are bound to channel id and independent flags fail closed",()=>{
  const previous = process.env;
  try {
    process.env = {...previous,PARTNERS_V2_ENABLED:"true",PARTNER_CONNECT_KEY:randomBytes(32).toString("base64"),
      PARTNER_CONNECT_ORIGIN:"https://example.test",PARTNER_CONNECT_TELEGRAM_ENABLED:"true",PARTNER_CONNECT_VK_ENABLED:"false"};
    assert.ok(channelEnabled("telegram"));
    assert.equal(channelEnabled("vk"),false);
    const credentials = {token:"private-token",secret:"private-secret"};
    const row:Connection = {channel:"telegram",id:"a",credentials:seal("a",credentials),status:"connected",challenge:null,external_id:"42"};
    assert.ok(!row.credentials.includes(credentials.token));
    assert.deepEqual(unseal(row),credentials);
    assert.throws(()=>unseal({...row,id:"b"}));
    delete process.env.PARTNER_CONNECT_KEY;
    assert.equal(channelEnabled("telegram"),false);
  } finally { process.env = previous; }
});
