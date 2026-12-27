import { describe, expect, it } from "vitest";
import { picturesOf, visible, when, wordCount } from "./docsApi";
import { mdToHtml, mdToPlain } from "./docsMd";

const KEY = "0123456789abcdef";
const DATA = "data:image/png;base64,iVBO==AAAA==";
const url = (k: string) => `/api/docs/7/files/${k}`;

describe("картинки в тексте документа", () => {
  it("метка становится картинкой с шириной", () => {
    const html = mdToHtml("", `до ![Схема|320](st:${KEY}) после`, url);
    expect(html).toContain(`src="/api/docs/7/files/${KEY}"`);
    expect(html).toContain("width:320px");
    expect(html).toContain(`data-key="${KEY}"`);
  });

  it("прежние картинки внутри текста показываются, а не печатаются кодом", () => {
    const html = mdToHtml("", `==x== <img src="${DATA}" width="400"> <img src="${DATA}">`, url);
    expect(html.match(/<img /g)).toHaveLength(2);
    expect(html).toContain("<mark>x</mark>");
    expect(html).not.toContain("&lt;img");
  });

  it("чужая разметка остаётся текстом", () => {
    const html = mdToHtml("<b>", `<img src=x onerror=alert(1)> <img src="${DATA}" width="1" onerror="alert(1)"> [a](javascript:alert(1)) <script>1</script>`, url);
    expect(html).not.toMatch(/onerror="|<script|href="javascript|<b>/);
  });

  it("картинки не считаются словами и не читаются вслух", () => {
    const body = `раз ![|300](st:${KEY}) два <img src="${DATA}" width="400">`;
    expect(wordCount(body)).toBe(2);
    expect(mdToPlain(body)).not.toMatch(/base64|st:/);
    expect(visible(body)).toContain("два");
    expect(picturesOf(body)).toEqual([{ key: KEY, width: 300, at: 4, mark: `![|300](st:${KEY})` }]);
  });

  it("дата в списке короткая", () => {
    const now = new Date(2026, 11, 26, 15, 0);
    expect(when(new Date(2026, 11, 26, 9, 5).toISOString(), now)).toBe("09:05");
    expect(when(new Date(2026, 1, 3).toISOString(), now)).toBe("03.02");
    expect(when(new Date(2025, 1, 3).toISOString(), now)).toBe("03.02.25");
    expect(when(null, now)).toBe("");
  });
});
