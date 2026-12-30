/** Текст книги для инструментов читалки: фразы, поиск, слово под курсором (десктоп — book_tools.py, reader_tts.py). */
export type Span = { a: number; b: number };
export type Mark = Span & { text: string; note: string; ts: number };
export type Seg = Span & { text: string };

const MIN = 24;
const MAX = 320;

/** Книга → фразы с границами в символах. Короткие приклеиваются к следующей, длинные режутся по запятым. */
export function segments(book: string): Seg[] {
  const out: Seg[] = [];
  const push = (a: number, b: number) => {
    while (a < b && /\s/.test(book[a]!)) a++;
    while (b > a && /\s/.test(book[b - 1]!)) b--;
    if (a < b) out.push({ a, b, text: book.slice(a, b) });
  };
  const cut = (a: number, b: number) => {
    while (b - a > MAX) {
      const win = book.slice(a, a + MAX);
      let k = Math.max(win.lastIndexOf(", "), win.lastIndexOf("; "), win.lastIndexOf(": ")) + 1;
      if (k < MAX / 2) k = win.lastIndexOf(" ");
      if (k < MAX / 3) k = MAX;
      push(a, a + k);
      a += k;
    }
    push(a, b);
  };
  let from = 0;
  for (const para of book.split("\n\n")) {
    const end = from + para.length;
    let start = from;
    for (const m of para.matchAll(/[.!?…]["'»”)]*\s+/g)) {
      const at = from + m.index + m[0].length;
      if (at - start < MIN) continue;
      cut(start, at);
      start = at;
    }
    if (start < end) {
      const last = out[out.length - 1];
      if (end - start < MIN && last && last.a >= from && end - last.a <= MAX) {
        last.b = end;
        last.text = book.slice(last.a, end);
      } else cut(start, end);
    }
    from = end + 2;
  }
  return out;
}

export const segAt = (segs: Seg[], at: number): number => {
  const i = segs.findIndex((s) => s.b > at);
  return i < 0 ? Math.max(0, segs.length - 1) : i;
};

/** Все места запроса: без учёта регистра, е = ё, любой пробел равен любому. */
export function findAll(book: string, query: string, limit = 500): Span[] {
  const words = query.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const pat = words.map((w) => w.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[её]/g, "[её]")).join("\\s+");
  const out: Span[] = [];
  for (const m of book.matchAll(new RegExp(pat, "giu"))) {
    out.push({ a: m.index, b: m.index + m[0].length });
    if (out.length >= limit) break;
  }
  return out;
}

export function wordAt(book: string, at: number): Span | null {
  const from = Math.max(0, at - 80);
  for (const m of book.slice(from, at + 80).matchAll(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)) {
    const a = from + m.index;
    if (a <= at && at < a + m[0].length) return { a, b: a + m[0].length };
  }
  return null;
}

/** Где начинается каждая страница: страницы — куски книги по порядку. */
export function pageStarts(book: string, pages: string[]): number[] {
  let at = 0;
  return pages.map((p) => {
    const i = book.indexOf(p, at);
    const start = i < 0 ? at : i;
    at = start + p.length;
    return start;
  });
}

/** Кусок текста, разрезанный по отметкам: [текст, начало, классы]. */
export function pieces(text: string, base: number, marks: (Span & { cls: string })[]): [string, number, string][] {
  const here = marks.filter((m) => m.a < base + text.length && m.b > base);
  const cuts = [...new Set([0, text.length, ...here.flatMap((m) => [m.a - base, m.b - base])])]
    .filter((n) => n >= 0 && n <= text.length).sort((x, y) => x - y);
  return cuts.slice(1).map((end, i) => {
    const a = cuts[i]!;
    return [text.slice(a, end), base + a, here.filter((m) => m.a < base + end && m.b > base + a).map((m) => m.cls).join(" ")];
  });
}

export function loadMarks(id: number | null): Mark[] {
  try {
    const rows = JSON.parse(localStorage.getItem(`st_book_marks:${id ?? 0}`) || "[]") as Mark[];
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}
export const saveMarks = (id: number | null, rows: Mark[]): void => {
  try {
    localStorage.setItem(`st_book_marks:${id ?? 0}`, JSON.stringify(rows));
  } catch { /* приватный режим: отметки живут до закрытия */ }
};
