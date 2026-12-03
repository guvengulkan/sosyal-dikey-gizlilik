// Rüya sesi: sürekli bir drone + ortam dokusu (rüzgâr, deniz…) ve
// anlatıcı/karakter sesleri. Ses önce yerel TTS'ten istenir, yoksa tarayıcı sesi.

const AMBIENT = {
  ruzgar: { freq: 700, q: 0.6, lfo: 0.12, depth: 0.5, gain: 0.22 },
  deniz: { freq: 420, q: 0.4, lfo: 0.09, depth: 0.85, gain: 0.3 },
  yagmur: { freq: 2600, q: 0.3, lfo: 0.5, depth: 0.15, gain: 0.18 },
  ic_mekan: { freq: 260, q: 0.7, lfo: 0.05, depth: 0.2, gain: 0.08 },
  kalabalik_uzak: { freq: 520, q: 1.2, lfo: 0.7, depth: 0.4, gain: 0.12 },
  sessizlik: { freq: 200, q: 0.5, lfo: 0.03, depth: 0.1, gain: 0.03 },
  orman: { freq: 1500, q: 0.8, lfo: 0.2, depth: 0.5, gain: 0.12 },
  gece: { freq: 320, q: 0.9, lfo: 0.04, depth: 0.3, gain: 0.07 },
};

const VOICES = {
  anlatici: { pitch: 0.85, rate: 0.82, server: "narrator" },
  kadin_yasli: { pitch: 1.05, rate: 0.8, server: "female_old" },
  kadin_genc: { pitch: 1.2, rate: 0.9, server: "female_young" },
  erkek_yasli: { pitch: 0.7, rate: 0.8, server: "male_old" },
  erkek_genc: { pitch: 0.9, rate: 0.92, server: "male_young" },
  cocuk: { pitch: 1.5, rate: 0.95, server: "child" },
};

export class DreamAudio {
  async init() {
    if (this.ctx) return this.ctx.resume();
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);

    // Yankı: oda yerine rüya — uzun, yumuşak bir kuyruk
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.#impulse(5.5);
    this.wet = ctx.createGain(); this.wet.gain.value = 0.55;
    this.reverb.connect(this.wet).connect(this.master);

    // Drone: birbirinden hafif ayrık iki ses, yavaşça dalgalanan filtre
    this.drone = ctx.createGain(); this.drone.gain.value = 0.12;
    const lp = (this.droneFilter = ctx.createBiquadFilter());
    lp.type = "lowpass"; lp.frequency.value = 600;
    this.oscs = [55, 55.4, 82.6, 110.3].map((f, i) => {
      const o = ctx.createOscillator();
      o.type = i < 2 ? "sawtooth" : "sine";
      o.frequency.value = f;
      const g = ctx.createGain(); g.gain.value = i < 2 ? 0.25 : 0.4;
      o.connect(g).connect(lp); o.start();
      return o;
    });
    lp.connect(this.drone);
    this.drone.connect(this.master); this.drone.connect(this.reverb);

