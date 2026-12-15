import { useCallback, useEffect, useRef, useState } from "react";
import { LIVES, Shooter, type Hud, type Sound } from "../lib/shooter";

const BEST_KEY = "shooter.best";
const MUTE_KEY = "shooter.muted";

// 효과음은 파일 없이 브라우저에서 짧게 만들어요 (작은 소리로).
function makeSfx() {
  let ctx: AudioContext | null = null;
  const tone = (freq: number, to: number, dur: number, type: OscillatorType, vol: number, delay = 0) => {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  };
  const play = (s: Sound) => {
    switch (s) {
      case "shoot": return tone(900, 300, 0.07, "square", 0.025);
      case "hit": return tone(420, 260, 0.08, "triangle", 0.06);
      case "break": return tone(300, 60, 0.18, "sawtooth", 0.04);
      case "hurt": return tone(140, 50, 0.3, "square", 0.06);
      case "life": tone(660, 660, 0.08, "triangle", 0.06); return tone(990, 990, 0.12, "triangle", 0.06, 0.08);
      case "wave": tone(520, 520, 0.08, "triangle", 0.05); return tone(780, 780, 0.14, "triangle", 0.05, 0.09);
      case "over": return tone(330, 80, 0.6, "triangle", 0.07);
    }
  };
  const close = () => void ctx?.close();
  return { play, close };
}

export default function ShooterWindow({ active }: { active: boolean }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const crossRef = useRef<HTMLDivElement>(null);
  const game = useRef<Shooter | null>(null);
  const [hud, setHud] = useState<Hud>({ status: "ready", score: 0, lives: LIVES, wave: 1, mult: 1, banner: null });
  const [best, setBest] = useState(() => Number(localStorage.getItem(BEST_KEY)) || 0);
  const [muted, setMuted] = useState(() => localStorage.getItem(MUTE_KEY) === "1");
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const [touch, setTouch] = useState(() => window.matchMedia("(pointer: coarse)").matches);
  const [hurtKey, setHurtKey] = useState(0);

  // 게임 만들기 · 창 크기 따라가기
  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    let g: Shooter;
    try {
      g = new Shooter(canvas);
    } catch {
      setHud((h) => ({ ...h, banner: "이 브라우저에서는 3D를 그릴 수 없어요." }));
      return;
    }
    game.current = g;
    const sfx = makeSfx();
    g.onSound = (s) => !mutedRef.current && sfx.play(s);
    g.onHurt = () => setHurtKey((k) => k + 1);
    g.onHud = (h) => {
      setHud(h);
      setBest((b) => {
        if (h.score <= b) return b;
        localStorage.setItem(BEST_KEY, String(h.score));
        return h.score;
      });
    };
    const ro = new ResizeObserver(() => g.resize(stage.clientWidth, stage.clientHeight));
    ro.observe(stage);
    g.resize(stage.clientWidth, stage.clientHeight);
    return () => {
      ro.disconnect();
      g.dispose();
      sfx.close();
      game.current = null;
    };
  }, []);

  const primary = useCallback(() => game.current?.primary(), []);
  const pause = useCallback(() => game.current?.pause(), []);

  // 다른 창을 누르거나, 브라우저 탭을 떠나면 멈춰요.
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

  // 키보드: 스페이스·엔터로 시작/일시정지, P·Esc로 일시정지. 맨 앞 창일 때만.
  useEffect(() => {
    if (!active) return;
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const k = e.key.toLowerCase();
      const s = game.current?.getStatus();
      if (k === " " || k === "enter") {
        if (!e.repeat) primary();
      } else if (k === "p" || k === "escape") {
        if (s === "play") pause();
        else if (s === "paused") primary();
      } else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [active, primary, pause]);

  // 화면 위치 → -1~1 (위가 +1)
  const toNdc = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * 2 - 1,
      y: -(((e.clientY - r.top) / r.height) * 2 - 1),
      px: e.clientX - r.left,
      py: e.clientY - r.top,
    };
  };

  const moveCross = (px: number, py: number) => {
    const c = crossRef.current;
    if (c) c.style.transform = `translate(${px}px, ${py}px)`;
  };

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType !== "mouse") return;
    const p = toNdc(e);
    moveCross(p.px, p.py);
    game.current?.setAim(p.x, p.y);
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const isTouch = e.pointerType !== "mouse";
    if (isTouch !== touch) setTouch(isTouch);
    const g = game.current;
    if (!g) return;
    const p = toNdc(e);
    moveCross(p.px, p.py);
    // 하는 중이면 쏘고, 아니면 시작/계속/새 게임
    if (g.getStatus() === "play") g.shoot(p.x, p.y);
    else primary();
  };

  const playing = hud.status === "play";
  const how = touch ? "탭해서" : "클릭하거나 스페이스로";
  const msg: Record<Hud["status"], [string, string] | null> = {
    ready: ["도형 사격", `${how} 시작`],
    play: null,
    paused: ["일시정지", `${how} 계속`],
    over: [`게임 끝 · ${hud.score}점`, `${how} 새 게임`],
  };
  const m = msg[hud.status];

  return (
    <div className="shooter">
      <div className="bricks__bar">
        <div className="bricks__stats" aria-live="polite">
          <span>웨이브 <b>{hud.wave}</b></span>
          <span>점수 <b>{hud.score}</b></span>
          {hud.mult > 1 && <span className="shooter__mult">×{hud.mult}</span>}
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
            onClick={() => {
              const v = !muted;
              setMuted(v);
              localStorage.setItem(MUTE_KEY, v ? "1" : "0");
            }}
            aria-label={muted ? "소리 켜기" : "소리 끄기"}
            title={muted ? "소리 켜기" : "소리 끄기"}
          >
            {muted ? "🔇" : "🔈"}
          </button>
          <button className="btn btn--icon" onClick={primary} disabled={hud.status !== "play" && hud.status !== "paused"}>
            {hud.status === "paused" ? "계속" : "일시정지"}
          </button>
          <button className="btn btn--icon" onClick={() => game.current?.restart()}>
            새 게임
          </button>
        </div>
      </div>
      <div ref={stageRef} className={`shooter__stage ${playing ? "is-playing" : ""}`}>
        <canvas
          ref={canvasRef}
          onPointerMove={onMove}
          onPointerDown={onDown}
          onContextMenu={(e) => e.preventDefault()}
          aria-label="도형 사격 판. 날아오는 도형을 마우스로 조준해 클릭하거나, 손가락으로 탭해서 쏴요."
        />
        {!touch && <div ref={crossRef} className="shooter__cross" aria-hidden />}
        {hurtKey > 0 && <div key={hurtKey} className="shooter__hurt" aria-hidden />}
        {hud.banner && playing && <div className="shooter__banner">{hud.banner}</div>}
        {m && (
          <div className="shooter__msg">
            <b>{m[0]}</b>
            <span>{m[1]}</span>
            {hud.status === "ready" && (
              <small>
                <i className="shooter__key shooter__key--ring" /> 고리를 맞히면 목숨 +1 · 큰 돌은 세 번
              </small>
            )}
          </div>
        )}
      </div>
      <p className="bricks__help">
        {touch ? "탭해서 쏘기 · 가까이 오기 전에 맞혀요" : "마우스로 조준 · 클릭으로 쏘기 · 스페이스 / P 일시정지"}
      </p>
    </div>
  );
}
