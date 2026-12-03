# Dream Machine — Tasarım Belgesi

Tarih: 2026-12-02 · Durum: v0.1 deneme sürümü yapıldı (`dream-machine/`)

## 1. Niyet ve neden

Kişisel, mahrem bir deneyim: bir insanın "keşke o rüyada kalabilsem" hissine
karşılık vermek. Amaç rüyanın görüntüsünü birebir çizmek değil, **rüyanın nasıl
hissettirdiğini** yeniden kurmak — duygusu, akışkanlığı, tuhaf mantığı.

Bu bir **deneme / prototip**. Şimdilik tek kullanıcı (proje sahibi) kendi
rüyalarıyla deneyecek. Bilinçli olarak kendimizi kısıtlamıyoruz (ör. kaybedilen
bir kişinin sesi klonlanabilir).

**Başarı:** Kullanıcı kendi rüyasını anlatıp 10–15 dakika içinde kalır ve
çıktığında "oradaydım" der. Slayt gösterisi ya da oyun izlemiş gibi değil.

## 2. Hedefler, hedef olmayanlar, kaçınılacaklar

**Hedefler**
- Başlangıçta iki ayrı kapı:
  - **Kapı 1 — "Rüyama dön":** Kişi belirli bir rüyayı anlatır; sistem ona sadık
    kalır (mekânlar, kişiler, duygu). Kişi içinde kalır, yarım kalan anı uzatır.
    Aynı rüyaya tekrar dönülebilir; her dönüşte özü aynı, ayrıntılar biraz farklı.
  - **Kapı 2 — "Bir rüyaya gir":** Kişi bir rüya değil, istediği duyguyu söyler
    ("özgür", "hafif", "biri bana sarılsın"). Sistem her seferinde yeni bir rüya
    üretir; rüya günlüğündeki kişisel semboller zamanla içine sızar.
- Rüyanın içinde sesle etkileşim: kişi konuşur, rüya rüya mantığıyla cevap verir.
- Rüyadaki kişiler konuşabilir; Kapı 1'de kullanıcı bir ses kaydı verirse o kişinin
  sesi klonlanır.
- Yumuşak, tasarlanmış bir uyanış ve ardından rüya günlüğü kaydı.

**Hedef olmayanlar (bu denemede)**
- Çok kullanıcı, hesaplar, paylaşım, mobil uygulama.
- VR gözlük desteği (görüntüler 360° üretildiği için ileride eklenebilir).
- Video üretimi.

**Kaçınılacaklar (çalışsa bile başarısızlık sayılır)**
- Sert kesmeler, yükleme ekranları, dönen çarklar — rüya hiç "durmamalı".
- Rüya sırasında görünen menüler, butonlar, yazılı arayüz.
- Oyun ya da sanal tur gibi hissettirmesi (WASD ile gezinme, keskin gerçekçilik).

## 3. Kısıtlar

- Tarayıcıda çalışır (masaüstü Chrome hedef), kulaklıkla, karanlık odada.
- Arayüz ve rüya dili **Türkçe**.
- Görüntü ve ses üretimi dış servislerle yapılır; API anahtarları gerekir ve
  **tarayıcıya asla gönderilmez** — küçük bir yerel sunucu üzerinden geçer.
- Rüya verileri çok özel: yalnızca yerel diskte tutulur, repoya girmez
  (`.gitignore`), dış servislere yalnızca üretim için gereken metin gider.
- Görüntü üretimi yavaştır (sahne başına ~10–40 sn). Tasarım bu gecikmeyi
  rüya mantığıyla gizlemek zorunda (bkz. 5.4).
- Kod mevcut repoda ayrı bir klasörde: `ruya/`. Mevcut gizlilik/şartlar
  sayfalarına dokunulmaz.

## 4. Yaklaşımlar

| | Yol | Artı | Eksi |
|---|---|---|---|
| **A** | Tarayıcıda yaşayan rüya: yapay zekâ görüntüleri + WebGL canlandırma + ses + konuşarak etkileşim | En hızlı, gerçek zamanlı, etkileşimli | Kişi rüyanın "karşısında" |
| B | 360° / VR rüya | En güçlü "içindeyim" hissi | Yavaş, zor, akışkanlık VR'da zor |
| C | Video rüya (Veo/Runway) | En sinematik | Üretim dakikalar sürer, etkileşim ölür |

**Seçilen:** A, ama görüntüler baştan **360° eşdikdörtgen (equirectangular)
panorama** olarak üretilir. Kişi tarayıcıda kendini bir kürenin içinde bulur;
aynı varlıklar ileride WebXR ile VR'a taşınabilir. C ileride belki yalnızca
uyanış anı için.

## 5. Tasarım

### 5.1 Genel mimari

```
Tarayıcı (ruya/web)                         Yerel sunucu (ruya/server)
 ├─ Giriş: iki kapı, anlatma (ses)    ──►    ├─ /yonetmen  → Claude (rüya senaryosu)
 ├─ Rüya sahnesi: Three.js küre +            ├─ /panorama  → 360° görüntü servisi
 │   özel shader (erime, nefes, bulanıklık)  ├─ /ses       → TTS / ses klonlama / efekt
 ├─ Ses motoru: Web Audio                    └─ Rüya günlüğü (yerel JSON + görseller)
 └─ Mikrofon → konuşmayı yazıya çevirme
```

