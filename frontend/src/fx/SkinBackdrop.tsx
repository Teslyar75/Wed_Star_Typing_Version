import { useEffect, useRef } from "react";
import { startPacer } from "./pacer";
import { SkinBackdropScene, type BgEngine } from "./skinScene";
import type { SpaceProfile } from "./livingSpace";

type Props = {
  themeId: string;
  engine: BgEngine;
  profile?: SpaceProfile;
  className?: string;
};

/** Фото-фон скина + лёгкий FX (sonar/gears/rain/…). */
export default function SkinBackdrop({ themeId, engine, profile = "light", className = "space-canvas" }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext("2d", { alpha: false });
    if (!ctx) return;
    const scene = new SkinBackdropScene(c.clientWidth || 800, window.innerHeight || 600, themeId, engine);
    const targetDt = profile === "full" ? 1 / 20 : profile === "frost" ? 1 / 4 : 1 / 10;

    const paint = () => {
      const w = c.clientWidth;
      const h = window.innerHeight;
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
        scene.resize(w, h);
      }
      scene.draw(ctx);
    };

    return startPacer(targetDt, (dt) => scene.step(dt), paint);
  }, [themeId, engine, profile]);

  return <canvas ref={ref} className={className} aria-hidden />;
}
