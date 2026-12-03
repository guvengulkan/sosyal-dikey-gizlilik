// Dream Machine akışı: karşılama → kapı → anlatma → uykuya dalış → rüya → uyanış
import { DreamView } from "./dream.js";
import { DreamAudio } from "./audio.js";

const $ = (s) => document.querySelector(s);
const sleep = (ms, signal) => new Promise((r) => { const t = setTimeout(r, ms); signal?.addEventListener("abort", () => { clearTimeout(t); r(); }); });

const view = new DreamView($("#dream"));
const audio = new DreamAudio();
audio.onWaiting = (w) => { if (state?.inDream) view.hold(w); }; // ses hâlâ hazırlanıyorsa rüya "bekler"
const veil = $("#veil");

const state = { gate: 1, dream: null, index: 0, textures: new Map(), inDream: false, lineCtl: null, reacting: false, wakeRequested: false };
if (location.hash === "#debug") window.dm = { view, state }; // geliştirme için

function show(id) {
  document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("visible", s.id === id));
}
function setVeil(kind) { veil.className = kind || ""; }

// ---------- Başlangıç ----------
fetch("/api/status").then((r) => r.json()).then((s) => {
  $("#status").textContent = `yönetmen: ${s.director} · görüntü: ${s.panorama} · ses: ${s.tts}`;
  if (String(s.director).startsWith("demo")) $("#demo-warn").hidden = false;
}).catch(() => {});
view.setMood({ tint: "#6f5fc0", blur: 0.5, darkness: 0.4, warp: 0.3, speed: 0.2 });

$("#btn-start").onclick = async () => {
  await audio.init();
  audio.setAmbient("gece", { darkness: 0.5 });
  audio.fadeTo(0.5, 6);
  show("s-gates");
};

document.querySelectorAll(".gate").forEach((b) => (b.onclick = () => openNarrate(Number(b.dataset.gate))));
$("#btn-back").onclick = () => show("s-gates");

async function openNarrate(gate) {
  state.gate = gate;
  $("#narrate-hint").textContent = gate === 1
    ? "Rüyanı anlat. Nerede olduğunu, kimlerin orada olduğunu, en çok neyi hissettiğini… Hatırladığın kadarı yeter."
    : "Bu gece nasıl hissetmek istiyorsun? Birkaç kelime yeter.";
  $("#narration").placeholder = gate === 1
    ? "Çocukluk evimdeydim, koridor bitmiyordu. Mutfakta anneannem vardı, arka kapıyı açınca deniz çıktı…"
    : "hafif… özgür… biri bana sarılsın…";
  $("#narration").value = "";
  const j = $("#journal"); j.innerHTML = "";
  if (gate === 1) {
    try {
      const list = (await (await fetch("/api/journal")).json()).filter((d) => d.gate === 1).slice(0, 6);
      if (list.length) {
        j.insertAdjacentHTML("beforeend", `<p class="tiny">ya da daha önceki bir rüyana dön:</p>`);
        for (const d of list) {
          const b = document.createElement("button");
          b.textContent = `☾ ${d.title} — ${new Date(d.createdAt).toLocaleDateString("tr-TR")}`;
          b.onclick = () => fallAsleep({ returnTo: d.id });
          j.append(b);
        }
      }
    } catch {}
  }
  show("s-narrate");
  setTimeout(() => $("#narration").focus(), 800);
}

// ---------- Sesle anlatma ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let narrRec = null;
$("#btn-mic").onclick = () => {
  if (!SR) { alert("Bu tarayıcı konuşma tanımayı desteklemiyor. Chrome'u dene ya da yazarak anlat."); return; }
  if (narrRec) { narrRec.stop(); return; }
  const rec = (narrRec = new SR());
  rec.lang = "tr-TR"; rec.continuous = true; rec.interimResults = true;
  const base = $("#narration").value;
  rec.onresult = (e) => {
    let txt = "";
    for (let i = 0; i < e.results.length; i++) txt += e.results[i][0].transcript;
    $("#narration").value = (base ? base + " " : "") + txt;
  };
  rec.onend = () => { narrRec = null; $("#btn-mic").classList.remove("on"); $("#btn-mic").textContent = "🎙 Sesle anlat"; };
  rec.start();
  $("#btn-mic").classList.add("on");
  $("#btn-mic").textContent = "● dinliyorum… (durdurmak için tıkla)";
};

$("#btn-sleep").onclick = () => {
  const text = $("#narration").value.trim();
  if (!text) { $("#narration").focus(); return; }
  narrRec?.stop();
  fallAsleep({ text });
};

