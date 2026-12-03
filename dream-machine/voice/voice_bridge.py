#!/usr/bin/env python3
"""Dream Machine <-> VoxCPM2 (Türkçe ses tasarımı) köprüsü.

VoxCPM2 motoru her işte yeniden yüklenir ve GTX 1050 Ti'de bir cümle onlarca saniye sürer. Bu yüzden köprü
rüyanın tüm satırlarını ÖNCEDEN, ses başına tek bir toplu okumayla hazırlar; motorun ozet.json'undaki satır
zamanlarına göre okumayı satır satır kesip önbelleğe koyar. Rüya sırasında /tts yalnızca önbellekten cevap verir;
hazır olmayan satır için 204 döner ve Dream Machine o satırı yedek sesle okur.

Yalnızca Python standart kütüphanesi. Çalıştır:  python3 voice_bridge.py
Uç noktalar (127.0.0.1:5174):
  POST /prepare   {"lines":[{"text":"...","voice":"narrator"}, ...]}  -> {"job":"<id>","total":N,"cached":K}
  GET  /prepare/<id>                                                 -> {"state":"queued|running|done|error",...}
  POST /tts       {"text":"...","voice":"narrator"}                   -> audio/wav (önbellekte varsa) ya da 204
  GET  /status                                                       -> sağlık ve ses eşlemesi
"""
import hashlib
import json
import os
import queue
import re
import subprocess
import threading
import time
import uuid
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
CONFIG = json.loads((HERE / "voices.json").read_text(encoding="utf-8"))
WORK = Path(os.environ.get("DM_VOICE_WORK", HERE / "work")).resolve()
CACHE = WORK / "cache"
JOBS = WORK / "jobs"
CACHE.mkdir(parents=True, exist_ok=True)
JOBS.mkdir(parents=True, exist_ok=True)
PORT = int(os.environ.get("DM_VOICE_PORT", "5174"))

