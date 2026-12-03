// Dream Machine — yerel sunucu.
// API anahtarlarını tarayıcıdan uzak tutar; rüya yönetmeni, panorama ve ses
// servislerine aracılık eder; rüya günlüğünü yerel diskte saklar.
import http from "node:http";
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
try { process.loadEnvFile(path.join(ROOT, ".env")); } catch { /* .env yoksa sorun değil */ }
if (process.argv.includes("--demo")) process.env.DREAM_DEMO = "1";

const { createDream, reactToDreamer, directorMode, checkPanorama, canCheckImages } = await import("./src/director.js");
const { depthPng } = await import("./src/depth.js");

const PORT = Number(process.env.PORT || 5173);
const DATA = path.join(ROOT, "data");
const PANO_DIR = path.join(DATA, "panoramas");
const DREAM_DIR = path.join(DATA, "dreams");
await fs.mkdir(PANO_DIR, { recursive: true });
await fs.mkdir(DREAM_DIR, { recursive: true });

const PANORAMA_PROVIDER = process.env.PANORAMA_PROVIDER || "pollinations";
const TTS_URL = process.env.TTS_URL || "";
// Ses köprüsü (voice/voice_bridge.py): TTS_URL .../tts ise hazırlık ucu aynı köke düşer.
const VOICE_BRIDGE = process.env.VOICE_BRIDGE_URL || (TTS_URL.endsWith("/tts") ? TTS_URL.slice(0, -4) : "");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

const STATIC = {
  "/vendor/three.module.js": path.join(ROOT, "node_modules/three/build/three.module.js"),
  "/vendor/three.core.js": path.join(ROOT, "node_modules/three/build/three.core.js"),
};

