// 벽돌깨기 판 모양을 무작위로 만들어요.
// 모양 하나(다이아몬드, 하트, 물결…)를 고르고, 가끔 좌우 대칭 무늬를 섞거나 구멍을 뚫어요.
// 결과는 칸마다 0(빈칸) 또는 1~3(벽돌을 깨려면 맞혀야 하는 횟수)이에요.

// 세로로 긴 판에 맞춰 가로 9칸 × 세로 12칸이에요.
export const COLS = 9;
export const ROWS = 12;

export type Layout = { name: string; cells: number[][] };

type Rng = () => number;

// 같은 씨앗이면 같은 판이 나와요 (시험할 때 편해요).
export function rng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Shape = { name: string; fill: (c: number, r: number, R: Rng) => boolean };

// 가운데 기준 좌표 (-1..1)
const cx = (c: number) => (c - (COLS - 1) / 2) / ((COLS - 1) / 2);
const cy = (r: number) => (r - (ROWS - 1) / 2) / ((ROWS - 1) / 2);

function shapes(R: Rng): Shape[] {
  // 모양마다 크기·굵기를 조금씩 흔들어서 같은 모양도 매번 달라 보이게 해요.
  const k = 0.8 + R() * 0.35;
  const band = 0.25 + R() * 0.25;
  const freq = 1 + Math.floor(R() * 3);
  const phase = R() * Math.PI * 2;
  const step = 2 + Math.floor(R() * 2);
  const mirror: boolean[][] = Array.from({ length: ROWS }, () =>
    Array.from({ length: Math.ceil(COLS / 2) }, () => R() < 0.55),
  );
  return [
    { name: "다이아몬드", fill: (c, r) => Math.abs(cx(c)) + Math.abs(cy(r)) <= k },
    { name: "고리", fill: (c, r) => Math.abs(Math.hypot(cx(c), cy(r)) - k * 0.75) <= band },
    { name: "피라미드", fill: (c, r) => Math.abs(cx(c)) <= (r + 1) / ROWS * k },
    { name: "역피라미드", fill: (c, r) => Math.abs(cx(c)) <= (ROWS - r) / ROWS * k },
    {
      name: "하트",
      fill: (c, r) => {
        const x = cx(c) * 1.25;
        const y = -cy(r) * 1.3 + 0.25;
        return (x * x + y * y - 1) ** 3 - x * x * y ** 3 <= 0;
      },
    },
    {
      name: "물결",
      fill: (c, r) => Math.abs(cy(r) - Math.sin(cx(c) * Math.PI * freq + phase) * 0.6) <= band + 0.15,
    },
    { name: "체크", fill: (c, r) => (Math.floor(c / (step - 1)) + Math.floor(r / (step - 1))) % 2 === 0 },
    { name: "줄무늬", fill: (_c, r) => r % step !== step - 1 },
    { name: "기둥", fill: (c) => c % step !== step - 1 },
    { name: "십자", fill: (c, r) => Math.abs(cx(c)) <= band * 0.8 || Math.abs(cy(r)) <= band * 0.9 },
    { name: "엑스", fill: (c, r) => Math.abs(Math.abs(cx(c)) - Math.abs(cy(r))) <= band * 0.9 },
    // 좌우 대칭 무작위 무늬 (아이콘 만들 때 쓰는 방식)
    { name: "무늬", fill: (c, r) => mirror[r][Math.min(c, COLS - 1 - c)] },
  ];
}

function count(cells: number[][]) {
  return cells.reduce((n, row) => n + row.filter((v) => v > 0).length, 0);
}

export function makeLayout(stage: number, seed = Math.floor(Math.random() * 2 ** 31)): Layout {
  const R = rng(seed);
  for (let tries = 0; tries < 30; tries++) {
    const list = shapes(R);
    const shape = list[Math.floor(R() * list.length)];
    let on = (c: number, r: number) => shape.fill(c, r, R);
    let name = shape.name;

    // 가끔 다른 모양과 겹치거나(합집합) 빼서(구멍) 더 낯선 모양을 만들어요.
    const mix = R();
    if (mix < 0.3) {
      const other = list[Math.floor(R() * list.length)];
      if (other !== shape) {
        const base = on;
        if (R() < 0.5) {
          on = (c, r) => base(c, r) || other.fill(c, r, R);
          name = `${shape.name}+${other.name}`;
        } else {
          on = (c, r) => base(c, r) && !other.fill(c, r, R);
          name = `${shape.name}-${other.name}`;
        }
      }
    }

    // 단단한 벽돌은 스테이지가 오를수록 많아져요. 좌우 대칭으로 놓아요.
    const p2 = Math.min(0.5, 0.12 * (stage - 1));
    const p3 = stage >= 4 ? Math.min(0.3, 0.06 * (stage - 3)) : 0;
    const cells: number[][] = Array.from({ length: ROWS }, () => Array(COLS).fill(0));
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c <= (COLS - 1) / 2; c++) {
        if (!on(c, r)) continue;
        const roll = R();
        const hp = roll < p3 ? 3 : roll < p3 + p2 ? 2 : 1;
        cells[r][c] = hp;
        cells[r][COLS - 1 - c] = hp;
      }
    }
    const n = count(cells);
    // 너무 비거나 꽉 찬 판은 다시 뽑아요.
    if (n >= 16 && n <= COLS * ROWS * 0.85) return { name, cells };
  }
  // 거의 안 일어나지만, 계속 실패하면 다이아몬드로 해요.
  const cells = Array.from({ length: ROWS }, (_, r) =>
    Array.from({ length: COLS }, (_, c) => (Math.abs(cx(c)) + Math.abs(cy(r)) <= 1 ? 1 : 0)),
  );
  return { name: "다이아몬드", cells };
}
