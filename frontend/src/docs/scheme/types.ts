/** Формат схем и макетов — общий с десктопом (stamina/scheme_core.py). */
export const SHAPES = ["start", "step", "if", "io", "db", "service", "user", "note", "frame"] as const;
export type Shape = (typeof SHAPES)[number];
export const COLORS = ["blue", "green", "amber", "red", "violet", "gray"] as const;
export type Color = (typeof COLORS)[number];
export type Side = "t" | "r" | "b" | "l";
export const SIDES: Side[] = ["t", "r", "b", "l"];
export const BLOCKS = ["header", "menu", "hero", "text", "image", "cards", "form", "buttons", "footer"] as const;
export type BlockType = (typeof BLOCKS)[number];

export type FlowNode = { id: string; shape: Shape; x: number; y: number; w: number; h: number; text: string; color: Color };
export type FlowEdge = {
  id: string; from: string; to: string; text: string; fs?: Side; ts?: Side; dash?: boolean; arrow?: "both" | "none";
};
export type Flow = { v: 1; kind: "flow"; nodes: FlowNode[]; edges: FlowEdge[] };

export type Item = { text: string; note: string; to: string };
export type Block = { id: string; type: BlockType; title: string; text: string; items: Item[] };
export type Page = { id: string; name: string; blocks: Block[] };
export type Site = { v: 1; kind: "site"; accent: Color; pages: Page[] };
export type Scheme = Flow | Site;

export const SIZES: Record<Shape, [number, number]> = {
  start: [160, 40], step: [160, 60], if: [180, 120], io: [180, 60], db: [140, 80],
  service: [180, 60], user: [120, 80], note: [160, 80], frame: [420, 260],
};
export const DEFAULT_COLOR: Record<Shape, Color> = {
  start: "green", step: "blue", if: "amber", io: "violet", db: "gray", service: "blue", user: "green", note: "amber", frame: "gray",
};
export const LIMITS = { nodes: 1000, edges: 2000, pages: 30, blocks: 60, items: 24, text: 2000, label: 200 };
export const GRID = 10;

export type Prim = { ref?: string } & (
  | { k: "rect"; x: number; y: number; w: number; h: number; r: number; fill: string; stroke: string; sw: number; dash: boolean }
  | { k: "ellipse"; x: number; y: number; w: number; h: number; fill: string; stroke: string; sw: number }
  | { k: "poly"; pts: number[][]; fill: string; stroke: string; sw: number }
  | { k: "line"; pts: number[][]; stroke: string; sw: number; dash: boolean }
  | { k: "text"; x: number; y: number; s: string; size: number; color: string; a: "m" | "l"; b: boolean }
);
export type Scene = { x: number; y: number; w: number; h: number; items: Prim[] };
export type PageScene = Scene & {
  blocks: { id: string; y: number; h: number }[];
  hits: { x: number; y: number; w: number; h: number; to: string }[];
};
