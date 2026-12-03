# Dream Machine — proje notları

Bu depo şu an **Dream Machine** üzerinde çalışıyor: kişinin anlattığı bir rüyayı (ya da istediği bir hissi) tarayıcıda
360° panorama, ses ve konuşmayla "içinde yaşanan" bir deneyime çeviren kişisel bir uygulama. Sanat eseri değil,
kişinin rüyalarda yaşama isteğini gidermeye yönelik kişisel bir deneyim. Kullanıcı Türkçe konuşur; arayüz ve sesler Türkçe.

Çalışma dalı: `claude/dream-experience-interface-ylo5p1`. Kod `dream-machine/` altında; tasarım belgesi
`docs/superpowers/specs/2026-12-02-ruya-deneyimi-design.md`.

## İki kapı
- **Kapı 1 — Rüyama dön:** gördüğü rüyayı anlatır, rüyaya sadık kalınır.
- **Kapı 2 — Bir rüyaya gir:** nasıl hissetmek istediğini söyler, yeni rüya kurulur.
Rüyadaki kişiler duyulur, yalnızca uzak/bulanık silüet olarak görünür (net yüz yok).

## Mimari (dream-machine/)
- `server.js` — Node http sunucusu (çerçevesiz). Uçlar: `/api/status`, `/api/dream`, `/api/react`,
  `/api/panorama`, `/api/panorama-depth`, `/api/tts`, `/api/prepare-voices[/<iş>]`, `/api/journal`.
- `src/llm.js` — dil modeli sağlayıcısı: `DIRECTOR_PROVIDER=anthropic` (Claude, varsayılan, `claude-opus-5-5`,
  `server-side-fallback` betası + `fallbacks:"default"`) ya da `ollama` (yerel, `format` ile JSON şeması, `keep_alive=0`).
- `src/director.js` — rüya yönetmeni (Türkçe sistem istemi, katı JSON şemaları; sahnelerde `anchors` = kişinin
  anlattığı somut görsel öğeler) ve `checkPanorama` (model resme bakar, tutmazsa düzeltilmiş tarif; en fazla 2 yeniden üretim).
- `src/depth.js` — Depth Anything V2 (transformers.js, CPU ~2 sn) ile derinlik haritası; küre kabartılır (paralaks).
- `src/demo.js` — anahtar yokken hazır demo rüya. Demo modunda arayüz turuncu uyarı gösterir.
- `public/` — `dream.js` (Three.js küre + shader: erime, bükülme, filigran kırpma, dikiş harmanlama, derinlik),
  `audio.js` (drone/ortam sesi, satır seslendirme; 204+X-Pending → bekle, düz 204 → tarayıcı sesi), `app.js` (akış).
- Panorama: Pollinations (ücretsiz; tek eşzamanlı istek → sunucuda sıra + 402/429 yeniden deneme; düşük çözünürlük, filigran).
- `artifact/dream-machine.html` — claude.ai artifact sürümü (Claude SVG ressamı ile görüntü).

## Ses (yerel, ElevenLabs yok)
VoxCPM2 Türkçe (github.com/alexturkey/voxcpm2-turkce-ses-tasarimi) Docker'da (`voxcpm2-linux`, GTX 1050 Ti için
`CUDA_ARCHITECTURES=61`, birim `voxcpm2-data`). `voice/voice_bridge.py` (127.0.0.1:5174) rüyanın satırlarını önceden
okutur; `voice/dm_motor.py` kabın içinde tüm sesleri TEK motor oturumunda okur (önce ilk sahne). Kurulum: `voice/kur.sh`,
başlatma: `./baslat.sh`. Ses rolleri `voice/voices.json`. Gerçek bir kişinin sesi yalnızca izniyle kopyalanır.

## Kullanıcının makinesi
Xubuntu 26.04.1, GTX 1050 Ti Max-Q 4 GB (sürücü 580), Docker + NVIDIA kurulu. Depo:
`~/ai-isler/projeler/sosyal-dikey-gizlilik`. Ölçüm: VoxCPM2 tek cümle ~40 sn (motor açılışı dahil).

