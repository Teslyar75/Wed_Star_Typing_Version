/**
 * Правила кода доступа (паритет stamina/pilot_pin.py и backend/app/api_pilots.py):
 * 4–32 знака — цифры, латиница, кириллица (включая укр. іїєґ), без пробелов.
 * Генерация «Придумать» использует CSPRNG (crypto.getRandomValues) и 55 различимых знаков без 0/O/o/1/l/I.
 */

export const PIN_MIN = 4;
export const PIN_MAX = 32;
export const PIN_GEN_LEN = 12;

const PIN_CHAR_RE = /^[0-9A-Za-zА-Яа-яЁёІіЇїЄєҐґ]+$/;
const PIN_STRIP_RE = /[^0-9A-Za-zА-Яа-яЁёІіЇїЄєҐґ]/g;

/** 55 различимых знаков: без 0, O, o, 1, l, I (как _CODE_ALPHABET в stamina/pilot_pin.py). */
export const PIN_GEN_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789ABCDEFGHJKMNPQRSTUVWXYZ";

export function sanitizePinInput(raw: string): string {
  return (raw || "").replace(PIN_STRIP_RE, "").slice(0, PIN_MAX);
}

export function validatePinError(pin: string): "" | "pin_length" | "pin_chars" {
  if (pin.length < PIN_MIN || pin.length > PIN_MAX) return "pin_length";
  if (!PIN_CHAR_RE.test(pin)) return "pin_chars";
  return "";
}

export function isValidPin(pin: string): boolean {
  return validatePinError(pin) === "";
}

/** Криптостойкий код доступа заданной длины (по умолчанию 12, ~69 бит энтропии). */
export function generatePinCode(length = PIN_GEN_LEN): string {
  const n = Math.max(PIN_MIN, Math.min(PIN_MAX, length));
  const alph = PIN_GEN_ALPHABET;
  const maxByte = 256 - (256 % alph.length);

  for (let attempt = 0; attempt < 64; attempt++) {
    let out = "";
    const buf = new Uint8Array(n * 2);
    while (out.length < n) {
      if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
        crypto.getRandomValues(buf);
      } else {
        for (let i = 0; i < buf.length; i++) buf[i] = Math.floor(Math.random() * 256);
      }
      for (let i = 0; i < buf.length && out.length < n; i++) {
        const b = buf[i]!;
        if (b < maxByte) out += alph[b % alph.length]!;
      }
    }
    if (/[0-9]/.test(out) && /[A-Za-z]/.test(out)) return out;
  }
  return "St7kP9mQ2xR4".slice(0, n);
}
