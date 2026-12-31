/** Слово из текста → возможные начальные формы. Правила те же, что на десктопе (stamina/english/word_pick.py). */
const FORMS: Record<string, string> = {
  go: "went gone", be: "was were been", have: "had has", do: "did does done", say: "said", make: "made", come: "came",
  take: "took taken", see: "saw seen", know: "knew known", get: "got gotten", give: "gave given", find: "found",
  think: "thought", tell: "told", become: "became", leave: "left", feel: "felt", bring: "brought", begin: "began begun",
  keep: "kept", hold: "held", write: "wrote written", stand: "stood", hear: "heard", mean: "meant", meet: "met",
  run: "ran", pay: "paid", sit: "sat", speak: "spoke spoken", lead: "led", grow: "grew grown", lose: "lost",
  fall: "fell fallen", send: "sent", build: "built", understand: "understood", draw: "drew drawn", break: "broke broken",
  spend: "spent", rise: "rose risen", drive: "drove driven", buy: "bought", wear: "wore worn", choose: "chose chosen",
  child: "children", man: "men", woman: "women", foot: "feet", tooth: "teeth", mouse: "mice", good: "better best",
  bad: "worse worst", eat: "ate eaten", forget: "forgot forgotten", hide: "hid hidden", throw: "threw thrown",
  catch: "caught", teach: "taught", fight: "fought", sell: "sold", sleep: "slept", sing: "sang sung", swim: "swam",
  fly: "flew flown", drink: "drank", win: "won", wake: "woke woken",
};
const IRREGULAR = new Map(Object.entries(FORMS).flatMap(([base, forms]) => forms.split(" ").map((f) => [f, base] as const)));

export const normalizeWord = (raw: string): string =>
  raw.toLowerCase().replace(/’/g, "'").replace(/^['-]+|['-]+$/g, "").replace(/'s$/, "");

export function lemmaCandidates(raw: string, lang = "en"): string[] {
  const w = normalizeWord(raw);
  const out = [w];
  if (lang !== "en" || !w) return out.filter(Boolean);
  out.push(IRREGULAR.get(w) ?? "");
  const short = /^(.+)'(ll|re|ve|d|m|t)$/.exec(w);
  if (short) {
    out.push(short[1]!);
    if (short[2] === "t" && short[1]!.endsWith("n")) out.push(short[1]!.slice(0, -1));
  }
  const n = w.length;
  const stem = (base: string) => {
    out.push(base, `${base}e`);
    if (base.length > 2 && base.at(-1) === base.at(-2)) out.push(base.slice(0, -1));
  };
  if (n > 4 && w.endsWith("ies")) out.push(`${w.slice(0, -3)}y`);
  if (n > 3 && w.endsWith("es")) out.push(w.slice(0, -2), w.slice(0, -1));
  if (n > 3 && w.endsWith("s") && !w.endsWith("ss")) out.push(w.slice(0, -1));
  if (n > 4 && w.endsWith("ied")) out.push(`${w.slice(0, -3)}y`);
  if (n > 3 && w.endsWith("ed")) stem(w.slice(0, -2));
  if (n > 4 && w.endsWith("ing")) stem(w.slice(0, -3));
  if (n > 4 && w.endsWith("ily")) out.push(`${w.slice(0, -3)}y`);
  if (n > 4 && w.endsWith("ly")) out.push(w.slice(0, -2));
  if (n > 4 && w.endsWith("er")) out.push(w.slice(0, -2), w.slice(0, -1));
  if (n > 5 && w.endsWith("est")) out.push(w.slice(0, -3), w.slice(0, -2));
  return [...new Set(out.filter(Boolean))];
}
