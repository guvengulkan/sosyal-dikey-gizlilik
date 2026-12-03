// Dil modeli sağlayıcıları. Rüya yönetmeni ve görüntü denetimi buradan geçer; hangisinin kullanılacağını
// .env içindeki DIRECTOR_PROVIDER seçer:
//   anthropic (varsayılan) — Claude, ANTHROPIC_API_KEY gerekir
//   ollama                 — bilgisayarında çalışan yerel model (https://ollama.com), anahtar gerekmez
// İkisi de aynı JSON şemalarını döndürür; uygulamanın geri kalanı farkı bilmez.
import Anthropic from "@anthropic-ai/sdk";

const env = (k, d = "") => process.env[k] || d;
export const provider = () => (env("DIRECTOR_PROVIDER", "anthropic").toLowerCase() === "ollama" ? "ollama" : "anthropic");

// ---------------------------------------------------------------- Claude
const CLAUDE_MODEL = () => env("DREAM_MODEL", "claude-opus-5-5");
let client = null;
const claude = () => (client ??= new Anthropic());

async function claudeJSON({ system, content, schema, effort = "medium", maxTokens = 16000 }) {
  const response = await claude().beta.messages.create({
    model: CLAUDE_MODEL(),
    max_tokens: maxTokens,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort, format: { type: "json_schema", schema } },
    ...(system ? { system } : {}),
    messages: [{ role: "user", content }],
  });
  if (response.stop_reason === "refusal") throw new Error("Claude bu isteği reddetti");
  return JSON.parse(response.content.filter((b) => b.type === "text").map((b) => b.text).join(""));
}

// ---------------------------------------------------------------- Ollama (yerel)
const OLLAMA_URL = () => env("OLLAMA_URL", "http://127.0.0.1:11434").replace(/\/$/, "");
const OLLAMA_MODEL = () => env("OLLAMA_MODEL", "gemma3:4b");
const OLLAMA_VISION_MODEL = () => env("OLLAMA_VISION_MODEL", OLLAMA_MODEL());

async function ollamaJSON({ system, text, images, schema, model }) {
  const messages = [];
  if (system) messages.push({ role: "system", content: system });
  messages.push({ role: "user", content: text, ...(images ? { images } : {}) });
  const r = await fetch(`${OLLAMA_URL()}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model, messages, stream: false,
      format: schema, // Ollama yapılandırılmış çıktı: cevap bu JSON şemasına uyar
      // 4 GB kartta ses motoruyla paylaşılır: iş bitince model bellekten çıksın (OLLAMA_KEEP_ALIVE ile değişir)
      keep_alive: env("OLLAMA_KEEP_ALIVE", "0"),
      options: { temperature: 0.8, num_ctx: 8192 },
    }),
    signal: AbortSignal.timeout(10 * 60_000),
  });
  if (!r.ok) throw new Error(`Ollama ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const data = await r.json();
  return JSON.parse(data.message?.content || "{}");
}

// ---------------------------------------------------------------- ortak arayüz
/** Sağlayıcı kullanılabilir mi (Claude için anahtar var mı; Ollama her zaman denenir, hata verirse demoya düşülür). */
export function ready() {
  if (process.env.DREAM_DEMO) return false;
  if (provider() === "ollama") return true;
  return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

export function label() {
  if (!ready()) return provider() === "ollama" ? "demo" : "demo (API anahtarı yok)";
  return provider() === "ollama" ? `yerel model (Ollama: ${OLLAMA_MODEL()})` : `Claude (${CLAUDE_MODEL()})`;
}

/** Görüntü denetimi açık mı. Ollama'da varsayılan kapalı: küçük kartta ses motoruyla aynı anda GPU'ya sığmaz. */
export function imageCheckEnabled() {
  if (!ready()) return false;
  const v = env("IMAGE_CHECK", "auto").toLowerCase();
  if (v === "on") return true;
  if (v === "off") return false;
  return provider() === "anthropic";
}

/** Metin → şemaya uyan JSON. */
export function askJSON({ system, text, schema, effort }) {
  if (provider() === "ollama") return ollamaJSON({ system, text, schema, model: OLLAMA_MODEL() });
  return claudeJSON({ system, content: text, schema, effort });
}

/** Görüntü + metin → şemaya uyan JSON. */
export function askImageJSON({ image, text, schema }) {
  if (provider() === "ollama") {
    return ollamaJSON({ text, images: [image.toString("base64")], schema, model: OLLAMA_VISION_MODEL() });
  }
  const mediaType = image[0] === 0x89 ? "image/png" : image[0] === 0x52 ? "image/webp" : "image/jpeg";
  return claudeJSON({
    content: [
      { type: "image", source: { type: "base64", media_type: mediaType, data: image.toString("base64") } },
      { type: "text", text },
    ],
    schema, effort: "low", maxTokens: 4000,
  });
}
