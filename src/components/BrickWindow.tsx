import { useCallback, useEffect, useRef, useState } from "react";
import { COLS, ROWS, makeLayout } from "../lib/bricks";

// 게임 판은 휴대폰 화면처럼 세로로 긴 360×600(3:5) 크기로 계산하고, 창 크기에 맞춰 늘리거나 줄여서 그려요.
const W = 360;
const H = 600;
const SCALE = 2; // 화면에 또렷하게 보이도록 2배로 그려요.
const MARGIN = 12;
const TOP = 34;
const GAP = 2;
const BW = (W - MARGIN * 2 - GAP * (COLS - 1)) / COLS;
const BH = 14;
const PADDLE_W = 68;
const PADDLE_H = 8;
const PADDLE_Y = H - 34;
const PADDLE_SPEED = 380; // 키보드로 움직일 때 (초당)
const BALL_R = 4.5;
const LIVES = 3;
const STEP = 1 / 240; // 공이 벽돌을 뚫고 지나가지 않게 잘게 나눠 계산해요.
const BEST_KEY = "bricks.best";

const INK = "#1d1d1f";
const PAPER = "#fffdf8";
const MUTED = "#6e6a63";
const ACCENT = "#e2725b";

type Status = "ready" | "play" | "paused" | "clear" | "over";
type Brick = { x: number; y: number; hp: number };
type Game = {
  stage: number;
  shape: string;
  bricks: Brick[];
  px: number; // 판 가운데 x
  bx: number;
  by: number;
  vx: number;
  vy: number;
  speed: number;
  score: number;
  lives: number;
  status: Status;
};

const speedFor = (stage: number) => Math.min(280 + stage * 24, 520);

function buildStage(stage: number) {
  const layout = makeLayout(stage);
  const bricks: Brick[] = [];
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++) {
      const hp = layout.cells[r][c];
      if (hp) bricks.push({ x: MARGIN + c * (BW + GAP), y: TOP + r * (BH + GAP), hp });
    }
  return { shape: layout.name, bricks };
}

