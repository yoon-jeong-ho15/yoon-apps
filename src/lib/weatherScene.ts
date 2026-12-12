import type { WeatherKind } from "../../api/weather";

// 바탕화면 날씨 그림을 글자판(64×22)으로 그려요. 칸마다 글자와 색 이름(c)을 가져요.
// 뒤에서 앞으로: 하늘(별·해·달·구름) → 먼 산 → 땅과 집·나무 → 앞쪽 풀밭과 연못 → 비·눈·안개.
// 그림은 전부 이 프로젝트를 위해 새로 그린 것이에요.

export const W = 64;
export const H = 22;
export const BOLT_PERIOD = 36; // 번개 주기 (틱)

export type Cell = { ch: string; c: string };
type Grid = Cell[][];
type ClassFn = (r: number, c: number, ch: string) => string;

const GROUND = 17; // 땅 줄
const SOLID = "solid"; // 물체 안쪽(비어 보이지만 뒤를 가리는 칸)
// 비·눈·연기가 그려질 수 있는 칸 (빈 하늘, 먼 산, 별, 물 위)
const PASS = new Set(["", "mtn", "mtnf", "star", "water", "ice"]);
// 눈이 쌓이는 물체
const CAPPABLE = new Set(["tree", "roof", "chim", "mtn", "fence", "ground", "shore"]);

// ── 그림 조각 ─────────────────────────────────────────────
// 공백은 투명, '$' 는 뒤를 가리는 빈칸이에요.

// 지정한 칸에 글자를 놓아 한 줄을 만들어요. 손으로 칸 수를 세다 틀리는 걸 막아요.
function line(...parts: [number, string][]) {
  let s = "";
  for (const [col, text] of parts) s = s.padEnd(col) + text;
  return s;
}

const SUN_BODY = [
  "  .-'''-.",
  " /$$$$$$$\\",
  "|$$$$$$$$$|",
  " \\$$$$$$$/",
  "  '-...-'",
];
// 햇살 두 장을 번갈아 보여줘서 반짝이게 해요. (해 몸통은 가운데 7~17칸)
const SUN_RAYS = [
  [
    line([7, "\\"], [12, "|"], [17, "/"]),
    line([4, "."], [20, "."]),
    line([3, "--"], [20, "--"]),
    line([1, "---"], [21, "---"]),
    line([3, "--"], [20, "--"]),
    line([4, "'"], [20, "'"]),
    line([7, "/"], [12, "|"], [17, "\\"]),
  ],
  [
    line([12, "'"]),
    line([5, "\\"], [19, "/"]),
    line([2, "."], [22, "."]),
    line([0, "--"], [23, "--"]),
    line([2, "'"], [22, "'"]),
    line([5, "/"], [19, "\\"]),
    line([12, "."]),
  ],
];

const MOON = [
  "  .-'''-.",
  " /$$$.-'",
  "|$$$/",
  "|$.$|",
  "|$$$\\",
  " \\$$$'-.",
  "  '-...-'",
];

const CLOUD_L = [
  "         .-~~~-.",
  "   .-~~~($$$$$$$)~~~-.",
  "  ($$$$$$$$$$$$$$$$$$$)",
  " ($$$$$$$$$$$$$$$$$$$$$)",
  "  `~-..___________..-~'",
];

const CLOUD_S = [
  "     .-~~-.",
  "  .-($$$$$$)-.",
  " ($$$$$$$$$$$$)",
  "  `-.______.-'",
];

const PINE_L = [
  "      ^",
  "     /^\\",
  "    /^^^\\",
  "   /^^^^^\\",
  "  /^^^^^^^\\",
  " /^^^^^^^^^\\",
  "     |||",
];
const PINE_M = [
  "    ^",
  "   /^\\",
  "  /^^^\\",
  " /^^^^^\\",
  "/^^^^^^^\\",
  "   |||",
];

const ROUND_TREE = [
  "   .-~~-.",
  " .'$$$$$$'.",
  "($$,$$$$'$$)",
  " '.$$$$,$.'",
  "   '-..-'",
  "     ||",
  "     ||",
];

