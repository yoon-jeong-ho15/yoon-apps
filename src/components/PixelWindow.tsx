import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

const SIZE = 64;
const EXPORT_SCALE = 16; // 저장할 때 1024×1024 로 키워요.

// 이 앱용으로 고른 32색: 무채색 7 + 빨강·갈색·주황 9 + 노랑·초록 6 + 파랑·남색 6 + 보라·분홍·살구 4
const PALETTE = [
  "#1b1b1f", "#3d3d45", "#6b6b75", "#9a9aa3", "#c9c3b8", "#e6e1d8", "#ffffff", "#5a2a2a",
  "#a3262a", "#e2484b", "#f2786d", "#f7b2a8", "#a0603a", "#d08b4f", "#f2864a", "#f6b97a",
  "#f6cf57", "#fbe9a0", "#b9c94a", "#7cc35a", "#2f8f5b", "#1f5a45", "#9fd8c4", "#57b6e0",
  "#2d7fb8", "#3a5fcd", "#2e3a59", "#a7b8f0", "#7a4fc4", "#b98ae0", "#f29ac0", "#f3d2b0",
];
const MAX_UNDO = 50;

export default function PixelWindow() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const painting = useRef(false);
  const lastCell = useRef<[number, number] | null>(null);
  const [color, setColor] = useState(PALETTE[0]);
  const undoStack = useRef<ImageData[]>([]);
  const [canUndo, setCanUndo] = useState(false);

  const snapshot = () => {
    const c = canvasRef.current?.getContext("2d");
    if (!c) return;
    undoStack.current.push(c.getImageData(0, 0, SIZE, SIZE));
    if (undoStack.current.length > MAX_UNDO) undoStack.current.shift();
    setCanUndo(true);
  };

  const undo = () => {
    const c = canvasRef.current?.getContext("2d");
    const last = undoStack.current.pop();
    if (c && last) c.putImageData(last, 0, 0);
    setCanUndo(undoStack.current.length > 0);
  };

  const clearAll = () => {
    const c = canvasRef.current?.getContext("2d");
    if (!c) return;
    snapshot();
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, SIZE, SIZE);
  };

  useEffect(() => {
    const c = canvasRef.current?.getContext("2d");
    if (!c) return;
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, SIZE, SIZE);
  }, []);

  const cellAt = (e: ReactPointerEvent<HTMLCanvasElement>): [number, number] | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * SIZE);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * SIZE);
    return [x, y];
  };

  // 마우스를 빨리 움직여도 칸이 비지 않게 이전 칸부터 선으로 이어 칠해요.
  const paint = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current?.getContext("2d");
    const cell = cellAt(e);
    if (!c || !cell) return;
    const [x1, y1] = cell;
    let [x0, y0] = lastCell.current ?? cell;
    lastCell.current = cell;
    c.fillStyle = color;
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      if (x0 >= 0 && y0 >= 0 && x0 < SIZE && y0 < SIZE) c.fillRect(x0, y0, 1, 1);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  };

  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    snapshot();
    painting.current = true;
    lastCell.current = null;
    paint(e);
  };

  const onMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (painting.current) paint(e);
  };

  const stop = () => {
    painting.current = false;
    lastCell.current = null;
  };

  const save = () => {
    const src = canvasRef.current;
    if (!src) return;
    const out = document.createElement("canvas");
    out.width = SIZE * EXPORT_SCALE;
    out.height = SIZE * EXPORT_SCALE;
    const c = out.getContext("2d")!;
    c.imageSmoothingEnabled = false;
    c.drawImage(src, 0, 0, out.width, out.height);
    const a = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    a.download = `픽셀아트-${stamp}.png`;
    a.href = out.toDataURL("image/png");
    a.click();
  };

  return (
    <div className="pixel">
      <div className="pixel__bar">
        <div className="pixel__palette" role="radiogroup" aria-label="색">
          {PALETTE.map((p) => (
            <button
              key={p}
              role="radio"
              aria-checked={color === p}
              aria-label={`색 ${p}`}
              className={`pixel__swatch ${color === p ? "is-on" : ""}`}
              style={{ background: p }}
              onClick={() => setColor(p)}
            />
          ))}
        </div>
        <div className="pixel__actions">
          <button className="btn btn--icon" onClick={undo} disabled={!canUndo}>
            ↶ 되돌리기
          </button>
          <button className="btn btn--icon" onClick={clearAll}>
            전부 지우기
          </button>
          <button className="btn btn--primary btn--icon" onClick={save}>
            PNG 저장
          </button>
        </div>
      </div>
      <div className="pixel__stage">
        <div className="pixel__board">
          <canvas
            ref={canvasRef}
            width={SIZE}
            height={SIZE}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={stop}
            onPointerCancel={stop}
            onLostPointerCapture={stop}
          />
          <div className="pixel__grid" aria-hidden />
        </div>
      </div>
    </div>
  );
}
