import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchLanguages, withEnglishCard } from "./api";

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

describe("fetchLanguages", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("приводит строки каталога {languages:[...]} к LanguagePlugin", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          languages: [
            {
              code: "de",
              name: "Немецкий",
              native_name: "Deutsch",
              flag: "🇩🇪",
              available_sections: ["words", "grammar"],
            },
          ],
        }),
      ),
    );

    const plugins = await fetchLanguages();

    expect(plugins).toHaveLength(1);
    expect(plugins[0]).toMatchObject({
      code: "de",
      name_target: "Немецкий",
      name_native: "Deutsch",
      flag_emoji: "🇩🇪",
      sections: ["words", "grammar"],
    });
  });

  it("принимает и голый массив", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse([
          {
            code: "en",
            name_target: "Английский",
            name_native: "English",
            flag_emoji: "🇬🇧",
            sections: ["words"],
          },
        ]),
      ),
    );

    const plugins = await fetchLanguages();

    expect(plugins).toHaveLength(1);
    expect(plugins[0].code).toBe("en");
    expect(plugins[0].name_target).toBe("Английский");
  });

  it("не падает на пустом ответе", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({})));

    await expect(fetchLanguages()).resolves.toEqual([]);
  });
});

describe("withEnglishCard", () => {
  it("добавляет EN, если каталог пуст или без английского", () => {
    expect(withEnglishCard([])).toEqual([
      expect.objectContaining({ code: "en", name_native: "English" }),
    ]);
    const de = withEnglishCard([
      {
        code: "de",
        name_target: "Немецкий",
        name_native: "Deutsch",
        flag_emoji: "x",
        sections: [],
        freq_sets: [],
        cefr_levels: [],
      },
    ], "Английский");
    expect(de.map((p) => p.code)).toEqual(["en", "de"]);
    expect(de[0].name_target).toBe("Английский");
  });

  it("не дублирует EN из каталога", () => {
    const plugins = withEnglishCard([
      {
        code: "en",
        name_target: "English",
        name_native: "English",
        flag_emoji: "x",
        sections: ["words"],
        freq_sets: [],
        cefr_levels: [],
      },
    ]);
    expect(plugins).toHaveLength(1);
    expect(plugins[0].sections).toEqual(["words"]);
  });
});