const HOUSE = [
  "             ||",
  "   __________||__",
  "  /$$$$$$$$$$$$$$\\",
  " /$$$$$$$$$$$$$$$$\\",
  "/__________________\\",
  " |$.--.$$.--.$.-.$|",
  " |$|++|$$|++|$|$|$|",
  " |$'--'$$'--'$|o|$|",
  " |____________|_|_|",
];
const HOUSE_X = 18;
const HOUSE_Y = GROUND - (HOUSE.length - 1);
const houseClass: ClassFn = (r, c) => {
  if (r <= 1 && (c === 13 || c === 14)) return "chim";
  if (r <= 4) return "roof";
  if (r <= 7 && ((c >= 3 && c <= 6) || (c >= 9 && c <= 12))) return "win";
  if (c >= 14 && c <= 16) return "door";
  return "wall";
};

const FENCE = ["|  |  |  |", "+--+--+--+", "|  |  |  |"];

const POND = [
  "   _.--~~~~~~~~~~~~~~~~--._",
  " .'                      '.",
  "(                          )",
  " '-.____________________.-'",
];
const POND_X = 36;
const POND_Y = GROUND + 1;
// 연못 물 칸 (줄, 시작 칸, 끝 칸) — 연못 기준
const POND_WATER: [number, number, number][] = [
  [1, 3, 24],
  [2, 1, 26],
];

const BOLT = ["   /", "  /", " /__", "   /", "  /", " /__", "   /", "  /", " '"];

const PLANE = ["    /", "<===]=<", "    \\"];

// 먼 산 봉우리 (칸, 높이)
const PEAKS: [number, number][] = [
  [5, 4],
  [16, 7],
  [27, 5],
  [39, 8],
  [50, 5],
  [59, 6],
];

// ── 도구 ───────────────────────────────────────────────

// 같은 입력이면 늘 같은 값을 주는 간단한 난수 (0 이상 1 미만)
function rand(a: number, b = 0) {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

const mod = (a: number, n: number) => ((a % n) + n) % n;

function inside(x: number, y: number) {
  return x >= 0 && x < W && y >= 0 && y < H;
}

function put(g: Grid, x: number, y: number, ch: string, c: string) {
  if (inside(x, y)) g[y][x] = { ch, c };
}

// 비·눈·연기처럼 앞을 지나가는 것만 그릴 수 있는 칸인지
function free(g: Grid, x: number, y: number) {
  return inside(x, y) && PASS.has(g[y][x].c);
}

function stamp(g: Grid, art: string[], x: number, y: number, cls: string | ClassFn) {
  art.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      const ch = row[c];
      if (ch === " ") continue;
      if (ch === "$") put(g, x + c, y + r, " ", SOLID);
      else put(g, x + c, y + r, ch, typeof cls === "string" ? cls : cls(r, c, ch));
    }
  });
}

// 산등성이 높이 (칸 경계 b 에서)
function ridge(b: number) {
  let h = 0;
  for (const [p, ph] of PEAKS) h = Math.max(h, ph - Math.abs(b - p));
  return h;
}

// ── 장면 ───────────────────────────────────────────────

function drawMountains(g: Grid) {
  const base = GROUND - 1; // 높이 0 이 이 줄 바닥
  for (let c = 0; c < W; c++) {
    const a = ridge(c);
    const b = ridge(c + 1);
    let row: number;
    let ch: string;
    if (b > a) [ch, row] = ["/", base - a];
    else if (b < a) [ch, row] = ["\\", base - b];
    else if (a > 0) [ch, row] = ["_", base - a];
    else continue;
    put(g, c, row, ch, "mtn");
    // 내려가는 쪽 비탈에 점으로 그늘을 살짝
    if (b < a) {
      for (let r = row + 1; r <= Math.min(base, row + 3); r++) {
        if ((r + c) % 2 === 0) put(g, c, r, ".", "mtnf");
      }
    }
  }
}

function drawStars(g: Grid, f: number) {
  for (let i = 0; i < 30; i++) {
    const x = Math.floor(rand(i, 1) * W);
    const y = Math.floor(rand(i, 2) * 9);
    const tw = mod(Math.floor(f / 5) + i * 7, 13);
    put(g, x, y, tw === 0 ? "*" : tw === 1 ? "+" : ".", "star");
  }
}

