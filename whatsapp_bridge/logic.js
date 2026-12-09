import { jidNormalizedUser, normalizeMessageContent } from "@whiskeysockets/baileys";

export function toJid(chatId) {
  const id = String(chatId).trim().replace(/@c\.us$/, "@s.whatsapp.net"); // legacy @c.us format
  if (id.includes("@")) return id;
  const digits = id.replace(/\D/g, "");
  if (!digits) throw new Error("invalid chat_id");
  return `${digits}@s.whatsapp.net`;
}

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

// plain text, or an image (base64) with the message as caption
export function buildContent({ message, image }) {
  if (!image) return { text: String(message) };
  const buf = Buffer.from(String(image), "base64");
  if (!buf.length || buf.length > MAX_IMAGE_BYTES) throw new Error("image must be between 1 byte and 5 MB");
  return { image: buf, caption: String(message ?? "") };
}

const MEDIA_TYPES = {
  imageMessage: "image",
  videoMessage: "video",
  audioMessage: "audio",
  documentMessage: "document",
  stickerMessage: "sticker",
};

// incoming message -> { text, message_type, ctx }, or null when there is nothing to forward.
// Media without caption gets a placeholder like "[image]" so automations can see a reply arrived.
export function describeMessage(message) {
  const msg = normalizeMessageContent(message);
  const text = msg?.conversation ?? msg?.extendedTextMessage?.text;
  if (text) return { text, message_type: "text", ctx: msg.extendedTextMessage?.contextInfo };
  const key = Object.keys(MEDIA_TYPES).find((k) => msg?.[k]);
  if (!key) return null;
  const message_type = MEDIA_TYPES[key];
  return { text: msg[key].caption || `[${message_type}]`, message_type, ctx: msg[key].contextInfo };
}

// privacy: only chats the user added in HA reach HA
export const shouldForward = (forward, ids) => forward.some((c) => ids.includes(toJid(c)));

// true when the replied-to message came from this linked account (what the bridge sent)
export function quotedFromMe({ ctx, sentIds, mine, isGroup, fromMe }) {
  if (!ctx?.stanzaId) return false;
  if (sentIds.has(ctx.stanzaId)) return true;
  if (ctx.participant) return mine.map(jidNormalizedUser).includes(jidNormalizedUser(ctx.participant));
  return !isGroup && !fromMe; // private chat without a quoted sender, e.g. after a restart: the other person answers us
}

// exponential backoff for reconnects: hammering WhatsApp every few seconds risks a ban
export const reconnectDelay = (attempt) => Math.min(5000 * 2 ** attempt, 300_000);

// WhatsApp bans numbers that send floods, so cap runaway automations
export function makeLimiter(max, windowMs, now = Date.now) {
  const times = [];
  return () => {
    const t = now();
    while (times.length && times[0] <= t - windowMs) times.shift();
    if (times.length >= max) return false;
    times.push(t);
    return true;
  };
}
