# Dream Machine ☾

Rüyanı anlat, içinde yaşa. Deneme sürümü (v0.1).

## Kurulum (Windows / Mac / Linux)

Gerekli: [Node.js](https://nodejs.org) 20 veya üstü, Chrome.

```bash
cd dream-machine
npm install
npm run demo      # anahtarsız deneme: hazır rüyalar
# ya da
npm start         # Claude ile gerçek rüya (aşağıya bak)
```

Sonra Chrome'da **http://localhost:5173** adresini aç. Kulaklık tak, ışıkları kıs.

## Claude'u bağlamak (gerçek rüyalar)

`.env.example` dosyasını `.env` olarak kopyala ve `ANTHROPIC_API_KEY=` satırına
anahtarını yaz (anahtar: https://platform.claude.com). Anahtar yoksa uygulama
kendiliğinden demo rüyalara geçer.

## Rüyanın içinde

- **Boşluk tuşunu basılı tut ve konuş.** Bırakınca rüya cevap verir.
  (Konuşma tanıma yoksa boşluk tuşu bir fısıltı kutusu açar; yazıp Enter'a bas.)
- **Sürükle:** etrafına bak (360°).
- **Esc:** uyan.

## Parçalar

| Parça | Şu an | Not |
|---|---|---|
| Rüya yönetmeni | Claude (`claude-opus-5-5`) | `src/director.js` |
| 360° görüntü | Pollinations (ücretsiz, anahtar istemez) | Ulaşılamazsa rüya prosedürel bulut görüntüsüyle sürer |
| Ses | Tarayıcının Türkçe sesi | Yerel TTS takılabilir (aşağıda) |
| Konuşma tanıma | Chrome Web Speech (tr-TR) | |
| Günlük | `data/dreams/*.json` | Yalnızca senin diskinde, repoya girmez |

## Yerel ses (TTS) takmak

`.env` içine `TTS_URL=http://localhost:PORT/...` yaz. Dream Machine her satır için
o adrese şunu POST eder:

```json
{ "text": "Koridor uzuyor…", "voice": "narrator", "language": "tr" }
```

ve cevap olarak ses dosyası (wav/mp3) bekler. `voice` değerleri: `narrator`,
`female_old`, `female_young`, `male_old`, `male_young`, `child`.
Sunucu cevap vermezse tarayıcı sesine düşülür. Sunucu bir satır için `204` dönerse
(o satır henüz hazır değil) yalnızca o satır tarayıcı sesiyle okunur.

**Türkçe yerel ses (VoxCPM2):** hazır köprü `voice/` klasöründe. Kurulum: [voice/README.md](voice/README.md).
Kısaca: `TTS_URL=http://127.0.0.1:5174/tts` yaz, `./baslat.sh` ile ikisini birlikte başlat.

## Görüntü: sadakat denetimi ve derinlik

- **Sadakat denetimi:** Claude her sahne için kişinin anlattığı somut öğeleri (`anchors`) çıkarır. Panorama gelince
  Claude resme bakar; öğeler yoksa düzeltilmiş tarifle en fazla 2 kez yeniden ürettirir. Sonuç terminalde
  `[görüntü] … tutuyor / tutmuyor` diye yazar, ayrıntısı `data/panoramas/<anahtar>.json` içinde. (API anahtarı gerekir.)
- **Derinlik:** her panoramanın derinlik haritası yerelde çıkarılır (Depth Anything V2, CPU'da ~2 sn; model ilk
  seferde ~27 MB iner, `data/models/`). Küre bu haritaya göre kabartılır; fareyi oynatınca paralaks oluşur.
- Pollinations ücretsiz katmanı aynı anda tek isteğe izin verir; istekler sıraya girer. Ücretsiz katman düşük
  çözünürlüklü resim ve köşede filigran verir; filigran kırpılır, dikiş harmanlanır.

## Rüya yönetmeni: Claude ya da yerel model

`.env` içindeki `DIRECTOR_PROVIDER` hangi dil modelinin rüyayı yazacağını seçer:

| | `anthropic` (varsayılan) | `ollama` |
|---|---|---|
| Ne | Claude (bulutta) | Bilgisayarında çalışan model |
| Gereken | `ANTHROPIC_API_KEY` | [Ollama](https://ollama.com) + `ollama pull gemma3:4b` |
| Ücret | Kullandıkça, anahtar sahibine | Bedava |
| Türkçe rüya kalitesi | En iyi | Belirgin şekilde zayıf (4 GB kartta küçük model) |
| Görüntü denetimi | Açık | Kapalı (`IMAGE_CHECK=on` ile açılır; ses motoruyla GPU paylaşımı yüzünden) |

Başkalarına verirken: herkes kendi `.env` dosyasında ya kendi Claude anahtarını yazar ya da Ollama'yı seçer.
Ollama modeli her işten sonra bellekten çıkar (`OLLAMA_KEEP_ALIVE=0`) ki ses motoruna yer kalsın.
