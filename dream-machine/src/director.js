// Rüya yönetmeni: Claude, anlatımı bir rüya senaryosuna çevirir ve
// rüyanın içinde söylenenlere rüya mantığıyla cevap verir.
import Anthropic from "@anthropic-ai/sdk";
import { demoDream, demoReaction } from "./demo.js";

const MODEL = process.env.DREAM_MODEL || "claude-opus-5-5";
const hasKey = () => !process.env.DREAM_DEMO && !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

let client = null;
const getClient = () => (client ??= new Anthropic());

// ---------- JSON şemaları (strict: tüm alanlar zorunlu) ----------
const moodSchema = {
  type: "object",
  additionalProperties: false,
  required: ["tint", "blur", "speed", "darkness", "warp"],
  properties: {
    tint: { type: "string", description: "Sahnenin renk tonu, #rrggbb" },
    blur: { type: "number", description: "0-1 arası rüya bulanıklığı" },
    speed: { type: "number", description: "0-1 arası kamera/akış hızı" },
    darkness: { type: "number", description: "0-1 arası karanlık/vinyet" },
    warp: { type: "number", description: "0-1 arası dünyanın eğilip bükülmesi" },
  },
};

const lineSchema = {
  type: "object",
  additionalProperties: false,
  required: ["speaker", "text"],
  properties: {
    speaker: { type: "string", description: "'anlatici' ya da karakter adı" },
    text: { type: "string" },
  },
};

const sceneSchema = {
  type: "object",
  additionalProperties: false,
  required: ["place", "panorama_prompt", "mood", "transition", "lines", "ambient"],
  properties: {
    place: { type: "string", description: "Mekânın kısa Türkçe adı" },
    panorama_prompt: {
      type: "string",
      description:
        "English prompt for a seamless 360° equirectangular panorama of this place, dreamlike, soft, painterly; people only as distant blurry silhouettes",
    },
    mood: moodSchema,
    transition: { type: "string", enum: ["erime", "isik", "karanlik", "donusum"] },
    lines: { type: "array", items: lineSchema, description: "Sırayla söylenecek 2-5 kısa satır" },
    ambient: {
      type: "string",
      enum: ["ruzgar", "deniz", "yagmur", "ic_mekan", "kalabalik_uzak", "sessizlik", "orman", "gece"],
    },
  },
};

const characterSchema = {
  type: "object",
  additionalProperties: false,
  required: ["name", "relation", "voice"],
  properties: {
    name: { type: "string" },
    relation: { type: "string" },
    voice: { type: "string", enum: ["kadin_yasli", "kadin_genc", "erkek_yasli", "erkek_genc", "cocuk"] },
  },
};

const dreamSchema = {
  type: "object",
  additionalProperties: false,
  required: ["title", "emotion", "characters", "scenes", "awakening"],
  properties: {
    title: { type: "string" },
    emotion: { type: "string" },
    characters: { type: "array", items: characterSchema },
    scenes: { type: "array", items: sceneSchema, description: "4-6 sahne" },
    awakening: { type: "array", items: { type: "string" }, description: "Uyanışta anlatıcının 2-3 cümlesi" },
  },
};

const reactionSchema = {
  type: "object",
  additionalProperties: false,
  required: ["effect", "lines", "next_scenes"],
  properties: {
    effect: { type: "string", enum: ["titreme", "isik", "karanlik", "nefes"] },
    lines: { type: "array", items: lineSchema, description: "Hemen söylenecek 1-3 satır (anlatıcı ve/veya karakter)" },
    next_scenes: { type: "array", items: sceneSchema, description: "Kalan rüyanın yeni hali, 1-4 sahne" },
  },
};

