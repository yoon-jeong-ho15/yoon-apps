import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { downloadCanvasPng, floodFill, useCanvasHistory } from "../lib/canvas";
import ConfirmModal from "./ConfirmModal";
import Swatches from "./Swatches";

const COLORS = ["#1d1d1f", "#ffffff", "#e2725b", "#f2c14e", "#7fb685", "#5b8def", "#a77bd6", "#8a6a4f"];
const SIZES = [3, 8, 18];
const MAX_UNDO = 30;
const BG = "#ffffff";
// 펜 가장자리는 부드럽게 번져 있어서, 버킷이 그 틈에 하얀 테를 남기지 않게 허용치를 넉넉히 줘요.
const FILL_TOLERANCE = 100;

type Shape = "rect" | "ellipse" | "rectFill" | "ellipseFill";
type Tool = "pen" | "eraser" | "bucket" | Shape;
type Point = { x: number; y: number };

const TOOLS: { id: "pen" | "eraser" | "bucket"; label: string; icon: string; title: string }[] = [
  { id: "pen", label: "펜", icon: "✏️", title: "펜" },
  { id: "eraser", label: "지우개", icon: "🧽", title: "지우개" },
  { id: "bucket", label: "채우기", icon: "🪣", title: "채우기 · 누른 곳과 이어진 같은 색 영역을 칠해요" },
];

const SHAPES: { id: Shape; label: string }[] = [
  { id: "rect", label: "사각형 (테두리)" },
  { id: "ellipse", label: "원 (테두리)" },
  { id: "rectFill", label: "사각형 (색칠)" },
  { id: "ellipseFill", label: "원 (색칠)" },
];

// 글꼴마다 ▢ ◯ 크기가 달라서 도형 아이콘은 같은 크기로 직접 그려요.
const ShapeIcon = ({ shape }: { shape: Shape }) => {
  const fill = shape === "rectFill" || shape === "ellipseFill" ? "currentColor" : "none";
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
      {shape === "rect" || shape === "rectFill" ? (
        <rect x="1.75" y="1.75" width="10.5" height="10.5" rx="1" fill={fill} stroke="currentColor" strokeWidth="1.5" />
      ) : (
        <circle cx="7" cy="7" r="5.5" fill={fill} stroke="currentColor" strokeWidth="1.5" />
      )}
    </svg>
  );
};

const isShape = (t: Tool): t is Shape => t !== "pen" && t !== "eraser" && t !== "bucket";

