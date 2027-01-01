/** Портал во весь экран с захватом клавиатуры: сочетания браузера и системы не мешают набору. */
type Keyboard = { lock?: () => Promise<void>; unlock?: () => void };
const keyboard = () => (navigator as Navigator & { keyboard?: Keyboard }).keyboard;

let active = false;
let own = false; // полный экран включил портал — ему и выключать

/** Звать прямо из нажатия: без него браузер полный экран не даёт. Отказ не мешает набору. */
export async function enterPortalScreen(): Promise<void> {
  active = true;
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen({ navigationUI: "hide" });
      own = true;
    }
    if (active) await keyboard()?.lock?.();
  } catch { /* браузер отказал — портал работает в окне */ }
  if (!active) release(); // вышли раньше, чем экран развернулся
}

export function leavePortalScreen(): void {
  if (!active) return;
  active = false;
  release();
}

function release(): void {
  keyboard()?.unlock?.();
  if (own && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  own = false;
}
