// API anahtarı yokken kullanılan hazır rüyalar. Uygulamanın tüm akışını
// (geçişler, ses, konuşma, uyanış) anahtarsız denemeyi sağlar.

const P = (s) => `${s}, photorealistic 360 degree equirectangular panorama, seamless, real photograph, natural soft light, light haze, high detail, no text`;

export function demoDream(gate, text) {
  if (gate === 2) {
    return {
      title: "Hafiflik",
      emotion: text?.trim() || "özgürlük",
      characters: [{ name: "Ses", relation: "tanıdık ama hatırlanamayan biri", voice: "kadin_genc" }],
      scenes: [
        {
          place: "Bulutların üstündeki çayır",
          panorama_prompt: P("a meadow of tall golden grass floating above an ocean of clouds at sunrise"),
          mood: { tint: "#ffd9a8", blur: 0.35, speed: 0.3, darkness: 0.15, warp: 0.2 },
          transition: "isik",
          lines: [
            { speaker: "anlatici", text: "Ayaklarının altında çimen var… ama çimenin altında gökyüzü." },
            { speaker: "anlatici", text: "Rüzgâr seni hafifçe yukarı çekiyor. Direnmene gerek yok." },
          ],
          ambient: "ruzgar",
        },
        {
          place: "Havada asılı merdivenler",
          panorama_prompt: P("endless white staircases floating in a pastel sky, gentle mist, birds far away"),
          mood: { tint: "#cfe3ff", blur: 0.4, speed: 0.35, darkness: 0.1, warp: 0.35 },
          transition: "erime",
          lines: [
            { speaker: "anlatici", text: "Merdivenler kendiliğinden beliriyor, sen bastıkça." },
            { speaker: "Ses", text: "Acele etme. Burada zaman seni bekler." },
          ],
          ambient: "ruzgar",
        },
        {
          place: "Işıktan bir deniz",
          panorama_prompt: P("a calm glowing sea of liquid light under a violet twilight sky, reflections, stars appearing"),
          mood: { tint: "#d6c2ff", blur: 0.3, speed: 0.2, darkness: 0.25, warp: 0.25 },
          transition: "donusum",
          lines: [
            { speaker: "anlatici", text: "Suya dokunuyorsun. Su sıcak, ışık parmaklarından yukarı tırmanıyor." },
            { speaker: "anlatici", text: "Hiçbir şey istemen gerekmiyor. Her şey zaten burada." },
          ],
          ambient: "deniz",
        },
        {
          place: "Yıldızların arasındaki oda",
          panorama_prompt: P("a cozy room without walls floating among stars, warm lamp, soft blanket, nebula colors"),
          mood: { tint: "#ffc9d9", blur: 0.45, speed: 0.15, darkness: 0.35, warp: 0.15 },
          transition: "erime",
          lines: [
            { speaker: "Ses", text: "Bunu hatırlayacaksın. Hepsini değil… ama hissini." },
            { speaker: "anlatici", text: "Gözlerin ağırlaşıyor, ama bu sefer rüyanın içinde." },
          ],
          ambient: "gece",
        },
      ],
      awakening: [
        "Işık çoğalıyor… sesler uzaklaşıyor.",
        "Hafifliği yanında getiriyorsun. Buraya istediğin zaman dönebilirsin.",
      ],
    };
  }

  return {
    title: "Çocukluk evindeki deniz",
    emotion: "özlem ve huzur",
    characters: [{ name: "Anneannem", relation: "çocukluktan sevilen biri", voice: "kadin_yasli" }],
    scenes: [
      {
        place: "Çocukluk evinin koridoru",
        panorama_prompt: P("a long old house corridor with warm wooden floors, lace curtains, afternoon sunbeams, dust in the air"),
        mood: { tint: "#ffe2b8", blur: 0.4, speed: 0.25, darkness: 0.3, warp: 0.2 },
        transition: "karanlik",
        lines: [
          { speaker: "anlatici", text: "Bu koridoru tanıyorsun. Yer tahtaları hâlâ aynı yerden gıcırdıyor." },
          { speaker: "anlatici", text: "Mutfaktan bir koku geliyor… çok tanıdık." },
        ],
        ambient: "ic_mekan",
      },
      {
        place: "Mutfak",
        panorama_prompt: P("a warm old kitchen with a wood stove, steaming pot, window full of golden light, a blurry silhouette of an old woman by the window"),
        mood: { tint: "#ffd29a", blur: 0.45, speed: 0.2, darkness: 0.25, warp: 0.15 },
        transition: "erime",
        lines: [
          { speaker: "anlatici", text: "Pencerenin önünde biri duruyor. Yüzünü göremiyorsun ama kim olduğunu biliyorsun." },
          { speaker: "Anneannem", text: "Geldin mi yavrum? Gel, otur biraz. Çay demlendi." },
        ],
        ambient: "ic_mekan",
      },
      {
        place: "Mutfak kapısının ardındaki deniz",
        panorama_prompt: P("an open door in a kitchen wall leading directly onto a calm turquoise sea at golden hour, sea flooding gently into the room"),
        mood: { tint: "#a8e6ff", blur: 0.35, speed: 0.3, darkness: 0.2, warp: 0.4 },
        transition: "donusum",
        lines: [
          { speaker: "anlatici", text: "Arka kapıyı açıyorsun. Bahçe yok… deniz var. Ve bu hiç tuhaf gelmiyor." },
          { speaker: "Anneannem", text: "Hep buradaydı. Sen büyüyünce görmez oldun." },
        ],
        ambient: "deniz",
      },
      {
        place: "Sahildeki iki sandalye",
        panorama_prompt: P("two old wooden chairs on a quiet beach at sunset, a small table with tea glasses, endless calm sea, pink sky"),
        mood: { tint: "#ffb9a0", blur: 0.4, speed: 0.15, darkness: 0.3, warp: 0.15 },
        transition: "erime",
        lines: [
          { speaker: "anlatici", text: "Yan yana oturuyorsunuz. Konuşmanıza gerek yok." },
          { speaker: "Anneannem", text: "Ne zaman istersen gel. Kapıyı hep açık bırakırım." },
        ],
        ambient: "deniz",
      },
    ],
    awakening: [
      "Deniz yavaşça uzaklaşıyor… çayın kokusu hâlâ burada.",
      "Uyanıyorsun. Kapı açık kaldı; istediğin zaman geri dönebilirsin.",
    ],
  };
}