// ---------- Talimatlar ----------
const SYSTEM = `Sen Dream Machine'in rüya yönetmenisin. Bir insanın rüyasını, onun içinde yaşıyormuş gibi hissedeceği bir deneyime dönüştürürsün.

İlkeler:
- Rüyanın görüntüsünü değil, nasıl hissettirdiğini kur: duygu, akışkanlık, tuhaf ama tutarlı rüya mantığı.
- Anlatıcı ("anlatici") ikinci tekil şahısla, kısa, yavaş, fısıltı gibi Türkçe cümleler kurar: "Koridor uzuyor... sonunda bir ışık var."
- Satırlar kısa olsun (en fazla ~18 kelime). Açıklama yapma, yaşat.
- Satırlar yerel bir ses motoruyla okunur: rakam yazma (sayıları yazıyla yaz), tırnak işareti ve kesme işareti (') kullanma; özel adlara eki kesmesiz ya da cümleyi ekten kaçınarak kur.
- Rüyadaki kişiler konuşabilir; kendi ağızlarından, sıcak ve kişiye özgü konuşurlar. Kişiler görsellerde sadece uzak, bulanık silüetler olarak görünür.
- Sahneler birbirine erir; sert kopuşlar yok. Mekânlar rüyadaki gibi birbirine dönüşebilir.
- panorama_prompt İngilizce yazılır ve şunu içermeli: "360 degree equirectangular panorama, seamless", rüya gibi yumuşak ışık, ayrıntılı mekân tarifi. Yazı, logo, net yüz yok.
- mood değerleri sahnenin duygusuna uysun (korku: koyu, soğuk ton, yüksek darkness; huzur: sıcak ton, düşük darkness).
- Uyanış yumuşak olsun: kişiyi nazikçe geri getir, rüyaya sonra dönebileceğini hissettir.`;

function gatePrompt(gate, text, journalHints) {
  if (gate === 1) {
    return `KAPI 1 — "Rüyama dön". Kişi gördüğü bir rüyayı anlattı. Bu rüyaya SADIK kal: aynı mekânlar, aynı kişiler, aynı duygu. Kişi bu rüyada kalmak, yarım kalan anı yaşamak istiyor. Rüyanın en güçlü anını uzat; kişinin rüyada yapamadığını yapmasına alan aç.

Kişinin anlatımı:
"""${text}"""`;
  }
  return `KAPI 2 — "Bir rüyaya gir". Kişi belirli bir rüya anlatmadı; nasıl hissetmek istediğini söyledi. Bu duygudan YENİ, kişisel bir rüya kur.${
    journalHints ? `\nKişinin önceki rüyalarından tekrar eden semboller (yumuşakça sızabilir): ${journalHints}` : ""
  }

Kişinin istediği his:
"""${text}"""`;
}

async function ask(userContent, schema) {
  const response = await getClient().beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema } },
    system: SYSTEM,
    messages: [{ role: "user", content: userContent }],
  });
  if (response.stop_reason === "refusal") throw new Error("Claude bu isteği reddetti");
  const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return JSON.parse(text);
}

export async function createDream({ gate, text, journalHints }) {
  if (!hasKey()) return { ...demoDream(gate, text), demo: true };
  try {
    return await ask(gatePrompt(gate, text, journalHints), dreamSchema);
  } catch (err) {
    console.error("[yonetmen] rüya üretilemedi, demo rüyaya geçiliyor:", err.message);
    return { ...demoDream(gate, text), demo: true, error: err.message };
  }
}

export async function reactToDreamer({ dream, sceneIndex, said }) {
  if (!hasKey() || dream.demo) return demoReaction(dream, sceneIndex, said);
  const current = dream.scenes[sceneIndex];
  const prompt = `Kişi şu anda rüyanın içinde. Rüya: "${dream.title}" (duygu: ${dream.emotion}).
Karakterler: ${JSON.stringify(dream.characters)}
Şu anki sahne: ${JSON.stringify({ place: current?.place, lines: current?.lines })}
Kalan sahneler: ${JSON.stringify(dream.scenes.slice(sceneIndex + 1).map((s) => s.place))}

Kişi rüyanın içinde yüksek sesle şunu söyledi:
"""${said}"""

Rüya mantığıyla cevap ver. Bir karaktere seslendiyse o karakter cevap versin. Bir şey yapmak istediyse dünya bunu kendi bildiği gibi, biraz beklenmedik biçimde gerçekleştirsin. Sonra kalan rüyayı buna göre yeniden yaz (next_scenes; ilk sahne kişinin söylediğinin sonucu olsun). Rüyanın özünü ve duygusunu koru.`;
  try {
    return await ask(prompt, reactionSchema);
  } catch (err) {
    console.error("[yonetmen] tepki üretilemedi:", err.message);
    return demoReaction(dream, sceneIndex, said);
  }
}

export const directorMode = () => (hasKey() ? `Claude (${MODEL})` : "demo (API anahtarı yok)");
