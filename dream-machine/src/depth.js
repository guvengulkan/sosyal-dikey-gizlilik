// Panoramanın derinlik haritası (Depth Anything V2, yerelde CPU'da ~2 sn). Görüntü bu haritaya göre kabartılır:
// başını/fareni oynatınca yakın şeyler uzaktakilerden farklı kayar (paralaks). Model ilk kullanımda (~27 MB) iner.
import path from "node:path";

let estimator = null;
let broken = false;

async function getEstimator(cacheDir) {
  if (!estimator) {
    estimator = (async () => {
      const { pipeline, env } = await import("@huggingface/transformers");
      env.cacheDir = cacheDir;
      return pipeline("depth-estimation", "onnx-community/depth-anything-v2-small", { dtype: "q8" });
    })();
    estimator.catch(() => { estimator = null; });
  }
  return estimator;
}

/** JPEG/PNG panorama → yumuşatılmış gri derinlik PNG'si (açık = yakın). Kullanılamazsa null. */
export async function depthPng(imageBuf, dataDir) {
  if (broken) return null;
  try {
    const { RawImage } = await import("@huggingface/transformers");
    const sharp = (await import("sharp")).default;
    const est = await getEstimator(path.join(dataDir, "models"));
    const img = await RawImage.fromBlob(new Blob([imageBuf]));
    const { depth } = await est(img);
    // Sert kenarlar kabartmada "lastik" gibi gerilir; küçült ve bulanıklaştır.
    return await sharp(Buffer.from(depth.data), { raw: { width: depth.width, height: depth.height, channels: 1 } })
      .resize(512, 256, { fit: "fill" })
      .blur(4)
      .png()
      .toBuffer();
  } catch (err) {
    console.error("[derinlik] üretilemedi, görüntü düz kalacak:", err.message);
    if (/Cannot find (package|module)/.test(err.message)) broken = true;
    return null;
  }
}