export default function PaintWindow() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<Point | null>(null);
  // 도형을 그리는 동안: 시작점과 그리기 전 캔버스 (드래그할 때마다 되돌린 뒤 다시 그려서 미리보기)
  const shapeStart = useRef<{ start: Point; snapshot: ImageData } | null>(null);
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(SIZES[1]);
  const { canUndo, snapshot: takeSnapshot, undo, clear, reset } = useCanvasHistory(canvasRef, MAX_UNDO);
  const [confirmClear, setConfirmClear] = useState(false);

  const ctx = () => canvasRef.current?.getContext("2d") ?? null;

  // 창 크기가 바뀌면 캔버스도 맞추고, 이미 그린 그림은 그대로 옮겨요.
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.floor(wrap.clientWidth));
      const h = Math.max(1, Math.floor(wrap.clientHeight));
      if (canvas.width === w * dpr && canvas.height === h * dpr) return;
      const prev = document.createElement("canvas");
      prev.width = canvas.width;
      prev.height = canvas.height;
      if (canvas.width && canvas.height) prev.getContext("2d")!.drawImage(canvas, 0, 0);
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      const c = canvas.getContext("2d")!;
      c.fillStyle = BG;
      c.fillRect(0, 0, canvas.width, canvas.height);
      if (prev.width && prev.height) c.drawImage(prev, 0, 0);
      reset();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [reset]);

  const point = (e: ReactPointerEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    return { x: (e.clientX - rect.left) * dpr, y: (e.clientY - rect.top) * dpr };
  };

  const stroke = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const c = ctx();
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.strokeStyle = tool === "eraser" ? BG : color;
    c.lineWidth = size * dpr * (tool === "eraser" ? 2 : 1);
    c.lineCap = "round";
    c.lineJoin = "round";
    c.beginPath();
    c.moveTo(from.x, from.y);
    c.lineTo(to.x, to.y);
    c.stroke();
  };

  const drawShape = (shape: Shape, a: Point, b: Point, square: boolean) => {
    const c = ctx();
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    let w = b.x - a.x;
    let h = b.y - a.y;
    if (square) {
      const m = Math.max(Math.abs(w), Math.abs(h));
      w = Math.sign(w || 1) * m;
      h = Math.sign(h || 1) * m;
    }
    const filled = shape === "rectFill" || shape === "ellipseFill";
    c.fillStyle = color;
    c.strokeStyle = color;
    c.lineWidth = size * dpr;
    c.lineJoin = "round";
    c.beginPath();
    if (shape === "rect" || shape === "rectFill") {
      c.rect(a.x, a.y, w, h);
    } else {
      c.ellipse(a.x + w / 2, a.y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
    }
    if (filled) c.fill();
    else c.stroke();
  };

  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const snapshot = takeSnapshot();
    if (!snapshot) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = point(e);
    if (tool === "bucket") {
      const c = ctx();
      if (c) floodFill(c, p.x, p.y, color, FILL_TOLERANCE);
      return;
    }
    if (isShape(tool)) {
      shapeStart.current = { start: p, snapshot };
      return;
    }
    drawing.current = p;
    stroke(p, p);
  };

  const onMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const sh = shapeStart.current;
    if (sh && isShape(tool)) {
      ctx()?.putImageData(sh.snapshot, 0, 0);
      drawShape(tool, sh.start, point(e), e.shiftKey);
      return;
    }
    if (!drawing.current) return;
    const p = point(e);
    stroke(drawing.current, p);
    drawing.current = p;
  };

  const onUp = () => {
    drawing.current = null;
    shapeStart.current = null;
  };

  const save = () => {
    if (canvasRef.current) downloadCanvasPng(canvasRef.current, "그림");
  };

  return (
    <div className="paint">
      {/* 데스크톱: 위 줄 = 색 + 되돌리기·지우기·저장, 왼쪽 도구 막대. 휴대폰: 색·저장 / 도구 한 줄 */}
      <Swatches
        className="paint__colors"
        colors={COLORS}
        selected={tool === "eraser" ? null : color}
        onPick={(c) => {
          setColor(c);
          if (tool === "eraser") setTool("pen");
        }}
      />
      <div className="paint__actions">
        <button className="btn btn--icon btn--undo" onClick={undo} disabled={!canUndo} aria-label="되돌리기" title="되돌리기">
          ↶
        </button>
        <button className="btn btn--icon" onClick={() => setConfirmClear(true)} aria-label="전부 지우기" title="전부 지우기">
          🗑
        </button>
        <button className="btn btn--icon btn--primary" onClick={save} aria-label="PNG 저장" title="PNG 저장">
          💾<span className="paint__lbl"> PNG 저장</span>
        </button>
      </div>
      <div className="rail paint__rail" role="toolbar" aria-label="그림판 도구">
        <div className="seg" role="radiogroup" aria-label="도구">
          {TOOLS.map((t) => (
            <button key={t.id} role="radio" aria-checked={tool === t.id} className={`seg__btn ${tool === t.id ? "is-on" : ""}`} onClick={() => setTool(t.id)} aria-label={t.label} title={t.title}>
              {t.icon}
            </button>
          ))}
        </div>
        <div className="seg" role="radiogroup" aria-label="도형">
          {SHAPES.map((sh) => (
            <button
              key={sh.id}
              role="radio"
              aria-checked={tool === sh.id}
              className={`seg__btn ${tool === sh.id ? "is-on" : ""}`}
              onClick={() => setTool(sh.id)}
              aria-label={sh.label}
              title={`${sh.label} · Shift를 누르고 그리면 정사각형/정원`}
            >
              <ShapeIcon shape={sh.id} />
            </button>
          ))}
        </div>
        <div className="seg" role="radiogroup" aria-label="굵기">
          {SIZES.map((s) => (
            <button key={s} role="radio" aria-checked={size === s} className={`seg__btn paint__size ${size === s ? "is-on" : ""}`} onClick={() => setSize(s)} aria-label={`굵기 ${s}`} title={`굵기 ${s}`}>
              <span style={{ width: Math.min(s, 16), height: Math.min(s, 16) }} />
            </button>
          ))}
        </div>
      </div>

      <div className="paint__canvas" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          className={tool === "eraser" ? "is-eraser" : tool === "bucket" ? "is-bucket" : ""}
          onLostPointerCapture={onUp}
        />
      </div>
      {confirmClear && (
        <ConfirmModal
          title="전부 지우기"
          confirmLabel="지우기"
          onConfirm={() => {
            clear(BG);
            setConfirmClear(false);
          }}
          onCancel={() => setConfirmClear(false)}
        >
          <p>그림을 전부 지울까요?</p>
          <p className="modal__hint">지운 뒤에도 ↶ 되돌리기로 되살릴 수 있어요.</p>
        </ConfirmModal>
      )}
    </div>
  );
}