function drawShootingStar(g: Grid, f: number) {
  const t = f % 110;
  if (t >= 10) return;
  const x = 46 - t * 3;
  const y = 1 + Math.floor(t / 2);
  put(g, x, y, "*", "shoot");
  for (let k = 1; k <= 3; k++) if (free(g, x + k, y)) put(g, x + k, y, "-", "shoot");
}

function drawSun(g: Grid, f: number, x: number, y: number) {
  stamp(g, SUN_RAYS[Math.floor(f / 8) % 2], x, y, "ray");
  stamp(g, SUN_BODY, x + 7, y + 1, "sun");
}

// 구름이 왼쪽에서 오른쪽으로 천천히 흘러가요 (화면 밖으로 나가면 다시 왼쪽에서).
function driftX(f: number, base: number, slow: number) {
  const span = W + 28;
  return mod(Math.floor(base + f / slow), span) - 24;
}

function drawBirds(g: Grid, f: number) {
  const bx = mod(Math.floor(f / 4), W + 16) - 8;
  const flock: [number, number][] = [
    [0, 3],
    [3, 2],
    [6, 4],
  ];
  flock.forEach(([dx, y], i) => {
    if (free(g, bx + dx, y)) put(g, bx + dx, y, mod(Math.floor(f / 3) + i, 2) ? "v" : "~", "bird");
  });
}

// 가끔 비행기가 오른쪽에서 왼쪽으로 지나가요. 밤에는 깜빡이는 불빛만 보여요.
function drawPlane(g: Grid, f: number, night: boolean) {
  const t = f % 400;
  const x = W - Math.floor(t / 2);
  if (x < -14) return;
  if (night) {
    if (Math.floor(f / 3) % 2 === 0 && free(g, x, 2)) put(g, x, 2, ".", "shoot");
    return;
  }
  stamp(g, PLANE, x, 1, "plane");
  // 비행운
  for (let k = 0; k < 4; k++) {
    const tx = x + 8 + k * 2;
    if (free(g, tx, 2)) put(g, tx, 2, k < 2 ? "=" : "-", "trail");
  }
}

function drawGroundAndObjects(g: Grid, night: boolean) {
  for (let c = 0; c < W; c++) put(g, c, GROUND, "_", "ground");

  const treeClass: ClassFn = (_r, _c, ch) => (ch === "|" ? "trunk" : "tree");
  stamp(g, PINE_L, 0, GROUND - (PINE_L.length - 1), treeClass);
  stamp(g, PINE_M, 10, GROUND - (PINE_M.length - 1), treeClass);
  stamp(g, ROUND_TREE, 40, GROUND - (ROUND_TREE.length - 1), treeClass);
  stamp(g, HOUSE, HOUSE_X, HOUSE_Y, houseClass);
  stamp(g, FENCE, 53, GROUND - 2, "fence");

  // 밤에는 창문에 불이 켜져요.
  if (night) {
    for (const c of [4, 5, 10, 11]) put(g, HOUSE_X + c, HOUSE_Y + 6, "#", "lit");
  }
}

function drawSmoke(g: Grid, f: number, windy: boolean) {
  const cx = HOUSE_X + 13;
  const top = HOUSE_Y - 1;
  const look = [".", "o", "o", "O", "O", "o", ".", "."];
  for (let i = 0; i < 5; i++) {
    const a = mod(f / 4 + i * 1.6, 8);
    const age = Math.floor(a);
    const x = cx + Math.floor(a * (windy ? 1.2 : 0.6)) + Math.round(Math.sin(a + i) * 0.6);
    const y = top - age;
    if (free(g, x, y)) put(g, x, y, look[age], "smoke");
  }
}

