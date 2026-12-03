// Rüya yönetmeni: Claude, anlatımı bir rüya senaryosuna çevirir ve
// rüyanın içinde söylenenlere rüya mantığıyla cevap verir.
// Model sağlayıcısı (Claude ya da yerel Ollama) src/llm.js içinde seçilir.
import { demoDream, demoReaction } from "./demo.js";
import { ready, label, askJSON, askImageJSON, imageCheckEnabled } from "./llm.js";

const hasKey = ready;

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
  required: ["place", "anchors", "panorama_prompt", "mood", "transition", "lines", "ambient"],
  properties: {
    place: { type: "string", description: "Mekânın kısa Türkçe adı" },
    anchors: {
      type: "array",
      items: { type: "string" },
      description:
        "3-6 concrete visual elements this place MUST show, in English, taken from the dreamer's own words when they gave any (e.g. 'blue wooden door', 'grandmother's kitchen table', 'sea visible through the window'). No feelings, only things you can see.",
    },
    panorama_prompt: {
      type: "string",
      description:
        "English prompt for a seamless 360° equirectangular panorama of this place. Photorealistic, real photograph, natural light; must name every anchor explicitly; people only as distant blurry silhouettes",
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
- Kişinin cinsiyetini bilmiyorsun: cinsiyet belirten hitap kullanma. Anlatıcı karakter değildir, speaker'ı "anlatici" olur; characters listesine yalnızca rüyadaki gerçek kişiler girer ve konuşan her kişi orada olmalı.
- Satırlar yerel bir ses motoruyla okunur: rakam yazma (sayıları yazıyla yaz), tırnak işareti ve kesme işareti (') kullanma; özel adlara eki kesmesiz ya da cümleyi ekten kaçınarak kur.
- Rüyadaki kişiler konuşabilir; kendi ağızlarından, sıcak ve kişiye özgü konuşurlar. Kişiler görsellerde sadece uzak, bulanık silüetler olarak görünür.
- Sahneler birbirine erir; sert kopuşlar yok. Mekânlar rüyadaki gibi birbirine dönüşebilir.
- Görüntü kişinin anlattığına SADIK olmalı: kişinin söylediği somut her şey (renk, nesne, mekân, saat, hava) önce anchors listesine, sonra panorama_prompt'a girer. Kişinin söylemediği büyük bir şeyi görüntüye ekleme.
- panorama_prompt İngilizce yazılır, önce mekânı ve anchors'ı açıkça sayar, sonra şunu içerir: "photorealistic 360 degree equirectangular panorama, seamless, real photograph, natural light, high detail". Rüya hissi ışıktan ve atmosferden gelsin (sis, yumuşak ışık), resmin çizim gibi olmasından değil. Yazı, logo, net yüz yok.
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

const ask = (text, schema) => askJSON({ system: SYSTEM, text, schema, effort: "medium" });

// ---------- Küçük modellerin tipik hatalarını toparla (Claude'da da zararsız) ----------
const NARRATOR = /^(anlat[ıi]c[ıi]|narrator)$/i;
function guessVoice(name) {
  const n = name.toLocaleLowerCase("tr");
  if (/anneanne|babaanne|nine|büyükanne|teyze|hala|yaşlı kadın/.test(n)) return "kadin_yasli";
  if (/dede|büyükbaba|amca|dayı|yaşlı adam/.test(n)) return "erkek_yasli";
  if (/çocuk|bebek|küçük/.test(n)) return "cocuk";
  if (/baba|abi|ağabey|adam|oğlan|kardeş/.test(n)) return "erkek_genc";
  return "kadin_genc";
}
function fixLines(lines, chars) {
  for (const l of lines || []) {
    const sp = String(l.speaker || "").trim();
    if (!sp || NARRATOR.test(sp)) { l.speaker = "anlatici"; continue; }
    let c = chars.find((x) => x.name.toLocaleLowerCase("tr") === sp.toLocaleLowerCase("tr"));
    if (!c) chars.push((c = { name: sp, relation: "", voice: guessVoice(sp) })); // konuşan ama listede olmayan kişi
    l.speaker = c.name;
  }
}
export function tidyDream(d) {
  d.characters ||= [];
  for (const sc of d.scenes || []) fixLines(sc.lines, d.characters);
  if (!d.title || /^kap[ıi]\s*\d/i.test(d.title)) d.title = d.scenes?.[0]?.place || "Rüya";
  const aw = (d.awakening || []).filter((t) => String(t).trim().split(/\s+/).length >= 4);
  d.awakening = aw.length >= 2 ? aw : ["Rüya yavaşça çekiliyor... nefesin seni geri getiriyor.",
    "Gözlerini açtığında burası hâlâ seninle. İstediğin zaman geri dönebilirsin."];
  return d;
}

export async function createDream({ gate, text, journalHints }) {
  if (!hasKey()) return { ...demoDream(gate, text), demo: true };
  try {
    return tidyDream(await ask(gatePrompt(gate, text, journalHints), dreamSchema));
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
    const r = await ask(prompt, reactionSchema);
    fixLines(r.lines, dream.characters ||= []);
    for (const sc of r.next_scenes || []) fixLines(sc.lines, dream.characters);
    return r;
  } catch (err) {
    console.error("[yonetmen] tepki üretilemedi:", err.message);
    return demoReaction(dream, sceneIndex, said);
  }
}

// ---------- Görüntü denetimi ----------
// Claude üretilen panoramaya bakar, sahnenin olmazsa olmaz öğeleriyle karşılaştırır; tutmazsa düzeltilmiş tarif verir.
const checkSchema = {
  type: "object",
  additionalProperties: false,
  required: ["ok", "missing", "wrong", "revised_prompt"],
  properties: {
    ok: { type: "boolean", description: "Görüntü sahneyi yeterince sadık gösteriyor mu" },
    missing: { type: "array", items: { type: "string" }, description: "Görüntüde olmayan olmazsa olmaz öğeler" },
    wrong: { type: "array", items: { type: "string" }, description: "Görüntüde olup sahneyle çelişen belirgin şeyler" },
    revised_prompt: { type: "string", description: "ok=false ise yeniden üretim için düzeltilmiş İngilizce tarif; ok=true ise boş" },
  },
};

export const canCheckImages = imageCheckEnabled;

export async function checkPanorama(image, { place, anchors = [], prompt }) {
  return askImageJSON({ image, schema: checkSchema, text: `Bu, bir rüya sahnesi için üretilmiş 360° panorama (equirectangular; kenarlar ve tavan/zemin bozuk görünebilir, bunu sorun sayma).
Sahne: ${place || "-"}
Olmazsa olmaz öğeler: ${anchors.length ? anchors.join("; ") : "(belirtilmemiş)"}
Üretimde kullanılan tarif: ${prompt}

Görüntü bu sahneyi ve öğeleri gösteriyor mu? Öğelerin çoğu varsa ve görüntü mekânla çelişmiyorsa ok=true. Önemli bir öğe yoksa ya da mekân bambaşkaysa ok=false; o zaman eksikleri en başta, açıkça adlandıran, 360° panorama ve fotogerçekçi ifadelerini koruyan düzeltilmiş bir İngilizce tarif yaz.` });
}

export const directorMode = label;
