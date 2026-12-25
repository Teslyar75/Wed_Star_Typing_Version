/**
 * Текст сообщения. Никакого HTML: разбираем строку и строим узлы React, поэтому чужая разметка
 * остаётся текстом. Картинки по чужим адресам не грузим — они выдали бы адрес читателя.
 */
import type { ReactNode } from "react";

const TOKEN = /(https?:\/\/[^\s<>"]+)|`([^`\n]+)`|\*\*([^*\n]+)\*\*|\*([^*\s][^*\n]*)\*/g;

export function richText(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of text.matchAll(TOKEN)) {
    let raw = m[0];
    let node: ReactNode;
    if (m[1]) {
      raw = raw.replace(/[.,;:!?)\]]+$/, "");
      node = (
        <a key={m.index} href={raw} target="_blank" rel="noopener noreferrer nofollow">
          {raw}
        </a>
      );
    } else if (m[2]) node = <code key={m.index}>{m[2]}</code>;
    else if (m[3]) node = <strong key={m.index}>{m[3]}</strong>;
    else node = <em key={m.index}>{m[4]}</em>;
    out.push(text.slice(at, m.index), node);
    at = m.index + raw.length;
  }
  out.push(text.slice(at));
  return out;
}