function drawForeground(g: Grid, kind: WeatherKind) {
  const snowy = kind === "snow";
  // 왼쪽 풀밭
  for (let y = GROUND + 1; y < H; y++) {
    for (let x = 0; x < POND_X - 1; x++) {
      const r = rand(x, y * 13);
      if (snowy) {
        if (r < 0.3) put(g, x, y, r < 0.1 ? "~" : ".", "cap");
      } else if (r < 0.07) put(g, x, y, r < 0.035 ? "," : "'", "grass");
    }
  }
  if (!snowy) {
    for (const [x, y] of [
      [2, 19],
      [11, 21],
      [17, 19],
      [25, 20],
      [31, 21],
    ]) {
      stamp(g, ["\\|/"], x, y, "grass");
    }
    [
      [6, 20],
      [14, 19],
      [21, 21],
      [28, 19],
      [8, 18],
    ].forEach(([x, y], i) => put(g, x, y, "*", i % 2 ? "flower2" : "flower"));
  }

  // 연못
  stamp(g, POND, POND_X, POND_Y, "shore");
  for (const [r, a, b] of POND_WATER) {
    for (let c = a; c <= b; c++) put(g, POND_X + c, POND_Y + r, " ", snowy ? "ice" : "water");
  }
}

function forWater(fn: (x: number, y: number) => void) {
  for (const [r, a, b] of POND_WATER) for (let c = a; c <= b; c++) fn(POND_X + c, POND_Y + r);
}

function drawWater(g: Grid, f: number, kind: WeatherKind, night: boolean) {
  if (kind === "snow") {
    // 얼어붙은 연못
    forWater((x, y) => {
      if ((x * 7 + y * 3) % 6 === 0) put(g, x, y, "-", "ice");
    });
    return;
  }
  const shift = Math.floor(f / 5);
  forWater((x, y) => {
    if (mod((x + shift) * 3 + y * 5, 11) === 0) put(g, x, y, "~", "water");
  });
  // 밤하늘이 맑으면 달빛이 연못에 비쳐요.
  if (night && (kind === "clear" || kind === "partly")) {
    const wob = Math.round(Math.sin(f / 6));
    put(g, 54 + wob, POND_Y + 1, "=", "moonlit");
    put(g, 53 - wob, POND_Y + 2, "-", "moonlit");
    put(g, 54 - wob, POND_Y + 2, "=", "moonlit");
    put(g, 55 - wob, POND_Y + 2, "-", "moonlit");
  }
}

// 위가 비어 있는 물체 칸에 눈을 얹어요.
function capWithSnow(g: Grid) {
  for (let y = H - 1; y >= 1; y--) {
    for (let x = 0; x < W; x++) {
      const cell = g[y][x];
      if (!CAPPABLE.has(cell.c)) continue;
      const above = g[y - 1][x];
      if (above.c === "" || above.c === "star") g[y][x] = { ch: cell.ch, c: "cap" };
    }
  }
}

function drawRain(g: Grid, f: number, slanted: boolean) {
  const top = 6;
  const len = H - top;
  const at = (y: number, x0: number) => (slanted ? x0 - Math.floor((y - top) / 2) : x0);
  for (let i = 0; i < 95; i++) {
    const t = rand(i, 3) * len + f;
    const cycle = Math.floor(t / len);
    const y = top + Math.floor(mod(t, len));
    const x0 = Math.floor(rand(i, cycle + 1) * W);
    const x = at(y, x0);
    const ch = slanted ? "/" : "|";
    // 두 칸짜리 빗줄기
    if (free(g, x, y)) put(g, x, y, ch, "rain");
    if (y > top && free(g, at(y - 1, x0), y - 1)) put(g, at(y - 1, x0), y - 1, slanted ? "/" : "'", "rain");
    // 땅에 닿으면 톡 튀어요.
    if (y === GROUND - 1) {
      if (free(g, x - 1, y)) put(g, x - 1, y, ".", "rain");
      if (free(g, x + 1, y)) put(g, x + 1, y, ".", "rain");
    }
  }
  // 연못에 퍼지는 물결
  for (let i = 0; i < 6; i++) {
    const tt = f + i * 5;
    const cycle = Math.floor(tt / 8);
    const age = tt % 8;
    const row = rand(i, cycle) < 0.5 ? 1 : 2;
    const [, a, b] = POND_WATER[row - 1];
    const x = POND_X + a + 1 + Math.floor(rand(i + 9, cycle) * (b - a - 2));
    const y = POND_Y + row;
    if (age === 0) put(g, x, y, ".", "ripple");
    else if (age === 1) put(g, x, y, "o", "ripple");
    else if (age === 2) put(g, x, y, "O", "ripple");
    else if (age === 3) {
      put(g, x - 1, y, "(", "ripple");
      put(g, x, y, " ", "water");
      put(g, x + 1, y, ")", "ripple");
    }
  }
}

