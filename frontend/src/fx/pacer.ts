/** Ход живого фона: кадр рисуется ровно с частотой профиля, а не 60 раз в секунду.
 *  Пока на экране игра (calmBackground) фон стоит — процессор достаётся игре. */
let calm = 0;
const subs = new Set<() => void>();

/** Остановить фон; вернуть функцию, которая пустит его снова. */
export function calmBackground(): () => void {
  calm++;
  subs.forEach((f) => f());
  let done = false;
  return () => {
    if (done) return;
    done = true;
    calm--;
    subs.forEach((f) => f());
  };
}

export function startPacer(dt: number, step: (dt: number) => void, paint: () => void): () => void {
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  let raf = 0;
  let timer = 0;
  const next = () => {
    timer = window.setTimeout(() => {
      raf = requestAnimationFrame(() => {
        step(dt);
        paint();
        next();
      });
    }, dt * 1000 - 8);
  };
  const stop = () => {
    window.clearTimeout(timer);
    cancelAnimationFrame(raf);
  };
  const kick = () => {
    stop();
    paint();
    if (!mq.matches && !document.hidden && !calm) next();
  };
  kick();
  subs.add(kick);
  document.addEventListener("visibilitychange", kick);
  window.addEventListener("resize", kick);
  mq.addEventListener?.("change", kick);
  return () => {
    stop();
    subs.delete(kick);
    document.removeEventListener("visibilitychange", kick);
    window.removeEventListener("resize", kick);
    mq.removeEventListener?.("change", kick);
  };
}
