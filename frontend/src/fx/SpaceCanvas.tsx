import { useEffect, useRef } from "react";
import { startPacer } from "./pacer";
import { LivingSpaceScene, type SpaceProfile } from "./livingSpace";

type Props = { profile?: SpaceProfile; className?: string; fullBleed?: boolean };

/** Живой космос — light 8 fps, full 24 fps; freeze при reduced-motion / hidden. */
export default function SpaceCanvas({ profile = "light", className = "space-canvas", fullBleed }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext("2d", { alpha: false });
    if (!ctx) return;

    // reduced-motion → frost + один кадр; иначе выбранный профиль
    const mode: SpaceProfile = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "frost" : profile;
    const scene = new LivingSpaceScene(c.clientWidth || 800, c.clientHeight || 180, mode);
    // frost ≈ 4 fps, light ≈ 8 fps, full ≈ 24 fps
    const targetDt = mode === "full" ? 1 / 24 : mode === "frost" ? 1 / 4 : 1 / 8;

    const paint = () => {
      const w = c.clientWidth;
      const h = fullBleed ? window.innerHeight : c.clientHeight || 180;
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
        scene.resize(w, h);
      }
      const bg = getComputedStyle(document.documentElement).getPropertyValue("--st-bg").trim() || "#03060c";
      scene.draw(ctx, bg);
    };

    return startPacer(targetDt, (dt) => scene.step(dt, 1), paint);
  }, [profile, fullBleed]);

  return <canvas ref={ref} className={className} aria-hidden />;
}
