import { useCallback, useEffect, useRef, useState } from "react";

export default function useFullscreenControl() {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const update = () => {
      setActive(document.fullscreenElement === ref.current);
      setFailed(false);
    };
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);

  const toggle = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        const target = ref.current;
        if (!target?.requestFullscreen) throw new Error("Fullscreen is unavailable");
        await target.requestFullscreen();
      }
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  return { ref, active, failed, toggle };
}