## Kurallar
- Kişisel bilgiler gizli; dışarıya gönderilmez. API anahtarları `.env`'de kalır, depoya girmez.
- Bilinçli seçimler: ElevenLabs'tan uzak dur; Chatterbox filigran yüzünden reddedildi; filigran kaldırma yapma.
- `.env.example` tüm ayarları açıklar. `data/` (rüya günlüğü, panoramalar, modeller) depoya girmez.

## Deneme sonuçları (3 Aralık 2026, bulut oturumu, GPU yok: 4 çekirdek CPU)
**Ollama + gemma3:4b** (`DIRECTOR_PROVIDER=ollama`):
- Kapı 1 rüyası (mavi kapılı anneanne mutfağı → kumsal): 86 sn; Kapı 2 ("hafiflemek istiyorum"): 113 sn. Kullanıcının
  1050 Ti'sinde daha hızlı olmalı (ölçülmedi).
- İçerik anlatılana genel olarak sadık (mavi kapı, mutfak, deniz, kumsal, gün batımı). Ama küçük modelin hataları:
  başlığa "KAPI 1" kopyaladı, konuşan anneanneyi characters'a koymadı, uyanışa etiket yazdı ("nazik geri dönüş"),
  "oğlum" diye cinsiyet varsaydı, yazım hatası ("denizye"), anchors'ı İngilizce yerine Türkçe yazdı, Kapı 2'de istemdeki
  örnek hitabı ("canım") karakter adı yaptı, sahneler 1 satırlık ve sığ.
- Düzeltmeler: `tidyDream()` (director.js) başlığı, eksik karakterleri (adından ses tahmini: anneanne → kadin_yasli),
  anlatıcı yazımını ve kısa uyanışı toparlar; sistem istemine cinsiyet ve anlatıcı/karakter kuralı eklendi (örnek
  hitap kaldırıldı). Son kural değişikliği gemma ile yeniden denenmedi.
- **Görüntü denetimi gemma3:4b ile** (`IMAGE_CHECK=on`): mavi kapı + mutfak + pencereden deniz panoramasını doğru
  "tutuyor" diye değerlendirdi; panorama indirme dahil 62 sn (CPU).
- Sonuç: yerel model bedava yedek olarak kullanılabilir; Türkçe rüya kalitesi Claude'un gerisinde.

**Claude:** bu oturumda denenemedi. Claude API anahtarı bulut ortamına güvenli kart ile kaydedilemiyor (yalnızca
ortam değişkeni olarak eklenebilir). Kullanıcının kendi bilgisayarında `.env` içine `ANTHROPIC_API_KEY` yazıp denemesi gerekiyor.

**Diğer bulgular:** Pollinations ücretsiz katmanı 2048 yerine 1086×543 veriyor, gerçek model "sana" (flux değil),
köşeye filigran basıyor, aynı anda ikinci isteğe 402 dönüyor (sunucuda sıraya alındı). Derinlik haritası CPU'da ~2 sn,
paralaks çalışıyor.

## Kendi bilgisayarında Claude Code ile devam etmek
```bash
cd ~/ai-isler/projeler/sosyal-dikey-gizlilik
git fetch origin claude/dream-experience-interface-ylo5p1 && git checkout claude/dream-experience-interface-ylo5p1 && git pull
claude          # Claude Code bu CLAUDE.md dosyasını otomatik okur
```
İlk mesaj önerisi: "CLAUDE.md'yi oku. Dream Machine'i .env'deki Claude anahtarımla çalıştırıp bir rüya deneyelim,
sonra aynı rüyayı Ollama ile karşılaştıralım."

## Sıradaki işler
1. Kullanıcının makinesinde Claude anahtarıyla deneme; aynı rüyayı Ollama (gemma3:4b, GPU'da) ile karşılaştırma ve süre ölçümü.
2. Görüntü: daha yüksek çözünürlüklü 360° servis (ör. Skybox benzeri, ücretli — kullanıcı kararı); Gaussian splat
   denemesi (tek sahne, bulutta üretim + Three.js'te gösterim).
3. Kendi seslerini tasarlama (ör. yumuşak sesli bir anneanne) — `ses_tasarim.tasarla`.
4. İsteğe bağlı: masaüstü başlatıcı.
