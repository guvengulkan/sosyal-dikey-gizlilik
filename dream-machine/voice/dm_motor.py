"""Docker kabının İÇİNDE çalışır (köprü /dm altına koyar). Farklı seslerin satırlarını TEK motor oturumunda okur:
model bir kez yüklenir, her satır kendi sesinin referansı ve tohumuyla okunur, her satır ayrı wav olarak yazılır.

    python /dm/dm_motor.py /dm/<iş>/istek.json

istek.json: {"satirlar": [{"id": "<anahtar>", "ses": "hazir/belgesel_hanim", "metin": "..."}], "cikti": "/dm/<iş>/out"}
Yazılanlar: <cikti>/<id>.wav, <iş>/ilerleme.json ({"done", "total", "sn"}), <iş>/sonuc.json
"""
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, "/opt/voxcpm2")
from ses_tasarim import ayarlar, motor, okunus  # noqa: E402
from ses_tasarim.oku import find_voice  # noqa: E402


def konusma(metin: str) -> str:
    """Motorun Türkçe okunuş sözlüğünden geçir; satır = cümle bölmesini tek satıra geri birleştir."""
    try:
        return " ".join(line for line, _ in okunus.lines(okunus.spoken(metin, "tr"))).strip() or metin
    except Exception:  # sözlük bir şeye takılırsa ham metinle oku
        return metin


def main(istek_yolu: str) -> int:
    istek_yolu = Path(istek_yolu)
    is_dir = istek_yolu.parent
    istek = json.loads(istek_yolu.read_text(encoding="utf-8"))
    cikti = Path(istek["cikti"])
    cikti.mkdir(parents=True, exist_ok=True)
    settings = ayarlar.load(None)
    work = is_dir / "_motor"

    sesler = {}
    requests = []
    for s in istek["satirlar"]:
        if s["ses"] not in sesler:
            folder = find_voice(settings, s["ses"])
            card = json.loads((folder / "ses.json").read_text(encoding="utf-8"))
            ref = motor.reference_wav(folder / card.get("referans", "referans.wav"), work / "ref" / folder.name)
            sesler[s["ses"]] = (ref, card["ses_yaratilirken_okutulan_metin"], int(card["okuma_tohumu"]))
        ref, ref_text, seed = sesler[s["ses"]]
        requests.append(motor.read_request(s["id"], konusma(s["metin"]), seed, ref, ref_text))

    t0 = time.time()

    def ilerleme(done, total, elapsed):
        (is_dir / "ilerleme.json").write_text(json.dumps({"done": done, "total": total, "sn": round(elapsed)}))

    result = motor.run_sequence(settings, requests, work, ilerleme, sonda=False)
    for rid, audio in result["audios"].items():
        motor.write_wav(cikti / f"{rid}.wav", audio)
    ozet = {"sn": round(time.time() - t0, 1), "motor_sn": result["seconds"], "bad": result["bad"],
            "satir": len(requests), "ses": len(sesler), "vram_mb": result["vram_peak_mb"]}
    (is_dir / "sonuc.json").write_text(json.dumps(ozet))
    print(f"[dm_motor] {len(requests)} satır, {len(sesler)} ses, {ozet['sn']} sn", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
