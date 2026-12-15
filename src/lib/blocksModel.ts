// 블록 조립의 규칙: 블록 데이터, 칸 차지, 끼우기 규칙, 저장 형식 검사.
// 화면(Three.js)과 상관없는 순수한 계산만 있어요.

// 바닥판 크기 (한 변의 돌기 수)
export const PLATE_SIZES = [16, 32, 48] as const;
export const DEFAULT_SIZE = 32;
export const MAX_N = 48;
export const MAX_LEVEL = 90; // 쌓을 수 있는 높이 (얇은 판 칸 수)

export type Kind = "brick" | "plate" | "tile";
// 높이 칸 수 (얇은 판 하나가 한 칸, 브릭은 세 칸)
export const HEIGHT: Record<Kind, number> = { brick: 3, plate: 1, tile: 1 };

// 저장되는 블록 하나. w·d 는 회전이 반영된 바닥 크기(x·z 방향 칸 수), x·z 는 바닥판 칸, y 는 높이 칸.
export type Piece = { kind: Kind; w: number; d: number; x: number; y: number; z: number; color: string };
// 색을 뺀 모양과 자리 (칸 계산용)
export type Block = Omit<Piece, "color">;
// 지금 손에 든 블록 (돌리기 전 크기)
export type Spec = { kind: Kind; w: number; d: number; color: string };
export type Tool = "place" | "select" | "remove" | "paint" | "pick";

// 저장 형식: 바닥판 크기 + 블록들
export type Saved = { n: number; pieces: Piece[] };

export const isPlateSize = (n: number): n is (typeof PLATE_SIZES)[number] => PLATE_SIZES.includes(n as (typeof PLATE_SIZES)[number]);

// 모양과 자리가 같으면 같은 블록이에요 (색은 안 봐요).
export const samePiece = (a: Block, b: Block) =>
  a.x === b.x && a.y === b.y && a.z === b.z && a.kind === b.kind && a.w === b.w && a.d === b.d;

export const plain = (p: Piece): Piece => ({ kind: p.kind, w: p.w, d: p.d, x: p.x, y: p.y, z: p.z, color: p.color });

export const moved = <T extends Block>(p: T, dx: number, dy: number, dz: number): T => ({ ...p, x: p.x + dx, y: p.y + dy, z: p.z + dz });

export function isPiece(v: unknown, plateN = MAX_N): v is Piece {
  const p = v as Piece;
  return (
    !!p &&
    (p.kind === "brick" || p.kind === "plate" || p.kind === "tile") &&
    [p.w, p.d, p.x, p.y, p.z].every((c) => Number.isInteger(c) && c >= 0) &&
    p.w >= 1 && p.d >= 1 && p.x + p.w <= plateN && p.z + p.d <= plateN && p.y + HEIGHT[p.kind] <= MAX_LEVEL &&
    typeof p.color === "string" && /^#[0-9a-f]{6}$/i.test(p.color)
  );
}

// 저장된 값(localStorage·작품 파일)을 읽어요. 예전 형식(블록 배열만)도 읽어요.
// 읽을 수 없는 블록은 빼고, total 에는 원래 블록 수를 담아요. 블록 목록이 없으면 null.
export function parseSaved(v: unknown): { saved: Saved; total: number } | null {
  const raw = v as { n?: unknown; pieces?: unknown } | null;
  const pieces: unknown = Array.isArray(v) ? v : raw?.pieces;
  if (!Array.isArray(pieces)) return null;
  const n = Number(Array.isArray(v) ? DEFAULT_SIZE : raw?.n);
  const plateN = isPlateSize(n) ? n : DEFAULT_SIZE;
  return { saved: { n: plateN, pieces: pieces.filter((p) => isPiece(p, plateN)).map(plain) }, total: pieces.length };
}

// 판 크기를 바꿀 때 가운데를 맞춰 옮긴 블록들 (판 밖으로 나가는 블록은 빠져요)
export function shifted(pieces: Piece[], from: number, to: number): Piece[] {
  const off = Math.floor((to - from) / 2);
  return pieces.map((p) => moved(p, off, 0, off)).filter((p) => p.x >= 0 && p.z >= 0 && p.x + p.w <= to && p.z + p.d <= to);
}

const key = (x: number, y: number, z: number) => `${x},${y},${z}`;

// 블록이 차지하는 칸들
function* cellsOf(b: Block) {
  const h = HEIGHT[b.kind];
  for (let i = 0; i < b.w; i++) for (let j = 0; j < b.d; j++) for (let l = 0; l < h; l++) yield key(b.x + i, b.y + l, b.z + j);
}

