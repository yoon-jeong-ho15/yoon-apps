import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Builder, DEFAULT_SIZE, PLATE_SIZES, isPiece, type Kind, type Saved, type Tool } from "../lib/blocks";
import { downloadCanvasPng } from "../lib/canvas";
import ConfirmModal from "./ConfirmModal";
import Swatches from "./Swatches";

const SAVE_KEY = "blocks.build";
const GRID_KEY = "blocks.grid";

const COLORS = [
  "#c8443a", "#e2725b", "#f2c14e", "#5e9e6e", "#3f6fb5", "#8cc3e8",
  "#f5f2ea", "#a5a19a", "#2e2e30", "#8a5a3b", "#dcc9a3", "#e8a3b6",
];

// 블록 크기 (가로 × 세로 돌기 수). ↻ 로 90도 돌려요.
const SIZES: [number, number][] = [
  [1, 1], [1, 2], [1, 3], [1, 4], [1, 6], [2, 2], [2, 3], [2, 4], [2, 6],
];

const TOOLS: { id: Tool; icon: string; label: string; title: string }[] = [
  { id: "place", icon: "🧱", label: "놓기", title: "놓기 · 누른 곳에 블록을 끼워요" },
  { id: "remove", icon: "🧽", label: "빼기", title: "빼기 · 누른 블록을 빼요 (데스크톱은 우클릭도 빼기)" },
  { id: "paint", icon: "🪣", label: "칠하기", title: "칠하기 · 누른 블록을 지금 색으로 바꿔요" },
  { id: "pick", icon: "💧", label: "스포이드", title: "스포이드 · 누른 블록의 모양과 색을 집어요" },
];

const KINDS: { id: Kind; label: string }[] = [
  { id: "brick", label: "브릭 (높은 블록)" },
  { id: "plate", label: "플레이트 (얇은 판)" },
  { id: "tile", label: "타일 (돌기 없는 얇은 판)" },
];

// 블록 종류를 옆에서 본 모양으로 그려요.
const KindIcon = ({ kind }: { kind: Kind }) => {
  const h = kind === "brick" ? 9 : 4;
  const y = 14 - h;
  return (
    <svg width="18" height="16" viewBox="0 0 18 16" aria-hidden>
      {kind !== "tile" && (
        <>
          <rect x="3.5" y={y - 2.5} width="4" height="2.5" fill="currentColor" />
          <rect x="10.5" y={y - 2.5} width="4" height="2.5" fill="currentColor" />
        </>
      )}
      <rect x="1.75" y={y} width="14.5" height={h} rx="1" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
};

function loadSaved(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(SAVE_KEY) || "null");
    // 예전 형식(블록 배열만)도 읽어요.
    if (Array.isArray(v)) return { n: DEFAULT_SIZE, pieces: v.filter((p) => isPiece(p)) };
    if (v && Array.isArray(v.pieces)) return { n: Number(v.n) || DEFAULT_SIZE, pieces: v.pieces.filter((p: unknown) => isPiece(p)) };
  } catch {
    /* 깨진 저장은 무시해요 */
  }
  return { n: DEFAULT_SIZE, pieces: [] };
}