function drawSnow(g: Grid, f: number) {
  const top = 4;
  const len = H - top;
  for (let i = 0; i < 60; i++) {
    const t = rand(i, 4) * len + f / 3.5;
    const cycle = Math.floor(t / len);
    const y = top + Math.floor(mod(t, len));
    const x = Math.floor(rand(i, cycle + 1) * W) + Math.round(Math.sin(t / 1.7 + i));
    if (free(g, x, y)) put(g, x, y, i % 4 === 0 ? "." : "*", "snow");
  }
}

function drawFog(g: Grid, f: number) {
  const pattern = "~~~~ ~~~~~~  ~~~ ~~~~~~~~   ~~~~~  ~~ ";
  [5, 9, 12, 15, 19].forEach((y, i) => {
    const shift = Math.floor(f / (5 + i * 2)) * (i % 2 ? 1 : -1);
    for (let x = 0; x < W; x++) {
      const p = pattern[mod(x + shift + i * 11, pattern.length)];
      if (p !== " ") put(g, x, y, p, "fog");
    }
  });
}

export function draw(kind: WeatherKind, isDay: boolean, f: number): Cell[][] {
  const g: Grid = Array.from({ length: H }, () => Array.from({ length: W }, () => ({ ch: " ", c: "" })));
  const night = !isDay;
  const stormy = kind === "rain" || kind === "snow" || kind === "thunder";
  const sunny = kind === "clear" || kind === "partly";

  // 하늘
  if (night && sunny) {
    drawStars(g, f);
    if (kind === "clear") drawShootingStar(g, f);
  }
  if (kind !== "fog") drawMountains(g);
  if (sunny) {
    if (isDay) drawSun(g, f, 1, 0);
    else stamp(g, MOON, 50, 1, "moon");
  }
  if (!stormy && kind !== "fog") drawPlane(g, f, night);

  if (kind === "partly") {
    stamp(g, CLOUD_S, driftX(f, 12, 14), 3, "cloud");
    stamp(g, CLOUD_L, driftX(f, 46, 22), 1, "cloud");
  } else if (kind === "cloudy") {
    stamp(g, CLOUD_L, driftX(f, 0, 26), 0, "cloud");
    stamp(g, CLOUD_S, driftX(f, 22, 18), 4, "cloud");
    stamp(g, CLOUD_L, driftX(f, 40, 30), 2, "cloud");
    stamp(g, CLOUD_S, driftX(f, 66, 20), 1, "cloud");
  } else if (stormy) {
    const cls = kind === "snow" ? "cloud" : "storm";
    const sway = Math.round(Math.sin(f / 40) * 2);
    // 뒤 구름 → 앞 구름 순서로 겹쳐요. 앞 구름 안쪽이 뒤 구름 선을 가려요.
    stamp(g, CLOUD_L, -6 + sway, 0, cls);
    stamp(g, CLOUD_L, 46 + sway, 0, cls);
    stamp(g, CLOUD_S, 3 - sway, 3, cls);
    stamp(g, CLOUD_S, 50 - sway, 3, cls);
    stamp(g, CLOUD_L, 20 - sway, 1, cls);
  }
  if (sunny && isDay) drawBirds(g, f);

  // 땅
  drawGroundAndObjects(g, night);
  drawForeground(g, kind);
  if (kind === "snow") capWithSnow(g);
  drawSmoke(g, f, kind === "thunder");
  drawWater(g, f, kind, night);

  // 날씨
  if (kind === "rain" || kind === "thunder") drawRain(g, f, kind === "thunder");
  if (kind === "thunder" && f % BOLT_PERIOD < 3) {
    const cycle = Math.floor(f / BOLT_PERIOD);
    stamp(g, BOLT, 4 + Math.floor(rand(cycle, 7) * 50), 5, "bolt");
  }
  if (kind === "snow") drawSnow(g, f);
  if (kind === "fog") drawFog(g, f);

  return g;
}
