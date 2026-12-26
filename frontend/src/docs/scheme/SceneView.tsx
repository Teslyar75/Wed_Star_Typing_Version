/** Фигуры сцены → SVG. Надписи — обычный текст React: разметка из схемы в страницу не попадает. */
import { memo } from "react";
import { colorOf, rnd } from "./scene";
import type { Prim } from "./types";

function One({ it, accent }: { it: Prim; accent?: string }) {
  if (it.k === "text") {
    return (
      <text x={it.x} y={rnd(it.y + it.size * 0.35)} fontSize={it.size} fill={colorOf(it.color, accent)} fontWeight={it.b ? 700 : 400}
        textAnchor={it.a === "m" ? "middle" : "start"} xmlSpace="preserve">
        {it.s}
      </text>
    );
  }
  const line = { stroke: colorOf(it.stroke, accent), strokeWidth: it.sw, strokeLinejoin: "round" as const };
  if (it.k === "line") return <polyline points={it.pts.join(" ")} fill="none" {...line} strokeDasharray={it.dash ? "8 6" : undefined} />;
  const fill = colorOf(it.fill, accent);
  if (it.k === "poly") return <polygon points={it.pts.join(" ")} fill={fill} {...line} />;
  if (it.k === "ellipse") return <ellipse cx={it.x + it.w / 2} cy={it.y + it.h / 2} rx={it.w / 2} ry={it.h / 2} fill={fill} {...line} />;
  return <rect x={it.x} y={it.y} width={it.w} height={it.h} rx={it.r} fill={fill} {...line} strokeDasharray={it.dash ? "8 6" : undefined} />;
}

/** Группа фигур одного узла; перерисовывается, только если узел изменился (items — новый массив). */
export const Shapes = memo(function Shapes({ items, accent }: { items: Prim[]; accent?: string }) {
  return (
    <>
      {items.map((it, i) => (
        <One key={i} it={it} accent={accent} />
      ))}
    </>
  );
});
