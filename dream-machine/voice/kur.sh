#!/usr/bin/env bash
# Dream Machine — VoxCPM2 Türkçe yerel ses kurulumu (Xubuntu / Ubuntu, NVIDIA).
# Tekrar çalıştırmak güvenli: biten adımları atlar.
#   bash voice/kur.sh
set -euo pipefail

DM="$(cd "$(dirname "$0")/.." && pwd)"          # dream-machine klasörü
VOX="${VOX_DIR:-$HOME/voxcpm2}"                  # ses motorunun kaynak kodu
IMAGE=voxcpm2-linux
ARCH="${CUDA_ARCH:-61}"                          # 61 = GTX 10xx
WORK="$DM/voice/work"

adim() { printf '\n\033[1;35m▸ %s\033[0m\n' "$*"; }
tamam() { printf '  \033[32m✓ %s\033[0m\n' "$*"; }
dur() { printf '\n\033[1;31m✗ %s\033[0m\n' "$*"; exit 1; }

# ------------------------------------------------------------------ 1. ön koşullar
adim "1/6  Ön koşullar"
command -v nvidia-smi >/dev/null || dur "nvidia-smi yok. NVIDIA sürücüsünü kur."
nvidia-smi --query-gpu=name,memory.total --format=csv,noheader | sed 's/^/  ekran kartı: /'
command -v docker >/dev/null || dur "Docker yok."
if ! docker info >/dev/null 2>&1; then
  if sudo docker info >/dev/null 2>&1; then
    echo "  Docker'ı sudo'suz kullanabilmen için seni 'docker' grubuna ekliyorum."
    sudo usermod -aG docker "$USER"
    dur "Oturumu kapatıp yeniden aç (ya da bilgisayarı yeniden başlat), sonra bu komutu tekrar çalıştır."
  fi
  dur "Docker çalışmıyor. 'sudo systemctl start docker' dene."
fi
tamam "Docker sudo'suz çalışıyor"
command -v git >/dev/null || { sudo apt-get update && sudo apt-get install -y git; }
if ! command -v node >/dev/null || ! node -e 'process.exit(typeof process.loadEnvFile==="function"?0:1)'; then
  echo "  Node.js (20.12+) kuruluyor…"
  sudo apt-get update && sudo apt-get install -y nodejs npm
fi
tamam "Node $(node -v), Python $(python3 -V | cut -d' ' -f2)"

# ------------------------------------------------------------------ 2. motor kaynağı
adim "2/6  Ses motorunun kaynağı ($VOX)"
if [ -d "$VOX/.git" ]; then
  tamam "zaten var"
else
  git clone --depth 1 https://github.com/alexturkey/voxcpm2-turkce-ses-tasarimi.git "$VOX"
  tamam "indirildi"
fi

# ------------------------------------------------------------------ 3. Docker imajı
adim "3/6  Docker imajı ($IMAGE) — ilk seferde ~20-30 dk"
if docker image inspect "$IMAGE" >/dev/null 2>&1; then
  tamam "zaten derlenmiş"
else
  docker build -f "$VOX/Dockerfile.linux" --build-arg CUDA_ARCHITECTURES="$ARCH" -t "$IMAGE" "$VOX"
  tamam "derlendi"
fi

# ------------------------------------------------------------------ 4. model
adim "4/6  Model (~3 GB, voxcpm2-data birimine; doğrulanarak)"
docker run --rm --gpus all -v voxcpm2-data:/data "$IMAGE" \
  bash scripts/kur-linux.sh --kok /data --adim model
tamam "model hazır"

# ------------------------------------------------------------------ 5. deneme okuması
adim "5/6  Deneme okuması (ekran kartıyla bir cümle)"
mkdir -p "$WORK/jobs/kurulum"
echo "Gözlerini kapat... ve yavaşça nefes al." > "$WORK/jobs/kurulum/deneme.txt"
T0=$(date +%s)
docker run --rm --gpus all -v voxcpm2-data:/data -v "$WORK/jobs:/dm" "$IMAGE" \
  python -m ses_tasarim.oku --ses hazir/belgesel_hanim --metin @/dm/kurulum/deneme.txt --cikti /dm/kurulum/out
T1=$(date +%s)
WAV="$WORK/jobs/kurulum/out/okuma.wav"
[ -s "$WAV" ] || dur "Okuma dosyası oluşmadı. Yukarıdaki hata çıktısına bak."
tamam "bir cümle $((T1 - T0)) saniye sürdü (motorun açılışı dahil)"
command -v aplay >/dev/null && { echo "  dinletiyorum…"; aplay -q "$WAV" || true; }
echo "  dosya: $WAV"

# ------------------------------------------------------------------ 6. Dream Machine ayarı
adim "6/6  Dream Machine ayarı"
cd "$DM"
[ -f .env ] || cp .env.example .env
if grep -q '^TTS_URL=' .env; then
  sed -i 's#^TTS_URL=.*#TTS_URL=http://127.0.0.1:5174/tts#' .env
else
  echo 'TTS_URL=http://127.0.0.1:5174/tts' >> .env
fi
tamam ".env → TTS_URL=http://127.0.0.1:5174/tts"
[ -d node_modules ] || npm install --no-fund --no-audit
tamam "bağımlılıklar kurulu"
grep -q '^ANTHROPIC_API_KEY=.\+' .env || echo "  not: .env içinde ANTHROPIC_API_KEY boş; Claude yerine hazır demo rüya çalışır."

printf '\n\033[1;32mKurulum bitti.\033[0m Başlatmak için:\n\n  cd %s && ./baslat.sh\n\nsonra tarayıcıda http://localhost:5173\n\n' "$DM"