function newGame(): Game {
  const { shape, bricks } = buildStage(1);
  return {
    stage: 1, shape, bricks, px: W / 2, bx: W / 2, by: PADDLE_Y - BALL_R,
    vx: 0, vy: 0, speed: speedFor(1), score: 0, lives: LIVES, status: "ready",
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// 판에서 맞은 자리에 따라 공이 튀는 각도가 달라져요 (가장자리일수록 비스듬히).
function bounceOffPaddle(g: Game) {
  const t = clamp((g.bx - g.px) / (PADDLE_W / 2), -1, 1);
  const a = t * (Math.PI / 3);
  g.vx = g.speed * Math.sin(a);
  g.vy = -g.speed * Math.cos(a);
}

function launch(g: Game) {
  g.status = "play";
  // 살짝 비스듬히 출발해요.
  const a = (Math.random() * 0.6 - 0.3) * (Math.PI / 3) + (Math.random() < 0.5 ? -0.25 : 0.25);
  g.vx = g.speed * Math.sin(a);
  g.vy = -g.speed * Math.cos(a);
}

// 한 칸 시간만큼 공을 움직여요. 점수·목숨·상태가 바뀌면 true.
function tick(g: Game, dt: number): boolean {
  const ox = g.bx;
  const oy = g.by;
  g.bx += g.vx * dt;
  g.by += g.vy * dt;
  let changed = false;

  // 벽
  if (g.bx < BALL_R) { g.bx = BALL_R; g.vx = Math.abs(g.vx); }
  if (g.bx > W - BALL_R) { g.bx = W - BALL_R; g.vx = -Math.abs(g.vx); }
  if (g.by < BALL_R) { g.by = BALL_R; g.vy = Math.abs(g.vy); }

  // 판
  if (
    g.vy > 0 &&
    oy + BALL_R <= PADDLE_Y + 1 &&
    g.by + BALL_R >= PADDLE_Y &&
    Math.abs(g.bx - g.px) <= PADDLE_W / 2 + BALL_R
  ) {
    g.by = PADDLE_Y - BALL_R;
    bounceOffPaddle(g);
  }

  // 벽돌 (한 번에 하나만)
  for (const b of g.bricks) {
    if (b.hp <= 0) continue;
    const nx = clamp(g.bx, b.x, b.x + BW);
    const ny = clamp(g.by, b.y, b.y + BH);
    if ((g.bx - nx) ** 2 + (g.by - ny) ** 2 > BALL_R * BALL_R) continue;
    // 바로 전 위치가 벽돌 옆이었으면 좌우로, 아니면 위아래로 튕겨요.
    const wasSide = ox < b.x || ox > b.x + BW;
    const wasVert = oy < b.y || oy > b.y + BH;
    if (wasSide && !wasVert) g.vx = -g.vx;
    else if (wasVert && !wasSide) g.vy = -g.vy;
    else { g.vx = -g.vx; g.vy = -g.vy; }
    g.bx = ox;
    g.by = oy;
    b.hp -= 1;
    g.score += b.hp === 0 ? 20 : 5;
    changed = true;
    if (g.bricks.every((x) => x.hp <= 0)) {
      g.score += 100 * g.stage;
      g.status = "clear";
    }
    break;
  }

  // 바닥으로 떨어짐
  if (g.by - BALL_R > H) {
    g.lives -= 1;
    g.status = g.lives > 0 ? "ready" : "over";
    g.vx = g.vy = 0;
    changed = true;
  }
  return changed;
}

function nextStage(g: Game) {
  const { shape, bricks } = buildStage(g.stage + 1);
  g.stage += 1;
  g.shape = shape;
  g.bricks = bricks;
  g.speed = speedFor(g.stage);
  g.status = "ready";
}

function draw(ctx: CanvasRenderingContext2D, g: Game, hatch: CanvasPattern | null, touch: boolean) {
  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);

  // 벽돌: 3번 맞아야 하면 까맣게, 2번이면 빗금, 1번이면 테두리만
  ctx.lineWidth = 1.5;
  for (const b of g.bricks) {
    if (b.hp <= 0) continue;
    ctx.fillStyle = b.hp >= 3 ? INK : b.hp === 2 && hatch ? hatch : "#fff";
    ctx.beginPath();
    ctx.roundRect(b.x + 0.75, b.y + 0.75, BW - 1.5, BH - 1.5, 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.stroke();
  }

  // 판
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.roundRect(g.px - PADDLE_W / 2, PADDLE_Y, PADDLE_W, PADDLE_H, 4);
  ctx.fill();

  // 공 (준비 중이면 판 위에 올려 둬요)
  const bx = g.status === "ready" ? g.px : g.bx;
  const by = g.status === "ready" ? PADDLE_Y - BALL_R : g.by;
  ctx.fillStyle = ACCENT;
  ctx.strokeStyle = INK;
  ctx.beginPath();
  ctx.arc(bx, by, BALL_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 안내 문구
  // 터치 화면에서는 "탭", 마우스·키보드에서는 "클릭하거나 스페이스"로 안내해요.
  const how = touch ? "탭해서" : "클릭하거나 스페이스로";
  const msg: Record<Status, [string, string] | null> = {
    ready: [`스테이지 ${g.stage} · ${g.shape}`, `${how} 시작`],
    play: null,
    paused: ["일시정지", `${how} 계속`],
    clear: ["스테이지 클리어!", `${how} 다음 판`],
    over: [`게임 끝 · ${g.score}점`, `${how} 새 게임`],
  };
  const m = msg[g.status];
  if (m) {
    const bw = 240, bh = 54, x = (W - bw) / 2, y = H / 2 + 22;
    ctx.fillStyle = PAPER;
    ctx.strokeStyle = INK;
    ctx.beginPath();
    ctx.roundRect(x, y, bw, bh, 6);
    ctx.fill();
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = INK;
    ctx.font = '700 14px "Pretendard", system-ui, sans-serif';
    ctx.fillText(m[0], W / 2, y + 19);
    ctx.fillStyle = MUTED;
    ctx.font = '11px "Pretendard", system-ui, sans-serif';
    ctx.fillText(m[1], W / 2, y + 38);
  }
}

function makeHatch(ctx: CanvasRenderingContext2D) {
  const t = document.createElement("canvas");
  t.width = t.height = 6 * SCALE;
  const c = t.getContext("2d");
  if (!c) return null;
  c.fillStyle = "#fff";
  c.fillRect(0, 0, t.width, t.height);
  c.strokeStyle = INK;
  c.lineWidth = 1.2 * SCALE;
  c.beginPath();
  for (let i = -1; i <= 1; i++) {
    c.moveTo(i * t.width, t.height);
    c.lineTo((i + 1) * t.width, 0);
  }
  c.stroke();
  const p = ctx.createPattern(t, "repeat");
  // 패턴은 화면 배율과 상관없이 같은 굵기로 보이게 줄여요.
  p?.setTransform(new DOMMatrix().scale(1 / SCALE));
  return p;
}

type Hud = { stage: number; score: number; lives: number; status: Status };
const hudOf = (g: Game): Hud => ({ stage: g.stage, score: g.score, lives: g.lives, status: g.status });

export default function BrickWindow({ active }: { active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game>(newGame());
  const keys = useRef({ left: false, right: false });
  // 마지막으로 쓴 입력이 손가락이면 안내 문구를 터치용으로 바꿔요.
  const [touch, setTouch] = useState(() => window.matchMedia("(pointer: coarse)").matches);
  const touchRef = useRef(touch);
  touchRef.current = touch;
  // 손가락으로 끌 때는 판이 손가락 밑에 가려지지 않게, 움직인 만큼만 따라와요.
  const drag = useRef<{ id: number; x: number; px: number } | null>(null);
  const [hud, setHud] = useState<Hud>(() => hudOf(game.current));
  const [best, setBest] = useState(() => Number(localStorage.getItem(BEST_KEY)) || 0);

  const sync = useCallback(() => {
    const g = game.current;
    setHud(hudOf(g));
    setBest((b) => {
      if (g.score <= b) return b;
      localStorage.setItem(BEST_KEY, String(g.score));
      return g.score;
    });
  }, []);

  // 클릭·스페이스 한 번으로 상황에 맞게: 시작 / 계속 / 일시정지 / 다음 판 / 새 게임
  const primary = useCallback(() => {
    const g = game.current;
    if (g.status === "ready") launch(g);
    else if (g.status === "play") g.status = "paused";
    else if (g.status === "paused") g.status = "play";
    else if (g.status === "clear") nextStage(g);
    else game.current = newGame();
    sync();
  }, [sync]);

  const restart = () => {
    game.current = newGame();
    sync();
  };

  const pause = useCallback(() => {
    if (game.current.status === "play") {
      game.current.status = "paused";
      sync();
    }
  }, [sync]);

  // 다른 창을 누르거나, 브라우저 탭을 떠나면 멈춰요. (창을 닫으면 게임도 사라져요.)
  useEffect(() => {
    if (!active) pause();
  }, [active, pause]);
  useEffect(() => {
    const onHide = () => document.hidden && pause();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("blur", pause);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("blur", pause);
    };
  }, [pause]);

  // 키보드: ← → (또는 A D)로 움직이고, 스페이스로 시작/일시정지, P·Esc로 일시정지. 맨 앞 창일 때만 받아요.
  useEffect(() => {
    if (!active) {
      keys.current = { left: false, right: false };
      return;
    }
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const k = e.key.toLowerCase();
      if (k === "arrowleft" || k === "a") keys.current.left = true;
      else if (k === "arrowright" || k === "d") keys.current.right = true;
      else if (k === " " || k === "enter") {
        if (e.repeat) return;
        primary();
      } else if (k === "p" || k === "escape") {
        if (game.current.status === "play") pause();
        else if (game.current.status === "paused") primary();
      } else return;
      e.preventDefault();
    };
    const up = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === "arrowleft" || k === "a") keys.current.left = false;
      if (k === "arrowright" || k === "d") keys.current.right = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [active, primary, pause]);

  // 그리기·계산 반복
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const hatch = makeHatch(ctx);
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const g = game.current;
      if (g.status === "ready" || g.status === "play") {
        const dir = (keys.current.right ? 1 : 0) - (keys.current.left ? 1 : 0);
        if (dir) g.px = clamp(g.px + dir * PADDLE_SPEED * dt, PADDLE_W / 2, W - PADDLE_W / 2);
      }
      if (g.status === "play") {
        acc += dt;
        let changed = false;
        while (acc >= STEP && g.status === "play") {
          changed = tick(g, STEP) || changed;
          acc -= STEP;
        }
        if (changed) sync();
      } else acc = 0;
      draw(ctx, g, hatch, touchRef.current);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [sync]);

  // 마우스: 판 위에서 움직이면 판이 따라와요.
  // 손가락: 화면 어디든 대고 끌면, 끈 만큼 판이 옆으로 움직여요.
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const g = game.current;
    if (g.status !== "ready" && g.status !== "play") return;
    const r = e.currentTarget.getBoundingClientRect();
    const toGame = W / r.width;
    let x: number;
    if (e.pointerType === "mouse") x = (e.clientX - r.left) * toGame;
    else if (drag.current && drag.current.id === e.pointerId)
      x = drag.current.px + (e.clientX - drag.current.x) * toGame;
    else return;
    g.px = clamp(x, PADDLE_W / 2, W - PADDLE_W / 2);
  };
  const endDrag = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };

  return (
    <div className="bricks">
      <div className="bricks__bar">
        <div className="bricks__stats" aria-live="polite">
          <span>스테이지 <b>{hud.stage}</b></span>
          <span>점수 <b>{hud.score}</b></span>
          <span aria-label={`목숨 ${hud.lives}개`}>
            {Array.from({ length: LIVES }, (_, i) => (
              <span key={i} className={`bricks__life ${i < hud.lives ? "is-on" : ""}`} />
            ))}
          </span>
          <span className="bricks__best">최고 {best}</span>
        </div>
        <div className="bricks__actions">
          <button
            className="btn btn--icon"
            onClick={primary}
            disabled={hud.status !== "play" && hud.status !== "paused"}
          >
            {hud.status === "paused" ? "계속" : "일시정지"}
          </button>
          <button className="btn btn--icon" onClick={restart}>
            새 게임
          </button>
        </div>
      </div>
      <div className="bricks__stage">
        <canvas
          ref={canvasRef}
          className={hud.status === "play" ? "is-playing" : ""}
          width={W * SCALE}
          height={H * SCALE}
          onPointerMove={onMove}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            const isTouch = e.pointerType !== "mouse";
            if (isTouch !== touch) setTouch(isTouch);
            if (isTouch) {
              drag.current = { id: e.pointerId, x: e.clientX, px: game.current.px };
              e.currentTarget.setPointerCapture(e.pointerId);
            } else onMove(e);
            // 하는 중에 누르는 건 무시해요 (실수로 멈추지 않게). 멈춤은 스페이스·P·버튼으로.
            if (game.current.status !== "play") primary();
          }}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          aria-label="벽돌깨기 판. 마우스·손가락으로 끌거나 왼쪽·오른쪽 화살표로 판을 움직이고, 클릭·탭이나 스페이스로 시작해요."
        />
      </div>
      <p className="bricks__help">
        {touch ? "손가락으로 끌어서 이동 · 탭해서 시작" : "마우스 / ← → 이동 · 클릭 / 스페이스 시작·일시정지"}
      </p>
    </div>
  );
}