### 5.2 Claude: rüyanın yönetmeni

Claude her şeyin beynidir. Görevleri:
1. **Anlatımı çözümleme** → "rüya haritası": mekânlar, kişiler (adı, ilişkisi,
   görünüşü, konuşma tarzı), baskın duygu, geçişler, semboller, renk/ışık.
2. **Rüya senaryosu üretme** → sıralı sahneler. Her sahne yapılandırılmış veri:
   - `panorama_prompt` (360° görüntü için, İngilizce)
   - `duygu` ve yoğunluğu → görsel/işitsel parametreler (renk tonu, bulanıklık,
     hareket hızı, ses dokusu)
   - `gecis` (bir önceki sahneden nasıl erir: yavaş çözülme, ışığa boğulma,
     kararma, "dönüşme")
   - `anlatici` (fısıltı gibi kısa ikinci tekil şahıs cümleleri: "Koridor
     uzuyor… sonunda bir ışık var.")
   - `karakter_replikleri` (varsa, kim ne söylüyor)
   - `ortam_sesi` (ses efekti tarifi)
3. **Canlı tepki** → kişi konuştuğunda senaryonun geri kalanını rüya mantığıyla
   yeniden yazar ("kapıyı açıyorum" → kapının ardından deniz çıkar).
4. **Rüyadaki kişileri oynama** → kişi bir karaktere seslenirse, o karakter
   haritadaki tarifine uygun cevap verir.

Kapı 1'de yönetmen anlatıma **sadık** kalmakla görevlidir; Kapı 2'de duygudan ve
rüya günlüğündeki sembollerden **yeni** rüya kurar.

Model: senaryo ve çözümleme için `claude-opus-5-5`; hız gereken canlı
tepkilerde gerekirse daha hızlı bir model (kurucunun kararı, gecikmeye göre).
Yapılandırılmış çıktı tool-use / JSON şema ile alınır.

### 5.3 Görsel: rüyanın kendisi

- Panorama bir kürenin içine kaplanır; kamera merkezde, kişi fareyle/
  sürükleyerek etrafına bakar (gezinme yok).
- Kamera kendi kendine çok yavaş süzülür, hafifçe "nefes alır".
- **Erime:** sahne geçişleri özel shader ile — iki panorama arasında gürültü
  maskeli, akışkan bir çözülme (sert kesme yok).
- **Netlik kaçar:** bakılan merkezin kenarlarında bulanıklık/renk sapması;
  uzun süre bakılan bölge hafifçe değişir (yeni panoramanın o bölgesi sızar).
- Duyguya göre tonlama: korku → soğuk, karanlık, kenar vinyeti; huzur → sıcak,
  yumuşak ışık.
- Ekranda yazı yok. Anlatıcı yalnızca ses.

### 5.4 Gecikmeyi gizleme (en kritik konu)

Görüntü üretimi yavaştır; rüya ise hiç durmamalı. Kural: **ekranda her zaman
canlı bir şey vardır.**
- Senaryo gelir gelmez ilk 2–3 sahne paralel üretilir; kişi bir sahnedeyken
  sonraki hazırlanır.
- Yeni sahne hazır değilse mevcut sahne "rüyada kalır": daha yavaş süzülür,
  bulanıklaşır, ses yoğunlaşır, anlatıcı oyalar. Gecikme rüyanın parçası gibi
  hissettirir.
- Kişi konuştuğunda anında bir tepki olur (ses, ışık titreşimi, anlatıcının
  kısa cümlesi), görsel cevap birkaç saniye sonra eriyerek gelir.
- Giriş anlatımı bittiğinde "uykuya dalış" geçişi (kararma, nefes sesi, 20–40 sn)
  ilk sahnenin üretim süresini örter.

### 5.5 Ses

- **Anlatıcı:** fısıltıya yakın, yavaş Türkçe TTS (ElevenLabs çok dilli model).
- **Rüyadaki kişiler:** her karaktere ayrı ses; Kapı 1'de kullanıcı bir ses
  kaydı yüklerse ses klonlama ile o kişinin sesi.
- **Ortam:** ses efekti üretimi (ör. ElevenLabs sound effects) + Web Audio ile
  sürekli bir drone/doku katmanı; yankı, düşük geçiren filtre ve stereo
  genişlik duyguya göre değişir. Ses, görüntü geçişlerinden önce değişmeye başlar.
- **Konuşmayı anlama:** önce tarayıcının Web Speech API'si (Türkçe destekli);
  yetmezse sunucu tarafında bir konuşma-yazı servisi.

### 5.6 Akış

1. **Karşılama** — karanlık ekran, tek cümle, kulaklık önerisi.
2. **Kapı seçimi** — iki kapı (görsel olarak iki ışık/kapı; tıklayarak seçilir).
3. **Anlatma**
   - Kapı 1: kişi rüyasını sesli anlatır; Claude eksik kalan 1–2 şeyi nazikçe
     sorabilir ("O evde başka kim vardı?"). İsteğe bağlı: rüyadaki bir kişinin
     ses kaydını yükleme.
   - Kapı 2: kişi istediği duyguyu birkaç kelimeyle söyler.
4. **Uykuya dalış** — geçiş (5.4).
5. **Rüya** — sahneler akar, kişi bakar, konuşur, rüya cevap verir. Varsayılan
   süre ~10–15 dk.
6. **Uyanış** — tasarlanmış son: ışık artar, sesler uzaklaşır, anlatıcı kişiyi
   nazikçe geri getirir. Kişi isterse bir "bir daha" demek yerine rüyaya daha
   sonra dönebileceğini bilerek çıkar (bağımlılık döngüsü kurmamak bilinçli).
7. **Rüya günlüğü** — rüya kaydedilir: anlatım, harita, sahne görselleri,
   konuşmalar. Kapı 1'de "bu rüyaya dön" ile tekrar girilir; tekrar eden
   semboller Kapı 2'ye beslenir.

### 5.7 Veri ve gizlilik

- Her rüya `ruya/data/<tarih-id>/` altında: `harita.json`, `senaryo.json`,
  `konusmalar.json`, panoramalar, ses dosyaları. Klasör `.gitignore`'da.
- API anahtarları `ruya/.env` içinde (repoya girmez), örnek dosya `.env.example`.

## 6. Kararlaştırılanlar (kullanıcı)

- Kişisel deneyim, sanat eseri değil; amaç rüyada yaşama arzusunu gidermek.
- Başta iki ayrı seçenek: Kapı 1 ve Kapı 2.
- Kısıtlama yok; bu bir deneme.
- Yol A, görüntüler 360° panorama.
- Yazılımın adı **Dream Machine**.
- Rüyadaki kişiler: **duyulur, belli belirsiz görülür** (silüet, uzak figür). Fotoğraftan tanınır yüz şimdilik yok.
- **ElevenLabs'ten kopuyoruz.** Ses yerel bir TTS ile üretilecek (kullanıcı, Türkçe/İngilizce
  ses üreten yerel çalışan bir GitHub projesini paylaşacak). Klonlama sonraki adım: kendi
  ses temizleme/klonlama hattımızı yazmak (kullanıcının daha önceki müzik projesindeki gibi).
  Bu yüzden 5.5'teki ElevenLabs ve ses klonlama maddeleri geçersiz; ses arayüzü takılabilir
  bir `TTS_URL` uç noktasıdır, yoksa tarayıcı sesi kullanılır.

