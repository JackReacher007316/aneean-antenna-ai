export interface ModelKeyConfig {
  glmKey: string;
  kimiKey: string;
  glmBaseUrl: string;
  kimiBaseUrl: string;
  glmModel: string;
  kimiModel: string;
}

export const DEFAULT_KEY_CONFIG: ModelKeyConfig = {
  glmKey: "",
  kimiKey: "",
  glmBaseUrl: "https://open.bigmodel.cn/api/paas/v4",
  kimiBaseUrl: "https://api.moonshot.ai/v1",
  glmModel: "glm-5.3-flash",
  kimiModel: "kimi-k3",
};

export function modelKeyHeaders(cfg: ModelKeyConfig) {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  if (cfg.glmKey) h["x-glm-key"] = cfg.glmKey;
  if (cfg.kimiKey) h["x-kimi-key"] = cfg.kimiKey;
  if (cfg.glmBaseUrl) h["x-glm-base"] = cfg.glmBaseUrl;
  if (cfg.kimiBaseUrl) h["x-kimi-base"] = cfg.kimiBaseUrl;
  if (cfg.glmModel) h["x-glm-model"] = cfg.glmModel;
  if (cfg.kimiModel) h["x-kimi-model"] = cfg.kimiModel;
  return h;
}

export function loadSessionKeys(): ModelKeyConfig {
  if (typeof window === "undefined") return { ...DEFAULT_KEY_CONFIG };
  try {
    const raw = sessionStorage.getItem("aneean_model_keys");
    if (raw) return { ...DEFAULT_KEY_CONFIG, ...JSON.parse(raw) };
  } catch {}
  return { ...DEFAULT_KEY_CONFIG };
}

export function saveSessionKeys(cfg: ModelKeyConfig) {
  try { sessionStorage.setItem("aneean_model_keys", JSON.stringify(cfg)); } catch {}
}

/** Downscale an image file in browser so base64 payload fits LLM vision limits (~1024px JPEG). */
export function resizeImageForVision(file: File): Promise<string | undefined> {
  return new Promise(resolve => {
    if (!file.type.startsWith("image/")) return resolve(undefined);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1024;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        const ctx = c.getContext("2d");
        if (!ctx) return resolve(String(reader.result));
        ctx.drawImage(img, 0, 0, w, h);
        resolve(c.toDataURL("image/jpeg", 0.85));
      };
      img.onerror = () => resolve(String(reader.result));
      img.src = String(reader.result);
    };
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });
}