function send(res, code, body, type = "application/json; charset=utf-8") {
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function readJson(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

// ---------- Panorama ----------
const inflight = new Map();
const panoKey = (prompt, seed) => crypto.createHash("sha1").update(`${PANORAMA_PROVIDER}|${prompt}|${seed}`).digest("hex");

// Ücretsiz Pollinations aynı anda tek isteğe izin veriyor (fazlasına 402/429). İstekler sıraya girer,
// reddedilen istek bekleyip yeniden dener; yoksa sahneler resimsiz kalıp soyut görüntüye düşüyordu.
let pollQueue = Promise.resolve();
function fetchPollinations(prompt, seed) {
  const run = async () => {
    if (PANORAMA_PROVIDER !== "pollinations") throw new Error("panorama servisi kapalı");
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=2048&height=1024&nologo=true&model=flux&seed=${seed}`;
    for (let attempt = 0; ; attempt++) {
      const r = await fetch(url, { signal: AbortSignal.timeout(120_000) });
      if (r.ok) return Buffer.from(await r.arrayBuffer());
      if (![402, 429, 503].includes(r.status) || attempt >= 5) throw new Error(`panorama servisi ${r.status}`);
      await new Promise((ok) => setTimeout(ok, 6000 + attempt * 6000));
    }
  };
  const job = pollQueue.then(run, run);
  pollQueue = job.catch(() => {});
  return job;
}

/** Panorama üretir; Claude varsa görüntüyü sahneyle karşılaştırır, tutmazsa düzeltilmiş tarifle en fazla 2 kez yeniden ürettirir. */
async function getPanorama(prompt, seed, meta = {}) {
  const key = panoKey(prompt, seed);
  const file = path.join(PANO_DIR, `${key}.jpg`);
  if (existsSync(file)) return fs.readFile(file);
  if (inflight.has(key)) return inflight.get(key);
  const job = (async () => {
    const log = [];
    let current = prompt, buf = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      buf = await fetchPollinations(current, Number(seed) + attempt * 101);
      if (!canCheckImages() || attempt === 2) break;
      try {
        const v = await checkPanorama(buf, { place: meta.place, anchors: meta.anchors, prompt: current });
        log.push({ attempt, prompt: current, ...v });
        console.log(`[görüntü] ${meta.place || "sahne"}: ${v.ok ? "tutuyor" : "tutmuyor — eksik: " + [...v.missing, ...v.wrong].join(", ")}`);
        if (v.ok || !v.revised_prompt) break;
        current = v.revised_prompt;
      } catch (err) {
        console.error("[görüntü] denetlenemedi, olduğu gibi kullanılıyor:", err.message);
        break;
      }
    }
    await fs.writeFile(file, buf);
    if (log.length) await fs.writeFile(path.join(PANO_DIR, `${key}.json`), JSON.stringify(log, null, 2));
    return buf;
  })().finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

async function getDepth(prompt, seed, meta) {
  const file = path.join(PANO_DIR, `${panoKey(prompt, seed)}-depth.png`);
  if (existsSync(file)) return fs.readFile(file);
  const k = "d:" + file;
  if (inflight.has(k)) return inflight.get(k);
  const job = (async () => {
    const png = await depthPng(await getPanorama(prompt, seed, meta), DATA);
    if (png) await fs.writeFile(file, png);
    return png;
  })().finally(() => inflight.delete(k));
  inflight.set(k, job);
  return job;
}

// ---------- Rüya günlüğü ----------
async function listDreams() {
  const files = (await fs.readdir(DREAM_DIR)).filter((f) => f.endsWith(".json")).sort().reverse();
  const out = [];
  for (const f of files) {
    try {
      const d = JSON.parse(await fs.readFile(path.join(DREAM_DIR, f), "utf8"));
      out.push({ id: d.id, title: d.title, gate: d.gate, createdAt: d.createdAt, emotion: d.emotion });
    } catch { /* bozuk kayıt atlanır */ }
  }
  return out;
}

async function journalHints() {
  const counts = new Map();
  for (const meta of (await listDreams()).slice(0, 20)) {
    try {
      const d = JSON.parse(await fs.readFile(path.join(DREAM_DIR, `${meta.id}.json`), "utf8"));
      for (const s of d.scenes || []) counts.set(s.place, (counts.get(s.place) || 0) + 1);
      for (const c of d.characters || []) counts.set(c.name, (counts.get(c.name) || 0) + 1);
    } catch { /* yoksay */ }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k]) => k).join(", ");
}

// ---------- Sunucu ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (req.method === "GET" && url.pathname === "/api/status") {
      return send(res, 200, { director: directorMode(), panorama: PANORAMA_PROVIDER, tts: TTS_URL ? "yerel" : "tarayici" });
    }

    if (req.method === "POST" && url.pathname === "/api/dream") {
      const { gate, text, returnTo } = await readJson(req);
      if (returnTo) {
        const d = JSON.parse(await fs.readFile(path.join(DREAM_DIR, `${path.basename(returnTo)}.json`), "utf8"));
        return send(res, 200, { ...d, returning: true });
      }
      const dream = await createDream({ gate: Number(gate) || 1, text: String(text || ""), journalHints: gate == 2 ? await journalHints() : "" });
      dream.id = `${new Date().toISOString().replace(/[:.]/g, "-")}`;
      dream.gate = Number(gate) || 1;
      dream.narration = String(text || "");
      dream.createdAt = new Date().toISOString();
      dream.seed = Math.floor(Math.random() * 1e6);
      await fs.writeFile(path.join(DREAM_DIR, `${dream.id}.json`), JSON.stringify(dream, null, 2));
      return send(res, 200, dream);
    }

    if (req.method === "POST" && url.pathname === "/api/react") {
      const body = await readJson(req);
      const reaction = await reactToDreamer(body);
      if (body.dream?.id) {
        const file = path.join(DREAM_DIR, `${path.basename(body.dream.id)}.json`);
        try {
          const d = JSON.parse(await fs.readFile(file, "utf8"));
          (d.conversation ||= []).push({ at: new Date().toISOString(), said: body.said, reply: reaction.lines });
          await fs.writeFile(file, JSON.stringify(d, null, 2));
        } catch { /* günlük yazılamazsa rüya sürer */ }
      }
      return send(res, 200, reaction);
    }

    if (req.method === "GET" && (url.pathname === "/api/panorama" || url.pathname === "/api/panorama-depth")) {
      const q = url.searchParams;
      const args = [q.get("prompt") || "", q.get("seed") || "1",
        { place: q.get("place") || "", anchors: (q.get("anchors") || "").split("|").filter(Boolean) }];
      if (url.pathname === "/api/panorama-depth") {
        const png = await getDepth(...args).catch(() => null);
        if (!png) return send(res, 204, "");
        res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "max-age=86400" });
        return res.end(png);
      }
      try {
        const img = await getPanorama(...args);
        res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "max-age=86400" });
        return res.end(img);
      } catch (err) {
        return send(res, 502, { error: err.message });
      }
    }

    if (req.method === "POST" && url.pathname === "/api/tts") {
      if (!TTS_URL) { res.writeHead(204, { "X-TTS": "off" }); return res.end(); }
      const body = await readJson(req);
      try {
        const r = await fetch(TTS_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: body.text, voice: body.voice, language: body.language || "tr" }),
          signal: AbortSignal.timeout(60_000),
        });
        if (r.status === 204) { // bu satır henüz hazır değil (X-Pending: hâlâ okunuyor)
          res.writeHead(204, r.headers.get("x-pending") ? { "X-Pending": "1" } : {});
          return res.end();
        }
        if (!r.ok) throw new Error(`TTS ${r.status}`);
        res.writeHead(200, { "Content-Type": r.headers.get("content-type") || "audio/wav" });
        return res.end(Buffer.from(await r.arrayBuffer()));
      } catch (err) {
        console.error("[ses] yerel TTS hatası, tarayıcı sesine düşülüyor:", err.message);
        return send(res, 204, "");
      }
    }

    // Rüyanın tüm satırlarını ses köprüsüne önceden okut (yavaş GPU'da canlı üretim yetişmez).
    if (req.method === "POST" && url.pathname === "/api/prepare-voices") {
      if (!VOICE_BRIDGE) return send(res, 200, { state: "off" });
      const body = await readJson(req);
      try {
        const r = await fetch(`${VOICE_BRIDGE}/prepare`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lines: body.lines || [], first: body.first || 0 }), signal: AbortSignal.timeout(10_000),
        });
        return send(res, 200, await r.json());
      } catch (err) {
        console.error("[ses] köprüye ulaşılamadı:", err.message);
        return send(res, 200, { state: "off", error: err.message });
      }
    }

    if (req.method === "GET" && url.pathname.startsWith("/api/prepare-voices/")) {
      const id = url.pathname.split("/").pop().replace(/[^a-z0-9]/gi, "");
      try {
        const r = await fetch(`${VOICE_BRIDGE}/prepare/${id}`, { signal: AbortSignal.timeout(5_000) });
        return send(res, r.status, await r.json());
      } catch (err) {
        return send(res, 200, { state: "error", error: err.message });
      }
    }

    if (req.method === "GET" && url.pathname === "/api/journal") {
      return send(res, 200, await listDreams());
    }

    // Statik dosyalar
    let file = STATIC[url.pathname];
    if (!file) {
      const rel = url.pathname === "/" ? "index.html" : path.normalize(url.pathname).replace(/^([/\\])+/, "");
      file = path.join(ROOT, "public", rel);
      if (!file.startsWith(path.join(ROOT, "public"))) return send(res, 403, { error: "yasak" });
    }
    const data = await fs.readFile(file);
    return send(res, 200, data, MIME[path.extname(file)] || "application/octet-stream");
  } catch (err) {
    if (err.code === "ENOENT") return send(res, 404, { error: "bulunamadı" });
    console.error(err);
    return send(res, 500, { error: err.message });
  }
});

server.listen(PORT, () => {
  console.log(`\n  ☾  Dream Machine hazır:  http://localhost:${PORT}\n`);
  console.log(`  Yönetmen : ${directorMode()}`);
  console.log(`  Panorama : ${PANORAMA_PROVIDER}`);
  console.log(`  Ses      : ${TTS_URL ? `yerel TTS (${TTS_URL})` : "tarayıcı sesi"}\n`);
});