## 7. Benim kararlarım (düzeltilebilir)

- Kod `ruya/` klasöründe; Node.js yerel sunucu + Vite ile tarayıcı tarafı,
  Three.js görselleştirme.
- Türkçe arayüz, masaüstü Chrome hedef.
- Anlatıcı ikinci tekil şahıs ("yürüyorsun…").
- Varsayılan rüya süresi 10–15 dk; uyanış tasarlanmış, sonsuz döngü yok.
- Rüya verisi yalnızca yerel disk.
- **Konuşmaya görsel cevap:** anında atmosferik tepki (ışık, renk, ses, shader
  bozulması, anlatıcının kısa cümlesi); asıl içerik ("kapının ardında deniz")
  yeni panorama hazır olunca (~10–40 sn) eriyerek gelir. Bekleme süresi
  5.4'teki "rüyada kalma" davranışıyla örtülür. İçerik için anında inpainting
  bu denemede şart değil.
- **Ses ve gizlilik:** deneme olduğu için Chrome Web Speech (ses Google'a gider) kabul.
  TTS yerel çalışacağı için anlatım sesi dışarı çıkmaz.
- **Görüntü (v0.1):** Pollinations (ücretsiz, anahtarsız FLUX) — servis arayüzü değiştirilebilir;
  ulaşılamazsa prosedürel shader rüyası.
- **Konuşma sırası:** gizli bas-konuş — boşluk tuşu basılı tutulurken dinler;
  basınca anlatıcı/karakter sesi kısılır. Kimin kime konuştuğuna (bir
  karaktere mi, rüyaya mı) Claude içerikten karar verir.
- **Kapı 1'e dönüş:** kayıtlı panoramalar yeniden kullanılır (anında başlangıç);
  anlatım, ses, renk tonu yeniden üretilir ve 1–2 sahne tazelenerek "ayrıntılar
  biraz farklı" hissi verilir.
- **Maliyet:** oturum başına yumuşak sınır ~30 panorama (ayarlanabilir); ön
  üretim en fazla 2 sahne ileri.

## 8. Kurucuya bırakılanlar

- 360° görüntü servisi seçimi (aday: Blockade Labs Skybox AI — doğrudan
  eşdikdörtgen üretir; alternatif: fal.ai üzerinde FLUX + 360 LoRA). Servis bir
  arayüz arkasında soyutlanmalı ki değiştirilebilsin.
- Shader ayrıntıları, ses tasarımının ince ayarı.
- Canlı tepkiler için model seçimi (gecikme ölçümüne göre).
- API anahtarı yokken geliştirme için sahte (mock) servisler.
