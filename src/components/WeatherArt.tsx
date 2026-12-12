import { useEffect, useState } from "react";
import { useWeather, type WeatherKind } from "../lib/weather";

// 바탕화면 가운데에 그리는 날씨 아스키 아트.
// 46×15 칸짜리 글자판에 하늘(해·달·구름), 땅(나무·집), 움직이는 것(비·눈·안개)을 겹쳐 그려요.

const W = 46;
const H = 15;
const GROUND = H - 2; // 땅 줄
const TICK_MS = 150;

type Grid = string[][];

// 그림 조각을 판에 찍어요. 공백은 투명, '#' 은 지우개(뒤를 가리는 빈칸)예요.
function stamp(g: Grid, art: string[], x: number, y: number) {
  art.forEach((line, r) => {
    const row = g[y + r];
    if (!row) return;
    for (let c = 0; c < line.length; c++) {
      const ch = line[c];
      const col = x + c;
      if (ch === " " || col < 0 || col >= W) continue;
      row[col] = ch === "#" ? " " : ch;
    }
  });
}

// 같은 입력이면 늘 같은 값을 주는 간단한 난수 (0 이상 1 미만)
function rand(a: number, b = 0) {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

const SUN = [
  [
    "    \\  |  /",
    "     .---.",
    " -- (#####) --",
    "     '---'",
    "    /  |  \\",
  ],
  [
    "       |",
    "  \\  .---.  /",
    "  - (#####) -",
    "  /  '---'  \\",
    "       |",
  ],
];

const MOON = [
  "  .--.",
  " /  .'",
  "|  (",
  " \\  '.",
  "  '--'",
];

const CLOUD_S = [
  "      .--.",
  "   .-(####)-.",
  "  (##########)",
  "   `--------'",
];

const CLOUD_L = [
  "         .--.",
  "     .--(####)--.",
  "  .-(############)-.",
  " (##################)",
  "  `----------------'",
];

const BOLT = [
  "  /",
  " /_",
  "  /",
  " /",
];

const TREE = [
  "  ^",
  " /^\\",
  "/^^^\\",
  "  |",
];

const house = (night: boolean) => [
  "   ____",
  "  /####\\",
  " /______\\",
  night ? " |#[@]#|" : " |#[#]#|",
  " |__|__|",
];

const STARS = Array.from({ length: 14 }, (_, i) => ({
  x: Math.floor(rand(i, 1) * W),
  y: Math.floor(rand(i, 2) * 8),
}));

function draw(kind: WeatherKind, isDay: boolean, f: number): string {
  const g: Grid = Array.from({ length: H }, () => Array(W).fill(" "));
  const drift = Math.round(Math.sin(f / 45) * 2); // 구름이 천천히 좌우로
  const night = !isDay;

  // 밤하늘 별 (반짝임)
  if (night && (kind === "clear" || kind === "partly")) {
    STARS.forEach((s, i) => {
      const tw = Math.floor(f / 6 + i * 3) % 11;
      g[s.y][s.x] = tw === 0 ? "+" : tw === 1 ? "*" : ".";
    });
  }

  // 해 / 달
  if (kind === "clear" || kind === "partly") {
    if (isDay) stamp(g, SUN[Math.floor(f / 8) % 2], kind === "clear" ? 4 : 6, 0);
    else stamp(g, MOON, kind === "clear" ? 32 : 30, 1);
  }

  // 맑은 낮에는 새 두 마리가 천천히 지나가요.
  if (kind === "clear" && isDay) {
    const bx = (Math.floor(f / 5) % (W + 10)) - 5;
    stamp(g, ["v"], bx, 3);
    stamp(g, ["v"], bx + 3, 2);
  }

  // 구름
  if (kind === "partly") stamp(g, CLOUD_S, 13 + drift, 2);
  if (kind === "cloudy") {
    stamp(g, CLOUD_S, 26 - drift, 0);
    stamp(g, CLOUD_L, 4 + drift, 2);
  }
  const stormy = kind === "rain" || kind === "snow" || kind === "thunder";
  const big = { x: 2 + drift, y: 0 };
  const small = { x: 27 - drift, y: 1 };
  if (stormy) {
    stamp(g, CLOUD_L, big.x, big.y);
    stamp(g, CLOUD_S, small.x, small.y);
  }

  // 땅, 나무, 집
  for (let c = 0; c < W; c++) {
    g[GROUND][c] = "_";
    const r = rand(c, 9);
    g[GROUND + 1][c] = kind === "snow" ? (r < 0.5 ? "." : " ") : r < 0.12 ? "," : r < 0.2 ? "." : " ";
  }
  stamp(g, TREE, 3, GROUND - 3);
  stamp(g, TREE, 9, GROUND - 3);
  stamp(g, house(night), 34, GROUND - 4);

  // 빗방울: 구름 아래에서 땅까지 떨어져요.
  if (kind === "rain" || kind === "thunder") {
    const spans = [
      [big.x + 2, big.x + 19],
      [small.x + 3, small.x + 13],
    ];
    const top = 5;
    const len = GROUND - top;
    for (let i = 0; i < 34; i++) {
      const t = Math.floor(rand(i, 3) * len) + f;
      const cycle = Math.floor(t / len);
      const y = top + (t % len);
      const [a, b] = spans[i % 2];
      const x = a + Math.floor(rand(i, cycle) * (b - a));
      if (g[y][x] === " ") g[y][x] = kind === "thunder" ? "/" : "|";
      // 땅에 닿기 직전이면 작은 물방울 튀김
      if (y === GROUND - 1 && x + 1 < W && g[y][x + 1] === " ") g[y][x + 1] = "'";
    }
  }

  // 번개: 가끔 잠깐 번쩍
  if (kind === "thunder" && f % 40 < 3) stamp(g, BOLT, big.x + 10, 5);

  // 눈송이: 천천히, 살랑살랑 내려요.
  if (kind === "snow") {
    const top = 5;
    const len = GROUND - top;
    for (let i = 0; i < 26; i++) {
      const t = rand(i, 4) * len + f / 3;
      const cycle = Math.floor(t / len);
      const y = top + Math.floor(t % len);
      const x = Math.floor(rand(i, cycle) * (W - 2)) + 1 + Math.round(Math.sin(t / 2 + i));
      if (x >= 0 && x < W && g[y][x] === " ") g[y][x] = i % 3 === 0 ? "." : "*";
    }
  }

  // 안개: 물결 줄이 옆으로 천천히 흘러요. 집과 나무를 살짝 덮어요.
  if (kind === "fog") {
    const pattern = "~~ ~~~  ~ ~~~~   ~~  ~~~ ~  ";
    [3, 6, 9, 11].forEach((y, i) => {
      const shift = Math.floor(f / (6 + i * 2)) * (i % 2 ? 1 : -1);
      for (let c = 0; c < W; c++) {
        const p = pattern[(((c + shift + i * 7) % pattern.length) + pattern.length) % pattern.length];
        if (p !== " ") g[y][c] = p;
      }
    });
  }

  return g.map((r) => r.join("").trimEnd()).join("\n");
}

// 액자 아래 이름표는 글자 폭이 일정해야 테두리가 맞아서 영어로 적어요.
const PLATE_LABEL: Record<WeatherKind, string> = {
  clear: "Clear",
  partly: "Partly cloudy",
  cloudy: "Cloudy",
  fog: "Fog",
  rain: "Rain",
  snow: "Snow",
  thunder: "Thunderstorm",
};

// 그림 둘레에 아스키 문자로 액자 테두리를 둘러요. 바깥 테(=, ||) 안에 얇은 안쪽 테,
// 아래쪽 테 가운데에는 [ 도시 · 날씨 · 기온 ] 이름표를 끼워요.
function framed(scene: string, plate: string): string {
  const lines = scene.split("\n").map((l) => l.padEnd(W));
  const span = W + 8;
  const top = "o" + "=".repeat(span) + "o";
  let bottom = top;
  if (plate) {
    const tag = `[ ${plate.slice(0, span - 6)} ]`;
    const left = Math.floor((span - tag.length) / 2);
    bottom = "o" + "=".repeat(left) + tag + "=".repeat(span - left - tag.length) + "o";
  }
  const inner = "|| +" + "-".repeat(W + 2) + "+ ||";
  const blank = "|| |" + " ".repeat(W + 2) + "| ||";
  return [top, inner, blank, ...lines.map((l) => `|| | ${l} | ||`), blank, inner, bottom].join("\n");
}

// 움직임 줄이기 설정이면 멈춘 한 장면만 보여줘요. 탭이 안 보일 때도 멈춰요.
function useFrame() {
  const [frame, setFrame] = useState(7);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduce.matches) return;
    const t = setInterval(() => {
      if (!document.hidden) setFrame((f) => f + 1);
    }, TICK_MS);
    return () => clearInterval(t);
  }, []);
  return frame;
}

export default function WeatherArt() {
  const { kind, isDay, temp, city } = useWeather();
  const frame = useFrame();
  const flash = kind === "thunder" && frame % 40 < 2;

  // 실제 날씨를 받았을 때만 도시, 날씨, 기온을 이름표에 적어요.
  const plate = city ? [city, PLATE_LABEL[kind], temp != null ? `${temp}°C` : null].filter(Boolean).join(" · ") : "";

  return (
    <div className="weather-art" aria-hidden>
      <pre className={`weather-art__scene${flash ? " is-flash" : ""}`}>{framed(draw(kind, isDay, frame), plate)}</pre>
    </div>
  );
}
