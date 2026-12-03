#!/usr/bin/env python3
"""Dream Machine <-> VoxCPM2 (Türkçe ses tasarımı) köprüsü.

VoxCPM2 motoru her açılışta modeli yeniden yükler ve GTX 1050 Ti'de yavaştır. Bu yüzden köprü rüyanın tüm
satırlarını ÖNCEDEN, bütün sesler karışık TEK motor oturumunda okutur (dm_motor.py): önce ilk sahne, sonra kalanı.
Rüya sırasında /tts yalnızca önbellekten cevap verir. Satır hâlâ okunuyorsa 204 + "X-Pending: 1" (Dream Machine
biraz bekler), hiç istenmemişse düz 204 (Dream Machine o satırı yedek sesle okur).

Yalnızca Python standart kütüphanesi. Çalıştır:  python3 voice_bridge.py
Uç noktalar (127.0.0.1:5174):
  POST /prepare   {"lines":[{"text":"...","voice":"narrator"}, ...], "first": n}  -> {"job":"<id>","total":N,...}
  GET  /prepare/<id>                       -> {"state":"queued|running|done|error","done":k,"first_ready":bool,...}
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
# dm_motor.py kabın içinde çalışır: farklı seslerin satırlarını TEK motor oturumunda okur (model bir kez yüklenir)
# ve her satırı ayrı wav yazar. Köprü onu iş klasörlerinin yanına (/dm) koyar.
RUNNER = HERE / "dm_motor.py"


def run_engine(items: list, job_dir: Path, tag: str, on_progress) -> dict:
    """items: [{"key","voice","text"}]. Wav'ları önbelleğe taşır; motorun özetini döndürür."""
    (JOBS / "dm_motor.py").write_bytes(RUNNER.read_bytes())
    out_rel = f"{tag}_out"
    istek = {"cikti": f"/dm/{job_dir.name}/{out_rel}",
             "satirlar": [{"id": it["key"], "ses": voice_id(it["voice"]), "metin": clean(it["text"])} for it in items]}
    (job_dir / "istek.json").write_text(json.dumps(istek, ensure_ascii=False), encoding="utf-8")
    progress_file = job_dir / "ilerleme.json"
    progress_file.unlink(missing_ok=True)
    cmd = CONFIG["engine_command"] + ["python", "/dm/dm_motor.py", f"/dm/{job_dir.name}/istek.json"]
    cmd = [c.replace("{WORK_JOBS}", str(JOBS)) for c in cmd]
    log = job_dir / f"{tag}.log"
    started = time.time()
    with log.open("w", encoding="utf-8") as fh:
        proc = subprocess.Popen(cmd, stdout=fh, stderr=subprocess.STDOUT)
        while proc.poll() is None:
            time.sleep(1.5)
            try:
                on_progress(json.loads(progress_file.read_text())["done"])
            except (OSError, ValueError, KeyError):
                pass
            if time.time() - started > 60 * 60:
                proc.kill()
    if proc.returncode != 0:
        tail = log.read_text(encoding="utf-8", errors="replace")[-1500:]
        raise RuntimeError(f"motor hata kodu {proc.returncode}:\n{tail}")
    out = job_dir / out_rel
    for it in items:
        wav = out / f"{it['key']}.wav"
        if wav.is_file():
            wav.replace(CACHE / f"{it['key']}.wav")
    try:
        summary = json.loads((job_dir / "sonuc.json").read_text())
    except (OSError, ValueError):
        summary = {}
    print(f"[köprü] {len(items)} satır {round(time.time() - started)} sn'de hazır "
          f"(motor {summary.get('motor_sn', '?')} sn, {summary.get('ses', '?')} ses)", flush=True)
    return summary


# ---------------------------------------------------------------- iş kuyruğu (GPU tek iş)
jobs = {}
work_q = queue.Queue()
pending = set()  # sırada ya da okunmakta olan satır anahtarları; /tts bunlar için "bekle" der
lock = threading.Lock()