export function demoReaction(dream, sceneIndex, said) {
  const s = (said || "").toLocaleLowerCase("tr");
  const ch = dream.characters?.[0];
  const lines = [];
  if (ch && (s.includes(ch.name.toLocaleLowerCase("tr")) || s.includes("?"))) {
    lines.push({ speaker: ch.name, text: "Buradayım. Hep buradaydım, sen sadece sesimi unuttun." });
  } else {
    lines.push({ speaker: "anlatici", text: "Söylediğin şey havada asılı kalıyor… sonra dünya ona doğru eğiliyor." });
  }
  const remaining = dream.scenes.slice(sceneIndex + 1);
  const echo = {
    place: "Söylediğin şeyin içi",
    panorama_prompt: `a dreamlike place shaped by the words "${said.slice(0, 80)}", 360 degree equirectangular panorama, seamless, soft surreal light, painterly, hazy`,
    mood: { tint: "#e6d2ff", blur: 0.5, speed: 0.3, darkness: 0.3, warp: 0.5 },
    transition: "donusum",
    lines: [{ speaker: "anlatici", text: "İstediğin oluyor… ama rüyanın bildiği şekilde." }],
    ambient: "ruzgar",
  };
  return { effect: "titreme", lines, next_scenes: [echo, ...remaining] };
}
