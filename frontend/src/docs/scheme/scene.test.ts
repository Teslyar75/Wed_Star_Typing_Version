import { describe, expect, it } from "vitest";
import cases from "./scheme_cases.json";
import { fitHeight, flowScene, pageScene } from "./scene";
import type { Flow, Scheme, Site } from "./types";

/** Общие примеры с десктопом (tests/test_scheme_core.py): рисунок обязан совпасть до пикселя. */
describe("раскладка совпадает с десктопом", () => {
  (cases as unknown as { data: Scheme; scene?: unknown; fit?: number[]; pages?: unknown[][] }[]).forEach((c, i) => {
    it(`пример ${i + 1}: ${c.data.kind}`, () => {
      if (c.data.kind === "flow") {
        const d = c.data as Flow;
        expect(flowScene(d)).toEqual(c.scene);
        expect(d.nodes.map(fitHeight)).toEqual(c.fit);
      } else {
        const d = c.data as Site;
        d.pages.forEach((p, k) => {
          expect(pageScene(d, p, false)).toEqual(c.pages![k][0]);
          expect(pageScene(d, p, true)).toEqual(c.pages![k][1]);
        });
      }
    });
  });
});
