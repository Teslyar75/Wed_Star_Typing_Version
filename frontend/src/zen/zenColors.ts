/** Темы портала и свои цвета — порт stamina/zen_colors.py: пилот задаёт фон, шрифт и активный выбор,
 *  остальное считается от них. Темы, образцы и тексты — zenOptions.json. */
export type Role = "bg" | "text" | "main";
export type Own = Partial<Record<Role, string>>;
export type Palette = Record<Role | "sub" | "subalt" | "err" | "errx", string>;
export type ColorBook = {
  roles: [role: Role, title: string, about: string][];
  swatches: Record<Role, string[]>;
  themes: [name: string, bg: string, text: string, main: string][];
  weak: { text: string; main: string };
};

export const SERIKA: Palette = {
  bg: "#323437", sub: "#646669", subalt: "#2c2e31", text: "#d1d0c5", main: "#e2b714", err: "#ca4754", errx: "#7e2a33",
};
const ROLES: Role[] = ["bg", "text", "main"];
const HEX = /^#[0-9a-f]{6}$/i;

export function normalizeColors(raw: unknown): Own {
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(ROLES.filter((r) => typeof src[r] === "string" && HEX.test(src[r] as string))
    .map((r) => [r, (src[r] as string).toLowerCase()]));
}

const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));

/** a с долей k цвета b. */
export function mix(a: string, b: string, k: number): string {
  const y = rgb(b);
  return "#" + rgb(a).map((x, i) => Math.floor(x + (y[i]! - x) * k + 0.5).toString(16).padStart(2, "0")).join("");
}

/** Контраст по WCAG: 1 — не отличить, 21 — чёрное на белом. */
export function contrast(a: string, b: string): number {
  const lum = (c: string) => {
    const [r, g, bl] = rgb(c).map((v) => v / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [lo, hi] = [lum(a), lum(b)].sort((x, y) => x - y);
  return (hi! + 0.05) / (lo! + 0.05);
}

export function paint(pal: Palette, raw: unknown): Palette {
  const own = normalizeColors(raw);
  if (!Object.keys(own).length) return pal;
  const out = { ...pal, ...own };
  if (own.bg || own.text) {
    out.sub = mix(out.bg, out.text, 0.42);
    out.subalt = mix(out.bg, out.text, 0.08);
  }
  if (contrast(out.err, out.bg) < 2.5) {
    const [dark, light] = ["#000000", "#ffffff"].map((c) => mix(out.err, c, 0.75));
    out.err = contrast(dark!, out.bg) >= contrast(light!, out.bg) ? dark! : light!;
  }
  out.errx = mix(out.err, out.bg, 0.45);
  return out;
}

/** Что на этом фоне не разглядеть: ключ текста из book.colors.weak. */
export function weak(p: Palette): "text" | "main" | "" {
  return contrast(p.text, p.bg) < 3 ? "text" : contrast(p.main, p.bg) < 2 ? "main" : "";
}

export function themeOf(b: ColorBook, raw: unknown): string {
  const own = normalizeColors(raw);
  return b.themes.find(([, bg, text, main]) => own.bg === bg && own.text === text && own.main === main)?.[0] ?? "";
}

/** Цвета включённого скина сайта. */
export function skinPalette(): Palette {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, def: string) => {
    const s = css.getPropertyValue(name).trim();
    return HEX.test(s) ? s.toLowerCase() : def;
  };
  const bg = v("--st-bg", "#03060c"), err = v("--st-error", "#ff3b5c");
  return {
    bg, text: v("--st-text", "#d6f4ff"), main: v("--st-accent", "#ffb000"), err, errx: mix(err, bg, 0.45),
    sub: mix(v("--st-muted", "#6f90ab"), bg, 0.25), subalt: mix(v("--st-panel", "#081221"), bg, 0.5),
  };
}