def worker():
    while True:
        job_id = work_q.get()
        job = jobs[job_id]
        job["state"] = "running"
        job["started"] = time.time()
        job_dir = JOBS / job_id
        job_dir.mkdir(parents=True, exist_ok=True)
        try:
            items = [it for it in job["items"] if not (CACHE / f"{it['key']}.wav").is_file()]
            first = job.get("first", 0)
            # önce ilk sahne (kısa okuma: kişi rüyaya erken girer), sonra kalanı arka planda
            chunks = [items[:first], items[first:]] if 0 < first < len(items) else [items]
            for n, chunk in enumerate(chunks):
                if not chunk:
                    continue
                base = job["done"]

                def prog(d, base=base):
                    job["done"] = min(base + d, job["total"])

                run_engine(chunk, job_dir, f"parca{n + 1}", prog)
                job["done"] = base + len(chunk)
                with lock:
                    pending.difference_update(it["key"] for it in chunk)
                if n == 0:
                    job["first_ready"] = True
            job["state"] = "done"
        except Exception as err:  # iş başarısız olsa da Dream Machine yedek sesle sürer
            job["state"] = "error"
            job["error"] = str(err)
            print(f"[köprü] iş {job_id} hatası: {err}", flush=True)
        with lock:
            pending.difference_update(it["key"] for it in job["items"])
        job["first_ready"] = True
        job["finished"] = time.time()
        work_q.task_done()


def enqueue(lines: list, first: int = 0) -> dict:
    """lines sırayla (rüyadaki sırasıyla) gelir; ilk `first` satır önce okunur."""
    items, seen, first_keys = [], set(), set()
    for i, l in enumerate(lines):
        text, voice = str(l.get("text", "")), str(l.get("voice", "narrator"))
        if not clean(text):
            continue
        k = key(voice, text)
        if i < first:
            first_keys.add(k)
        if k in seen or (CACHE / f"{k}.wav").is_file():
            continue
        with lock:
            if k in pending:  # başka bir işte zaten okunuyor
                continue
        seen.add(k)
        items.append({"key": k, "voice": voice, "text": text})
    cached_n = len({key(str(l.get("voice", "narrator")), str(l.get("text", ""))) for l in lines}) - len(items)
    first_n = sum(1 for it in items if it["key"] in first_keys)
    items.sort(key=lambda it: it["key"] not in first_keys)  # ilk sahnenin satırları başa (sıra korunur)
    job_id = uuid.uuid4().hex[:10]
    jobs[job_id] = {"state": "done" if not items else "queued", "total": len(items), "done": 0, "first": first_n,
                    "first_ready": not first_n or not items, "cached": cached_n, "items": items, "created": time.time()}
    if items:
        with lock:
            pending.update(it["key"] for it in items)
        work_q.put(job_id)
    return {"job": job_id, "total": len(items), "first": first_n, "cached": cached_n, "state": jobs[job_id]["state"]}


# ---------------------------------------------------------------- HTTP
class Handler(BaseHTTPRequestHandler):
    def _send(self, code, body=b"", ctype="application/json; charset=utf-8", extra=None):
        if isinstance(body, (dict, list)):
            body = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        for h, v in (extra or {}).items():
            self.send_header(h, v)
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
            view = {k: v for k, v in job.items() if k != "items"}
            return self._send(200, view)
        self._send(404, {"error": "bulunamadı"})

    def do_POST(self):
        try:
            body = self._json()
        except ValueError:
            return self._send(400, {"error": "geçersiz JSON"})
        if self.path == "/prepare":
            return self._send(200, enqueue(body.get("lines") or [], int(body.get("first") or 0)))
        if self.path == "/tts":
            voice, text = str(body.get("voice", "narrator")), str(body.get("text", ""))
            p = cached(voice, text)
            if not p:
                with lock:
                    waiting = key(voice, text) in pending
                return self._send(204, extra={"X-Pending": "1"} if waiting else None)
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
