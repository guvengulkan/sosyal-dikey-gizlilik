# Dream Machine — Türkçe yerel ses (VoxCPM2)

Rüyadaki anlatıcı ve kişiler, ElevenLabs yerine kendi bilgisayarında çalışan
[VoxCPM2 Türkçe ses tasarımı](https://github.com/alexturkey/voxcpm2-turkce-ses-tasarimi)
motoruyla konuşur. Hiçbir ses dışarı gitmez.

## Nasıl çalışır

GTX 1050 Ti gibi küçük bir ekran kartında motor bir cümleyi onlarca saniyede okur; canlı konuşma
yetişmez. Bu yüzden:

1. Claude rüyayı yazınca Dream Machine **bütün satırları** köprüye yollar (`/prepare`).
2. Köprü hepsini, sesler karışık olsa da, **tek motor oturumunda** okutur (`dm_motor.py`, kabın içinde çalışır):
   model bir kez yüklenir. Önce **ilk sahne** okunur; o hazır olunca rüyaya girersin, kalanı rüya sürerken hazırlanır.
3. Henüz hazır olmayan bir satıra gelinirse rüya bir an "bekler" (en fazla 2 dk), sonra o satır gelir.
   **Beklemeden gir** dersen hazırlık sürer ama ilk satırlar gecikebilir.
4. Okunan her satır `voice/work/cache/` içinde kalır; aynı cümle bir daha anında çalar.

Rüya içinde senin sözüne verilen anlık cevaplar önceden bilinemediği için şimdilik tarayıcı sesiyle okunur.

## Kurulum (Xubuntu, bir kez)

**Kısa yol:** aşağıdaki her şeyi tek komut yapar (biten adımları atlar, tekrar çalıştırmak güvenli):

```bash
cd ~/sosyal-dikey-gizlilik && git pull && bash dream-machine/voice/kur.sh
```

Elle yapmak istersen:

Docker ve `nvidia-smi` çalışıyor olmalı.

```bash
# 1. Ses motorunun imajı (~20 dk). GTX 10xx kartlar için mimari 61.
git clone https://github.com/alexturkey/voxcpm2-turkce-ses-tasarimi.git ~/voxcpm2
cd ~/voxcpm2
docker build -f Dockerfile.linux --build-arg CUDA_ARCHITECTURES=61 -t voxcpm2-linux .

# 2. Motorun kendi arayüzünü bir kez aç: modeli (~3 GB) voxcpm2-data birimine indirir.
docker run --rm --gpus all --network host -v voxcpm2-data:/data voxcpm2-linux
#    http://127.0.0.1:8765 adresinde bir cümle okut, sesi beğendiysen Ctrl+C.

# 3. Dream Machine ayarı
cd ~/sosyal-dikey-gizlilik/dream-machine
cp -n .env.example .env
#    .env içinde:  TTS_URL=http://127.0.0.1:5174/tts
```

## Her kullanımda

```bash
cd ~/sosyal-dikey-gizlilik/dream-machine
./baslat.sh
```

Köprüyü (5174) ve Dream Machine'i (5173) birlikte açar, tarayıcıda `http://localhost:5173`'ü aç.
Elle açmak istersen iki ayrı terminalde: `python3 voice/voice_bridge.py` ve `npm start`.

## Sesleri değiştirmek

`voice/voices.json` içindeki `map`, Dream Machine'in ses rollerini motorun seslerine bağlar:

| Rol | Kim | Şu anki ses |
|---|---|---|
| `narrator` | anlatıcı | `hazir/belgesel_hanim` |
| `female_old` | yaşlı kadın (anneanne…) | `hazir/belgesel_hanim` |
| `female_young` | genç kadın | `hazir/cekici_spiker` |
| `male_old` | yaşlı adam | `hazir/yasli_bilge` |
| `male_young` | genç adam | `hazir/tok_anlatici` |
| `child` | çocuk | `hazir/cekici_spiker` |

Motorun arayüzünde kendi sesini tasarlarsan (ör. yumuşak sesli bir anneanne), adını `"<ad>/<çeşit>"`
biçiminde buraya yaz ve köprüyü yeniden başlat. Gerçek bir kişinin sesini kopyalamak için o kişinin izni gerekir.

## Sorun giderme

- **Hep tarayıcı sesi geliyor:** `.env` içinde `TTS_URL` var mı? `curl http://127.0.0.1:5174/status` cevap veriyor mu?
- **Hazırlık hata veriyor:** `voice/work/jobs/<iş>/*.log` dosyasının sonuna bak (motorun kendi çıktısı).
- **Önbelleği silmek:** `rm -rf voice/work/cache` (sesleri değiştirdikten sonra gerekmez; anahtar sese göre).
