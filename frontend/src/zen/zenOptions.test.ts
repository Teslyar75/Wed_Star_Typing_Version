import { describe, expect, it } from "vitest";
import { PortalTest } from "./zenEngine";
import { change, DEFAULTS, loadBook, normalize, optionChoices, programOf, tr, withProgram, wrongShift } from "./zenOptions";
import { keyForChar } from "../typing/layouts";

const run = (words: string[], text: string, opts = {}, step = 0.1) => {
  const t = new PortalTest(words, "words", words.length, normalize(opts));
  [...text].forEach((ch, i) => t.typeChar(ch, 100 + i * step));
  return t;
};

describe("zen training options", () => {
  it("matches the desktop list and explains everything in every language", async () => {
    const b = await loadBook();
    expect(b.defaults).toEqual(DEFAULTS);
    const rows = b.groups.flatMap((g) => g[1]);
    expect(rows.map((r) => r[0]).sort()).toEqual(Object.keys(DEFAULTS).sort());
    for (const [key, title, about, choices] of rows) {
      expect(new Set(choices.map((c) => c[0]))).toEqual(new Set(optionChoices[key]));
      for (const l of ["en", "de", "fr", "es", "it"]) for (const s of [title, about]) expect(tr(b, s, l)).not.toMatch(/[а-я]/i);
    }
    for (const [id, , about] of b.programs) {
      expect(about).toBeTruthy();
      expect(programOf(b, withProgram(b, change(DEFAULTS, "caret", "block"), id))).toBe(id);
    }
  });
  it("stop on error and no going back exclude each other", () => {
    const o = change(change(DEFAULTS, "stop", "word"), "confidence", "max");
    expect(o.stop).toBe("off");
    expect(change(o, "stop", "letter").confidence).toBe("off");
  });
  it("letter / word stop, backspace off", () => {
    const a = run(["ab", "cd"], "axb cd", { stop: "letter" });
    expect(a.finished).toBe(true); expect(a.wrongWords()).toEqual(["ab"]);
    const b = run(["ab", "cd"], "ax ", { stop: "word" });
    expect([b.wi, b.note]).toEqual([0, "word"]);
    const c = run(["ab", "cd"], "ax", { confidence: "max" });
    c.backspace(); expect(c.inputs).toEqual(["ax"]);
  });
  it("strictness and limits stop the test", () => {
    const w = Array<string>(9).fill("abcd");
    expect(run(["ab", "cd"], "ax ", { difficulty: "expert" }).failed).toBe("word");
    expect(run(["ab", "cd"], "ax", { difficulty: "master" }).failed).toBe("key");
    expect(run(w, "axxd ".repeat(6), { min_acc: 95 }).failed).toBe("acc");
    expect(run(w, "abcd ".repeat(4), { min_wpm: 40 }, 1).failed).toBe("wpm");
    expect(run(w, w.join(" "), { min_acc: 98, min_wpm: 60 }).failed).toBe("");
  });
  it("pace caret and opposite shift", () => {
    const t = new PortalTest(["abcd", "efgh"]);
    t.typeChar("a", 10);
    expect(t.paceAt(60, 11.4)).toEqual([1, 2]);
    expect(t.paceAt(60, 99)).toBeNull();
    expect(wrongShift("KeyA", "ShiftLeft")).toBe(true);
    expect(wrongShift("KeyA", "ShiftRight")).toBe(false);
    expect(wrongShift("KeyB", "ShiftLeft")).toBe(false);
    const u = new PortalTest(["Ab"]);
    u.typeChar("A", 1, false);
    expect([u.inputs[0], u.note]).toEqual(["", "shift"]);
  });
  it("keyboard hint knows Ukrainian and German letters", () => {
    expect([keyForChar("ї", "uk"), keyForChar("z", "de"), keyForChar("Ö", "de"), keyForChar("a")]).toEqual(["]", "y", ";", "a"]);
  });
});