// ---------- Panoramalar ----------
function panoramaUrl(scene, i, kind = "panorama") {
  const q = new URLSearchParams({ seed: (state.dream.seed || 1) + i, prompt: scene.panorama_prompt,
    place: scene.place || "", anchors: (scene.anchors || []).join("|") });
  return `/api/${kind}?${q}`;
}
const depths = new Map();
/** Derinlik haritası panoramadan sonra üretilir; gecikirse görüntü düz başlar. */
async function depthFor(i, maxMs = 10000) {
  const scene = state.dream?.scenes[i];
  if (!scene) return null;
  if (!depths.has(scene.panorama_prompt)) depths.set(scene.panorama_prompt, view.loadDepth(panoramaUrl(scene, i, "panorama-depth")));
  return Promise.race([depths.get(scene.panorama_prompt), sleep(maxMs).then(() => null)]);
}
function prefetch(i) {
  const scene = state.dream?.scenes[i];
  if (!scene) return null;
  const key = scene.panorama_prompt;
  if (!state.textures.has(key)) {
    const p = view.loadTexture(panoramaUrl(scene, i)).catch(() => null); // hata → prosedürel rüya
    state.textures.set(key, p);
    p.then((t) => t && depthFor(i)); // panorama gelince derinliği de hazırla
  }
  return state.textures.get(key);
}
/** Doku hazır olana kadar rüyayı "bekletir"; en fazla maxMs bekler. */
async function textureFor(i, maxMs = 45000) {
  const p = prefetch(i);
  let ready = false;
  const tex = p.then((t) => { ready = true; return t; });
  const holdTimer = setTimeout(() => { if (!ready) view.hold(true); }, 1500);
  const result = await Promise.race([tex, sleep(maxMs).then(() => null)]);
  clearTimeout(holdTimer);
  view.hold(false);
  return result;
}

// ---------- Uykuya dalış ----------
async function fallAsleep(body) {
  show(null);
  setVeil("black");
  state.wakeRequested = false;
  audio.fadeTo(0.7, 8);
  audio.setAmbient("sessizlik", { darkness: 0.9 });
  const dreamReq = fetch("/api/dream", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ gate: state.gate, ...body }) }).then((r) => r.json());

  const intro = [
    { speaker: "anlatici", text: "Gözlerini kapat… ve yavaşça nefes al." },
    { speaker: "anlatici", text: "Bedenin ağırlaşıyor. Sesler uzaklaşıyor." },
    { speaker: "anlatici", text: "Şimdi… bırak." },
  ];
  for (const l of intro) { await audio.speak(l); await sleep(1800); }

  const dream = await dreamReq;
  if (dream.error && !dream.scenes) { alert("Rüya kurulamadı: " + dream.error); location.reload(); return; }
  if (dream.demo && dream.error) console.warn("[rüya] yönetmen hata verdi, örnek rüya oynuyor:", dream.error);
  state.dream = dream; state.index = 0; state.textures.clear();
  console.log("[rüya]", dream);
  prefetch(0); prefetch(1);
  await prepareVoices(dream);
  const tex = await textureFor(0, 60000);
  enterDream(tex);
}

// ---------- Seslerin ön hazırlığı ----------
// Yerel ses motoru yavaş: rüyanın bütün satırlarını girmeden önce okutur. Hazır olmayan satır yedek sesle okunur.
async function prepareVoices(dream) {
  const chars = dream.characters || [];
  const lines = [];
  for (const sc of dream.scenes || []) for (const l of sc.lines || []) lines.push({ text: l.text, voice: DreamAudio.voiceFor(l, chars) });
  const first = (dream.scenes?.[0]?.lines || []).length; // önce ilk sahne; kalanı rüya sürerken hazırlanır
  for (const t of dream.awakening || []) lines.push({ text: t, voice: "narrator" });
  let info;
  try {
    info = await fetch("/api/prepare-voices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lines, first }) }).then((r) => r.json());
  } catch { return; }
  if (!info?.job || info.state === "done" || info.state === "off" || !info.first) return;

  const box = $("#prep"), text = $("#prep-text"), fill = $("#prep-fill");
  let skipped = false;
  $("#prep-skip").onclick = () => { skipped = true; };
  box.classList.add("on");
  audio.speak({ speaker: "anlatici", text: "Rüyan şekilleniyor... bırak gelsin." });
  const total = Math.max(1, info.first); // yalnızca ilk sahneyi bekleriz
  while (!skipped && state.wakeRequested === false) {
    await sleep(3000);
    let st;
    try { st = await fetch(`/api/prepare-voices/${info.job}`).then((r) => r.json()); } catch { break; }
    if (st.state === "error" || st.error) { console.warn("[ses] hazırlık hatası:", st.error); break; }
    const done = Math.min(st.done || 0, total);
    fill.style.width = `${Math.round((done / total) * 100)}%`;
    text.textContent = st.state === "queued" ? "Rüyan sırada bekliyor…" : done ? `Sesler uyanıyor… ${done} / ${total}` : "Sesler uyanıyor…";
    if (st.first_ready || st.state === "done") { fill.style.width = "100%"; await sleep(1200); break; }
  }
  box.classList.remove("on");
}

// ---------- Rüya ----------
async function enterDream(firstTex) {
  view.frozen = false;
  state.inDream = true;
  state.wakeRequested = false;
  $("#dream-help").classList.add("on");
  setTimeout(() => $("#dream-help").classList.remove("on"), 9000);
  const d = state.dream;
  let tex = firstTex;
  for (state.index = 0; state.index < d.scenes.length && !state.wakeRequested; state.index++) {
    const i = state.index, scene = d.scenes[i];
    if (i > 0) tex = await textureFor(i);
    const depth = tex ? await depthFor(i, i === 0 ? 8000 : 5000) : null;
    if (!state.inDream) return;
    prefetch(i + 1); prefetch(i + 2);
    audio.setAmbient(scene.ambient, scene.mood);
    const transition = view.transitionTo(tex, scene.mood, { duration: i === 0 ? 6 : 10, kind: scene.transition, seed: i * 13.7, depth });
    if (i === 0) setVeil("clear");
    await sleep(i === 0 ? 3500 : 5000);
    await playLines(scene.lines);
    await transition;
    await linger(14000);
  }
  wake();
}

async function playLines(lines) {
  for (const line of lines) {
    if (!state.inDream) return;
    if (state.wakeRequested) return;
    const ctl = (state.lineCtl = new AbortController());
    await audio.speak(line, state.dream.characters, ctl.signal);
    await sleep(2200 + Math.random() * 1800, ctl.signal);
    while (state.reacting) await sleep(300); // kişi konuşurken bekle
  }
}

async function linger(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end || state.reacting) {
    if (state.wakeRequested) return;
    await sleep(300);
  }
}