export default function BlocksWindow({ active }: { active: boolean }) {
  const viewRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const builder = useRef<Builder | null>(null);
  const press = useRef<{ id: number; x: number; y: number; button: number; multi: boolean } | null>(null);
  const pointers = useRef(new Set<number>());

  const [tool, setTool] = useState<Tool>("place");
  const [kind, setKind] = useState<Kind>("brick");
  const [size, setSize] = useState(7); // 2×4
  const [color, setColor] = useState(COLORS[0]);
  const [rotated, setRotated] = useState(false);
  const [count, setCount] = useState(0);
  const [canUndo, setCanUndo] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [plateN, setPlateN] = useState(DEFAULT_SIZE);
  // 판을 줄여서 빠지는 블록이 있을 때 확인: 바꿀 크기와 빠지는 블록 수
  const [confirmSize, setConfirmSize] = useState<{ to: number; lost: number } | null>(null);
  const [grid, setGrid] = useState(() => localStorage.getItem(GRID_KEY) === "1");
  const [failed, setFailed] = useState(false);
  const [touch, setTouch] = useState(() => window.matchMedia("(pointer: coarse)").matches);

  // 3D 판 만들기 · 저장된 작품 불러오기 · 창 크기 따라가기
  useEffect(() => {
    const canvas = canvasRef.current;
    const view = viewRef.current;
    if (!canvas || !view) return;
    let b: Builder;
    try {
      b = new Builder(canvas);
    } catch {
      setFailed(true);
      return;
    }
    builder.current = b;
    b.onChange = (n, undo) => {
      setCount(n);
      setCanUndo(undo);
      setPlateN(b.plateSize());
      localStorage.setItem(SAVE_KEY, JSON.stringify(b.save()));
    };
    b.onPick = (spec, rot) => {
      setTool("place");
      setKind(spec.kind);
      setColor(spec.color);
      setRotated(rot);
      const i = SIZES.findIndex(([w, d]) => w === spec.w && d === spec.d);
      if (i >= 0) setSize(i);
    };
    b.load(loadSaved());
    const ro = new ResizeObserver(() => b.resize(view.clientWidth, view.clientHeight));
    ro.observe(view);
    b.resize(view.clientWidth, view.clientHeight);
    return () => {
      ro.disconnect();
      b.dispose();
      builder.current = null;
    };
  }, []);

  useEffect(() => builder.current?.setTool(tool), [tool]);
  useEffect(() => {
    const [w, d] = SIZES[size];
    builder.current?.setSpec({ kind, w, d, color });
  }, [kind, size, color]);
  useEffect(() => builder.current?.setRotated(rotated), [rotated]);
  useEffect(() => {
    builder.current?.setGrid(grid);
    localStorage.setItem(GRID_KEY, grid ? "1" : "0");
  }, [grid]);

  const choosePlate = (to: number) => {
    const b = builder.current;
    if (!b || to === b.plateSize()) return;
    const lost = b.lostIfResized(to);
    if (lost > 0) setConfirmSize({ to, lost });
    else b.setPlateSize(to);
  };

  // 키보드: R 돌리기, Ctrl/⌘+Z 되돌리기. 맨 앞 창일 때만.
  useEffect(() => {
    if (!active) return;
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const k = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && k === "z") builder.current?.undo();
      else if (k === "r" && !e.metaKey && !e.ctrlKey) setRotated((r) => !r);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [active]);

  // 화면 위치 → -1~1 (위가 +1)
  const ndc = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -(((e.clientY - r.top) / r.height) * 2 - 1) };
  };

  // 끌면 돌려보기(우클릭 끌기는 옮기기), 거의 안 움직이고 떼면 지금 도구를 써요.
  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    // 휠 누르기: 손에 든 블록을 90도 돌려요 (자동 스크롤 아이콘이 안 뜨게 막아요).
    if (e.pointerType === "mouse" && e.button === 1) {
      e.preventDefault();
      setRotated((r) => !r);
      return;
    }
    const isTouch = e.pointerType !== "mouse";
    if (isTouch !== touch) setTouch(isTouch);
    pointers.current.add(e.pointerId);
    if (pointers.current.size > 1) {
      if (press.current) press.current.multi = true;
      return;
    }
    press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, button: e.button, multi: false };
  };
  const onUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    pointers.current.delete(e.pointerId);
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    press.current = null;
    if (p.multi || Math.hypot(e.clientX - p.x, e.clientY - p.y) > 6) return;
    if (p.button !== 0 && p.button !== 2) return;
    const { x, y } = ndc(e);
    builder.current?.act(x, y, e.pointerType === "mouse" ? p.button : 0);
  };
  const onCancel = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    pointers.current.delete(e.pointerId);
    if (press.current?.id === e.pointerId) press.current = null;
  };

  const save = () => {
    const b = builder.current;
    if (b) downloadCanvasPng(b.snapshot(), "블록");
  };

  return (
    <div className="blocks">
      <Swatches
        className="paint__colors blocks__colors"
        colors={COLORS}
        selected={tool === "remove" || tool === "pick" ? null : color}
        onPick={(c) => {
          setColor(c);
          if (tool === "remove" || tool === "pick") setTool("place");
        }}
      />
      <div className="blocks__plate">
        <span className="blocks__plate-lbl">판</span>
        <div className="seg" role="radiogroup" aria-label="바닥판 크기">
          {PLATE_SIZES.map((n) => (
            <button
              key={n}
              role="radio"
              aria-checked={plateN === n}
              className={`seg__btn ${plateN === n ? "is-on" : ""}`}
              onClick={() => choosePlate(n)}
              title={`바닥판 ${n} × ${n}`}
            >
              {n}
            </button>
          ))}
        </div>
        <div className="seg">
          <button
            className={`seg__btn ${grid ? "is-on" : ""}`}
            onClick={() => setGrid((g) => !g)}
            aria-pressed={grid}
            title="2×2 칸마다 반투명 격자선 보이기"
          >
            ▦ 격자
          </button>
        </div>
      </div>
      <div className="paint__actions blocks__actions">
        <button className="btn btn--icon btn--undo" onClick={() => builder.current?.undo()} disabled={!canUndo} aria-label="되돌리기" title="되돌리기 (Ctrl/⌘+Z)">
          ↶
        </button>
        <button className="btn btn--icon" onClick={() => setConfirmClear(true)} disabled={!count} aria-label="전부 지우기" title="전부 지우기">
          🗑
        </button>
        <button className="btn btn--icon btn--primary" onClick={save} aria-label="PNG 저장" title="지금 보이는 화면을 PNG로 저장">
          💾<span className="paint__lbl"> PNG 저장</span>
        </button>
      </div>

      <div className="rail blocks__rail" role="toolbar" aria-label="블록 도구">
        <div className="seg" role="radiogroup" aria-label="도구">
          {TOOLS.map((t) => (
            <button key={t.id} role="radio" aria-checked={tool === t.id} className={`seg__btn ${tool === t.id ? "is-on" : ""}`} onClick={() => setTool(t.id)} aria-label={t.label} title={t.title}>
              {t.icon}
            </button>
          ))}
        </div>
        <div className="seg">
          <button
            className={`seg__btn ${rotated ? "is-on" : ""}`}
            onClick={() => setRotated((r) => !r)}
            aria-pressed={rotated}
            aria-label="90도 돌리기"
            title="90도 돌리기 (R 또는 휠 누르기)"
          >
            ↻
          </button>
        </div>
        <div className="seg" role="radiogroup" aria-label="블록 종류">
          {KINDS.map((k) => (
            <button
              key={k.id}
              role="radio"
              aria-checked={kind === k.id}
              className={`seg__btn ${kind === k.id ? "is-on" : ""}`}
              onClick={() => {
                setKind(k.id);
                setTool("place");
              }}
              aria-label={k.label}
              title={k.label}
            >
              <KindIcon kind={k.id} />
            </button>
          ))}
        </div>
        <div className="seg blocks__sizes" role="radiogroup" aria-label="블록 크기">
          {SIZES.map(([w, d], i) => (
            <button
              key={i}
              role="radio"
              aria-checked={size === i}
              className={`seg__btn ${size === i ? "is-on" : ""}`}
              onClick={() => {
                setSize(i);
                setTool("place");
              }}
              aria-label={`${w} × ${d}`}
              title={`${w} × ${d}`}
            >
              {w}×{d}
            </button>
          ))}
        </div>
      </div>

      <div ref={viewRef} className={`blocks__view is-${tool}`}>
        <canvas
          ref={canvasRef}
          onPointerDown={onDown}
          onPointerUp={onUp}
          onPointerCancel={onCancel}
          onPointerMove={(e) => e.pointerType === "mouse" && builder.current?.aim(ndc(e))}
          onPointerLeave={() => builder.current?.aim(null)}
          onContextMenu={(e) => e.preventDefault()}
          onMouseDown={(e) => e.button === 1 && e.preventDefault()}
          aria-label="블록 조립 판. 누르면 블록을 놓고, 끌면 돌려봐요."
        />
        {failed && <p className="blocks__fail">이 브라우저에서는 3D를 그릴 수 없어요.</p>}
      </div>

      <p className="bricks__help blocks__help">
        {touch
          ? "탭: 지금 도구 · 끌기: 돌려보기 · 두 손가락: 확대"
          : "클릭: 지금 도구 · 우클릭: 빼기 · 휠 누르기·R: 블록 돌리기 · 끌기: 돌려보기 · 우클릭 끌기: 옮기기 · 휠: 확대"}
        <span className="blocks__count"> · 블록 {count}개</span>
      </p>

      {confirmSize && (
        <ConfirmModal
          title="판 줄이기"
          confirmLabel="줄이기"
          onConfirm={() => {
            builder.current?.setPlateSize(confirmSize.to);
            setConfirmSize(null);
          }}
          onCancel={() => setConfirmSize(null)}
        >
          <p>
            판을 {confirmSize.to} × {confirmSize.to}
            {confirmSize.to === 16 ? "으로" : "로"} 줄이면 바깥에 있는 블록 {confirmSize.lost}개가 빠져요.
          </p>
          <p className="modal__hint">줄인 뒤에도 ↶ 되돌리기로 되살릴 수 있어요.</p>
        </ConfirmModal>
      )}
      {confirmClear && (
        <ConfirmModal
          title="전부 지우기"
          confirmLabel="지우기"
          onConfirm={() => {
            builder.current?.clear();
            setConfirmClear(false);
          }}
          onCancel={() => setConfirmClear(false)}
        >
          <p>만든 블록을 전부 뺄까요?</p>
          <p className="modal__hint">뺀 뒤에도 ↶ 되돌리기로 되살릴 수 있어요.</p>
        </ConfirmModal>
      )}
    </div>
  );
}