// 어느 칸에 어느 블록(id)이 있는지 기억하고, 끼우기 규칙을 계산해요.
export class Cells {
  private map = new Map<string, number>();

  occupy(b: Block, id: number) {
    for (const k of cellsOf(b)) this.map.set(k, id);
  }

  vacate(b: Block) {
    for (const k of cellsOf(b)) this.map.delete(k);
  }

  idAt(x: number, y: number, z: number) {
    return this.map.get(key(x, y, z));
  }

  collides(b: Block) {
    for (const k of cellsOf(b)) if (this.map.has(k)) return true;
    return false;
  }

  // 바로 밑에 블록(또는 바닥판)이 있거나, 바로 위 블록 밑면에 붙으면 끼울 수 있어요.
  attached(b: Block) {
    if (b.y === 0) return true;
    const top = b.y + HEIGHT[b.kind];
    for (let i = 0; i < b.w; i++)
      for (let j = 0; j < b.d; j++)
        if (this.map.has(key(b.x + i, b.y - 1, b.z + j)) || this.map.has(key(b.x + i, top, b.z + j))) return true;
    return false;
  }

  // 판 안에 있고, 너무 높지 않고, 다른 블록과 겹치지 않으면 놓을 수 있어요.
  canPlace(b: Block, plateN: number) {
    return (
      b.x >= 0 && b.z >= 0 && b.y >= 0 &&
      b.x + b.w <= plateN && b.z + b.d <= plateN && b.y + HEIGHT[b.kind] <= MAX_LEVEL &&
      !this.collides(b)
    );
  }

  // 여러 블록을 (dx, dz) 만큼 통째로 옮길 때 끼워질 높이 변화. 너무 높으면 null.
  // (옮기는 블록의 칸은 미리 vacate 해 두고 불러요)
  settle(sel: Block[], dx: number, dz: number, dy0: number): number | null {
    const minY = Math.min(...sel.map((p) => p.y));
    const hits = (dy: number) => sel.some((p) => this.collides(moved(p, dx, dy, dz)));
    const held = (dy: number) => sel.some((p) => this.attached(moved(p, dx, dy, dz)));
    let dy = Math.max(-minY, dy0);
    while (hits(dy)) dy++;
    while (minY + dy > 0 && !held(dy) && !hits(dy - 1)) dy--;
    return sel.some((p) => p.y + dy + HEIGHT[p.kind] > MAX_LEVEL) ? null : dy;
  }
}

// ---- 연결점 ----
// 블록은 연결점끼리 끼워져요: 바닥판·블록 윗면의 돌기(top), 블록 밑면의 돌기 구멍(bottom).
// 타일은 윗면이 매끈해서 돌기가 없어요.

export type Socket = { x: number; z: number; level: number; side: "top" | "bottom" };
// 손에 든 블록에서 연결점에 맞출 돌기 (바닥 크기 기준 x·z 칸)
export type Anchor = { i: number; j: number };

// 지금 드러나 있는(다른 블록에 가려지지 않은) 연결점들
export function sockets(pieces: Block[], cells: Cells, plateN: number): Socket[] {
  const out: Socket[] = [];
  for (let x = 0; x < plateN; x++)
    for (let z = 0; z < plateN; z++) if (cells.idAt(x, 0, z) === undefined) out.push({ x, z, level: 0, side: "top" });
  for (const p of pieces) {
    const top = p.y + HEIGHT[p.kind];
    for (let i = 0; i < p.w; i++)
      for (let j = 0; j < p.d; j++) {
        const x = p.x + i;
        const z = p.z + j;
        if (p.kind !== "tile" && top < MAX_LEVEL && cells.idAt(x, top, z) === undefined) out.push({ x, z, level: top, side: "top" });
        if (p.y > 0 && cells.idAt(x, p.y - 1, z) === undefined) out.push({ x, z, level: p.y, side: "bottom" });
      }
  }
  return out;
}

// 손에 든 블록의 기준 돌기를 연결점에 맞춘 자리. 타일은 돌기가 없어서 블록 밑에 매달 수 없어요.
export function snapTo<T extends Block>(s: Socket, held: Omit<T, "x" | "y" | "z">, anchor: Anchor): T | null {
  if (s.side === "bottom" && held.kind === "tile") return null;
  const y = s.side === "top" ? s.level : s.level - HEIGHT[held.kind];
  return { ...held, x: s.x - anchor.i, y, z: s.z - anchor.j } as T;
}
