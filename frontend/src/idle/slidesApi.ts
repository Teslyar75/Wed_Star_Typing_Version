/** Свои фотографии для слайдшоу: уменьшить в браузере, отправить, править список. */
export type Slide = { id: number; name: string; on: boolean; w: number; h: number; v: string };
export type SlideList = { items: Slide[]; limit: number };
export type PhotoMode = "skin" | "mix" | "mine";
export const PHOTO_MODES: PhotoMode[] = ["skin", "mix", "mine"];

const SIDE = 2560;
const MAX_BYTES = 2 * 1024 * 1024;
const THUMB = { w: 240, h: 135 };

export class SlideError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/slides${path}`, { credentials: "include", ...init });
  if (!r.ok) throw new SlideError(r.status);
  return (await r.json()) as T;
}
const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const listSlides = () => call<SlideList>("");
export const editSlide = (id: number, p: { name?: string; on?: boolean }) => call<Slide>(`/${id}`, json("PATCH", p));
export const orderSlides = (ids: number[]) => call<SlideList>("/order", json("PUT", { ids }));
export const deleteSlide = (id: number) => call<{ ok: boolean }>(`/${id}`, { method: "DELETE" });
export const slideUrl = (s: Slide, kind: "image" | "thumb") => `/api/slides/${s.id}/${kind}?v=${s.v}`;

function draw(src: ImageBitmap, w: number, h: number, cover: boolean): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, w, h);
  g.imageSmoothingQuality = "high";
  const k = cover ? Math.max(w / src.width, h / src.height) : 1;
  const sw = cover ? src.width * k : w;
  const sh = cover ? src.height * k : h;
  g.drawImage(src, (w - sw) / 2, (h - sh) / 2, sw, sh);
  return c;
}
const jpeg = (c: HTMLCanvasElement, q: number) =>
  new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("jpeg"))), "image/jpeg", q));

/** Размер копии: длинная сторона не больше limit, пропорции сохраняются. */
export function fitSide(w: number, h: number, limit: number): { w: number; h: number } {
  const k = Math.min(1, limit / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** Один файл → сервер. Перекодирование убирает EXIF (место съёмки) и поворачивает кадр. */
export async function uploadSlide(file: File): Promise<Slide> {
  const src = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    let blob: Blob | null = null;
    let size = { w: 1, h: 1 };
    for (const [side, q] of [[SIDE, 0.88], [SIDE, 0.75], [1920, 0.75], [1280, 0.7]] as const) {
      size = fitSide(src.width, src.height, side);
      blob = await jpeg(draw(src, size.w, size.h, false), q);
      if (blob.size <= MAX_BYTES) break;
    }
    const fd = new FormData();
    fd.append("file", blob!, "photo.jpg");
    fd.append("thumb", await jpeg(draw(src, THUMB.w, THUMB.h, true), 0.8), "thumb.jpg");
    fd.append("name", file.name.replace(/\.[^.]+$/, "").slice(0, 80));
    fd.append("w", String(size.w));
    fd.append("h", String(size.h));
    return await call<Slide>("", { method: "POST", body: fd });
  } finally {
    src.close();
  }
}

/** Кадры показа: свои — по порядку списка, фото скина — между ними через одно. */
export function mixDeck<T>(own: T[], skin: T[], mode: PhotoMode): T[] {
  if (mode === "skin" || !own.length) return skin;
  if (mode === "mine" || !skin.length) return own;
  const out: T[] = [];
  for (let i = 0; i < Math.max(own.length, skin.length); i++) out.push(own[i % own.length]!, skin[i % skin.length]!);
  return out;
}

/** Обрезка по экрану съела бы почти треть кадра — показываем фото целиком. */
export function needsWhole(w: number, h: number, vw: number, vh: number): boolean {
  if (!w || !h || !vw || !vh) return false;
  const k = Math.max(vw / w, vh / h);
  return (vw * vh) / (w * k * h * k) < 0.7;
}