// ---------- Rüyanın içinde konuşmak ----------
let rec = null, heard = "";
function startListening() {
  if (!state.inDream || state.reacting || rec) return;
  if (!SR) { $("#whisper").classList.add("on"); $("#whisper").focus(); return; }
  heard = "";
  rec = new SR();
  rec.lang = "tr-TR"; rec.continuous = true; rec.interimResults = true;
  rec.onresult = (e) => { heard = ""; for (let i = 0; i < e.results.length; i++) heard += e.results[i][0].transcript; };
  rec.onend = () => { const said = heard.trim(); rec = null; $("#listen-dot").classList.remove("on"); audio.duck(false); if (said) react(said); };
  rec.start();
  state.lineCtl?.abort();
  audio.duck(true);
  $("#listen-dot").classList.add("on");
}
function stopListening() { rec?.stop(); }

addEventListener("keydown", (e) => {
  if (!state.inDream) return;
  if (e.code === "Space" && document.activeElement !== $("#whisper")) { e.preventDefault(); if (!e.repeat) startListening(); }
  if (e.code === "Escape") wake();
});
addEventListener("keyup", (e) => { if (e.code === "Space" && state.inDream && document.activeElement !== $("#whisper")) stopListening(); });
$("#whisper").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { const said = e.target.value.trim(); e.target.value = ""; e.target.classList.remove("on"); e.target.blur(); if (said) react(said); }
  if (e.key === "Escape") { e.target.classList.remove("on"); e.target.blur(); }
});

async function react(said) {
  state.reacting = true;
  state.lineCtl?.abort();
  view.pulse(0.8); // anında tepki: dünya titrer
  try {
    const r = await (await fetch("/api/react", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dream: state.dream, sceneIndex: state.index, said }) })).json();
    if (r.effect === "isik") view.flash(0.7);
    else if (r.effect === "karanlik") view.target.darkness = 0.9;
    else view.pulse(1);
    // Kalan rüyayı yeniden yaz ve hemen hazırlamaya başla
    if (Array.isArray(r.next_scenes) && r.next_scenes.length) {
      state.dream.scenes = [...state.dream.scenes.slice(0, state.index + 1), ...r.next_scenes];
      prefetch(state.index + 1);
    }
    for (const line of r.lines || []) { if (!state.inDream) break; await audio.speak(line, state.dream.characters); await sleep(1500); }
  } catch (e) {
    console.error(e);
  } finally {
    state.reacting = false;
  }
}

// ---------- Uyanış ----------
async function wake() {
  if (!state.inDream) return;
  state.inDream = false;
  state.wakeRequested = true;
  rec?.abort?.();
  speechSynthesis.cancel();
  state.lineCtl?.abort();
  audio.setAmbient("sessizlik", { darkness: 0 });
  view.frozen = true;
  view.setMood({ tint: "#fff3e0", blur: 0.9, darkness: 0, warp: 0.1, speed: 0.05 });
  setVeil("white");
  for (const t of state.dream.awakening || []) { await audio.speak({ speaker: "anlatici", text: t }); await sleep(1500); }
  audio.fadeTo(0.25, 6);
  await sleep(2500);
  setVeil("");
  $("#wake-title").textContent = `☾ ${state.dream.title}`;
  show("s-wake");
}

$("#btn-return").onclick = () => fallAsleep({ returnTo: state.dream.id });
$("#btn-home").onclick = () => { audio.setAmbient("gece", { darkness: 0.5 }); audio.fadeTo(0.5, 3); show("s-gates"); };
