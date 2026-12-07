import { describe, expect, it } from "vitest";
import { ENTRY_DICTS, ENTRY_KEYS } from "./entryI18n";
import { ENTRY_HELP } from "./entryHelp";

describe("ВХОД В КАБИНУ — i18n", () => {
  it("все строки есть на ru/uk/en/de", () => {
    for (const lang of ["ru", "uk", "en", "de"]) {
      const d = ENTRY_DICTS[lang]!;
      const missing = ENTRY_KEYS.filter((k) => !d[k]);
      expect(missing, lang).toEqual([]);
    }
  });
  it("en/de/uk не остались русскими там, где перевод обязателен", () => {
    for (const k of ["title", "takeoff", "new_pilot", "import", "keys_roster"]) {
      expect(ENTRY_DICTS.en![k]).not.toEqual(ENTRY_DICTS.ru![k]);
      expect(ENTRY_DICTS.de![k]).not.toEqual(ENTRY_DICTS.ru![k]);
      expect(ENTRY_DICTS.uk![k]).not.toEqual(ENTRY_DICTS.ru![k]);
    }
  });
  it("F1: справка по каждому режиму на 4 языках", () => {
    for (const lang of ["ru", "uk", "en", "de"]) {
      for (const v of ["roster", "first", "wizard", "import", "honor", "account", "keys"] as const) {
        expect(ENTRY_HELP[lang]![v].length, `${lang}/${v}`).toBeGreaterThan(0);
      }
    }
  });
});

import { generatePinCode, isValidPin, PIN_GEN_ALPHABET, sanitizePinInput, validatePinError } from "./pinCode";

describe("код доступа 4–32 (pinCode)", () => {
  it("принимает цифры, латиницу и кириллицу 4–32 знака", () => {
    expect(isValidPin("1234")).toBe(true);
    expect(isValidPin("Ab12")).toBe(true);
    expect(isValidPin("Орёл2026")).toBe(true);
    expect(isValidPin("Їжак99")).toBe(true);
    expect(validatePinError("123")).toBe("pin_length");
    expect(validatePinError("a".repeat(33))).toBe("pin_length");
    expect(validatePinError("ab 12")).toBe("pin_chars");
  });

  it("sanitizePinInput пропускает буквы и убирает пробелы/спецсимволы", () => {
    expect(sanitizePinInput("Ab 12-Орёл!")).toBe("Ab12Орёл");
  });

  it("generatePinCode создаёт 12 различимых знаков (цифра + буква, без 0/O/o/1/l/I)", () => {
    const allowed = new Set(PIN_GEN_ALPHABET.split(""));
    for (let i = 0; i < 20; i++) {
      const code = generatePinCode();
      expect(code).toHaveLength(12);
      expect(isValidPin(code)).toBe(true);
      expect(/[0-9]/.test(code)).toBe(true);
      expect(/[A-Za-z]/.test(code)).toBe(true);
      for (const ch of code) expect(allowed.has(ch)).toBe(true);
      expect(/[0Oo1lI]/.test(code)).toBe(false);
    }
  });
});