# ---------------------------------------------------------------- metin temizliği
# Motor tırnak, kesme işareti ve rakam okumaz (okunus.UNSPOKEN). Rakamları yazıya çeviririz.
ONES = ["", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"]
TENS = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"]


def number_words(n: int) -> str:
    if n == 0:
        return "sıfır"
    out = []
    if n >= 1000:
        k = n // 1000
        out.append("bin" if k == 1 else number_words(k) + " bin")
        n %= 1000
    if n >= 100:
        h = n // 100
        out.append("yüz" if h == 1 else ONES[h] + " yüz")
        n %= 100
    if n >= 10:
        out.append(TENS[n // 10])
        n %= 10
    if n:
        out.append(ONES[n])
    return " ".join(out)


def clean(text: str) -> str:
    text = " ".join(str(text).split())
    text = text.replace("…", "...")
    text = re.sub(r"\d{1,6}", lambda m: number_words(int(m.group())), text)
    text = re.sub("[\"“”„«»‘’‚‹›`´']", "", text)
    text = text.replace("||", " ")
    return text.strip()


def voice_id(voice: str) -> str:
    return CONFIG["map"].get(voice) or CONFIG["map"]["narrator"]


def key(voice: str, text: str) -> str:
    return hashlib.sha1(f"{voice_id(voice)}|{clean(text)}".encode("utf-8")).hexdigest()


def cached(voice: str, text: str):
    p = CACHE / f"{key(voice, text)}.wav"
    return p if p.is_file() else None


# ---------------------------------------------------------------- motor çağrısı
def run_engine(vid: str, lines: list, job_dir: Path) -> dict:
    """Bir ses için tüm satırları tek okumada üretir; ozet.json'u döndürür."""
    name = re.sub(r"[^a-zA-Z0-9_]", "_", vid)
    (job_dir / f"{name}.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    out_rel = f"{name}_out"
    cmd = CONFIG["engine_command"] + [
        "python", "-m", "ses_tasarim.oku", "--ses", vid,
        "--metin", f"@/dm/{job_dir.name}/{name}.txt", "--cikti", f"/dm/{job_dir.name}/{out_rel}",
    ]
    cmd = [c.replace("{WORK_JOBS}", str(JOBS)) for c in cmd]
    log = job_dir / f"{name}.log"
    with log.open("w", encoding="utf-8") as fh:
        proc = subprocess.run(cmd, stdout=fh, stderr=subprocess.STDOUT, timeout=60 * 60)
    if proc.returncode != 0:
        tail = log.read_text(encoding="utf-8", errors="replace")[-1500:]
        raise RuntimeError(f"motor hata kodu {proc.returncode}:\n{tail}")
    out = job_dir / out_rel
    return json.loads((out / "ozet.json").read_text(encoding="utf-8")), out / "okuma.wav"


def split_into_cache(summary: dict, wav_path: Path, voice: str, originals: list) -> int:
    rows = summary.get("satirlar") or []
    if len(rows) != len(originals):
        raise RuntimeError(f"satır sayısı uyuşmadı: {len(rows)} kayıt, {len(originals)} satır")
    with wave.open(str(wav_path), "rb") as src:
        params = src.getparams()
        rate, width, ch = src.getframerate(), src.getsampwidth(), src.getnchannels()
        frames = src.readframes(src.getnframes())
    step = width * ch
    pad = int(0.12 * rate)  # kelime kuyruğu kesilmesin
    for row, text in zip(rows, originals):
        a = max(0, int(row["t0"] * rate) - pad)
        b = min(len(frames) // step, int(row["t1"] * rate) + pad)
        target = CACHE / f"{key(voice, text)}.wav"
        tmp = target.with_suffix(".tmp")
        with wave.open(str(tmp), "wb") as dst:
            dst.setparams(params)
            dst.writeframes(frames[a * step:b * step])
        tmp.replace(target)
    return len(rows)


# ---------------------------------------------------------------- iş kuyruğu (GPU tek iş)
jobs = {}
work_q = queue.Queue()


def worker():
    while True:
        job_id = work_q.get()
        job = jobs[job_id]
        job["state"] = "running"
        job["started"] = time.time()
        job_dir = JOBS / job_id
        job_dir.mkdir(parents=True, exist_ok=True)
        try:
            by_voice = {}
            for line in job["lines"]:
                if not cached(line["voice"], line["text"]):
                    by_voice.setdefault(voice_id(line["voice"]), []).append(line)
            for vid, items in by_voice.items():
                seen, uniq = set(), []
                for it in items:  # aynı satır iki kez okunmasın
                    k = key(it["voice"], it["text"])
                    if k not in seen:
                        seen.add(k)
                        uniq.append(it)
                job["current"] = vid
                summary, wav_path = run_engine(vid, [clean(it["text"]) for it in uniq], job_dir)
                split_into_cache(summary, wav_path, uniq[0]["voice"], [it["text"] for it in uniq])
                job["done"] += len(uniq)
            job["state"] = "done"
        except Exception as err:  # iş başarısız olsa da Dream Machine yedek sesle sürer
            job["state"] = "error"
            job["error"] = str(err)
            print(f"[köprü] iş {job_id} hatası: {err}", flush=True)
        job["finished"] = time.time()
        job.pop("current", None)
        work_q.task_done()


def enqueue(lines: list) -> dict:
    lines = [{"text": str(l.get("text", "")), "voice": str(l.get("voice", "narrator"))}
             for l in lines if clean(l.get("text", ""))]
    todo = [l for l in lines if not cached(l["voice"], l["text"])]
    job_id = uuid.uuid4().hex[:10]
    uniq = {key(l["voice"], l["text"]) for l in todo}
    jobs[job_id] = {"state": "done" if not todo else "queued", "total": len(uniq), "done": 0,
                    "cached": len(lines) - len(todo), "lines": todo, "created": time.time()}
    if todo:
        work_q.put(job_id)
    return {"job": job_id, "total": len(uniq), "cached": len(lines) - len(todo), "state": jobs[job_id]["state"]}


# ---------------------------------------------------------------- HTTP
class Handler(BaseHTTPRequestHandler):
    def _send(self, code, body=b"", ctype="application/json; charset=utf-8"):
        if isinstance(body, (dict, list)):
            body = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _json(self):
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n) or b"{}")

    def log_message(self, fmt, *args):
        pass

    def do_GET(self):
        if self.path == "/status":
            return self._send(200, {"ok": True, "map": CONFIG["map"], "queue": work_q.qsize(),
                                    "cached_clips": len(list(CACHE.glob("*.wav")))})
        if self.path.startswith("/prepare/"):
            job = jobs.get(self.path.rsplit("/", 1)[-1])
            if not job:
                return self._send(404, {"error": "iş yok"})
            view = {k: v for k, v in job.items() if k != "lines"}
            return self._send(200, view)
        self._send(404, {"error": "bulunamadı"})

    def do_POST(self):
        try:
            body = self._json()
        except ValueError:
            return self._send(400, {"error": "geçersiz JSON"})
        if self.path == "/prepare":
            return self._send(200, enqueue(body.get("lines") or []))
        if self.path == "/tts":
            p = cached(str(body.get("voice", "narrator")), str(body.get("text", "")))
            if not p:
                return self._send(204)
            return self._send(200, p.read_bytes(), "audio/wav")
        self._send(404, {"error": "bulunamadı"})


if __name__ == "__main__":
    threading.Thread(target=worker, daemon=True).start()
    warm = CONFIG.get("warmup_lines") or []
    if warm:
        info = enqueue([{"text": t, "voice": "narrator"} for t in warm])
        print(f"[köprü] giriş cümleleri hazırlanıyor (iş {info['job']}, {info['total']} satır)", flush=True)
    print(f"[köprü] Dream Machine ses köprüsü: http://127.0.0.1:{PORT}  (önbellek: {CACHE})", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