    // Ortam dokusu: filtrelenmiş gürültü + dalga gibi LFO
    const noise = ctx.createBufferSource();
    const len = ctx.sampleRate * 4, buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); let last = 0; for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; } }
    noise.buffer = buf; noise.loop = true;
    this.ambFilter = ctx.createBiquadFilter(); this.ambFilter.type = "bandpass";
    this.ambGain = ctx.createGain(); this.ambGain.gain.value = 0;
    this.lfo = ctx.createOscillator(); this.lfoGain = ctx.createGain();
    this.lfo.connect(this.lfoGain).connect(this.ambGain.gain); this.lfo.start();
    noise.connect(this.ambFilter).connect(this.ambGain);
    this.ambGain.connect(this.master); this.ambGain.connect(this.reverb);
    noise.start();

    this.voiceBus = ctx.createGain(); this.voiceBus.gain.value = 1;
    this.voiceBus.connect(this.master); this.voiceBus.connect(this.reverb);

    this.useServerTts = true;
  }

  #impulse(seconds) {
    const ctx = this.ctx, len = ctx.sampleRate * seconds, buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
    return buf;
  }

  fadeTo(v, sec = 4) {
    const g = this.master.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(v, t + sec);
  }

  setAmbient(name, mood = {}) {
    const a = AMBIENT[name] || AMBIENT.ruzgar, t = this.ctx.currentTime;
    this.ambFilter.frequency.setTargetAtTime(a.freq, t, 3);
    this.ambFilter.Q.setTargetAtTime(a.q, t, 3);
    this.lfo.frequency.setTargetAtTime(a.lfo, t, 3);
    this.ambGain.gain.setTargetAtTime(a.gain, t, 4);
    this.lfoGain.gain.setTargetAtTime(a.gain * a.depth, t, 4);
    // Karanlık sahnede drone kararır, aydınlıkta açılır
    const dark = mood.darkness ?? 0.3;
    this.droneFilter.frequency.setTargetAtTime(900 - dark * 650, t, 4);
    const shift = 1 - dark * 0.08;
    [55, 55.4, 82.6, 110.3].forEach((f, i) => this.oscs[i].frequency.setTargetAtTime(f * shift, t, 6));
  }

  duck(on) {
    this.voiceBus.gain.setTargetAtTime(on ? 0.15 : 1, this.ctx.currentTime, 0.2);
    speechSynthesis.cancel();
    if (on && this.current) { try { this.current.stop(); } catch {} }
  }

  /** Bir satırı seslendirir; bitince çözülür. */
  /** Satırın sunucu ses rolünü verir (ön hazırlık için). */
  static voiceFor(line, characters = []) {
    const ch = characters.find((c) => c.name === line.speaker);
    const vkey = line.speaker === "anlatici" || !ch ? "anlatici" : ch.voice;
    return (VOICES[vkey] || VOICES.anlatici).server;
  }

  async speak(line, characters = [], signal) {
    if (signal?.aborted) return;
    const ch = characters.find((c) => c.name === line.speaker);
    const vkey = line.speaker === "anlatici" || !ch ? "anlatici" : ch.voice;
    const v = VOICES[vkey] || VOICES.anlatici;

    if (this.useServerTts) {
      const until = Date.now() + 120_000; // satır hâlâ okunuyorsa en fazla 2 dk bekle
      for (;;) try {
        const r = await fetch("/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: line.text, voice: v.server, language: "tr" }), signal });
        if (r.status === 200) {
          const audio = await this.ctx.decodeAudioData(await r.arrayBuffer());
          return await this.#play(audio, signal);
        }
        // 204 + X-TTS: off → yerel ses hiç yok; düz 204 → yalnızca bu satır henüz hazır değil.
        if (r.status === 204 && r.headers.get("X-TTS") === "off") this.useServerTts = false;
        if (r.status === 204 && r.headers.get("X-Pending") && Date.now() < until) {
          this.onWaiting?.(true);
          await new Promise((ok) => setTimeout(ok, 1500));
          if (signal?.aborted) return;
          continue;
        }
        break;
      } catch (e) { if (signal?.aborted) return; break; }
      this.onWaiting?.(false);
    }
    return this.#browserSpeak(line.text, v, signal);
  }

  #play(audioBuffer, signal) {
    return new Promise((resolve) => {
      const src = this.ctx.createBufferSource();
      src.buffer = audioBuffer; src.connect(this.voiceBus);
      src.onended = () => { this.current = null; resolve(); };
      signal?.addEventListener("abort", () => { try { src.stop(); } catch {} });
      this.current = src; src.start();
    });
  }

  #browserSpeak(text, v, signal) {
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      const voices = speechSynthesis.getVoices();
      u.voice = voices.find((x) => x.lang?.toLowerCase().startsWith("tr")) || null;
      u.lang = "tr-TR"; u.pitch = v.pitch; u.rate = v.rate; u.volume = 0.9;
      const done = () => resolve();
      u.onend = done; u.onerror = done;
      signal?.addEventListener("abort", () => { speechSynthesis.cancel(); done(); });
      speechSynthesis.speak(u);
      // Bazı tarayıcılarda onend gelmeyebilir; güvenlik zamanlayıcısı
      setTimeout(done, 1500 + text.length * 120);
    });
  }
}
