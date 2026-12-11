import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

const COLORS = ["#1d1d1f", "#ffffff", "#e2725b", "#f2c14e", "#7fb685", "#5b8def", "#a77bd6", "#8a6a4f"];
const SIZES = [3, 8, 18];
const MAX_UNDO = 30;
const BG = "#ffffff";

type Tool = "pen" | "eraser";

export default function PaintWindow() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<{ x: number; y: number } | null>(null);
  const undoStack = useRef<ImageData[]>([]);
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(SIZES[1]);
  const [canUndo, setCanUndo] = useState(false);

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
      undoStack.current = [];
      setCanUndo(false);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, []);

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

  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const c = ctx();
    const canvas = canvasRef.current;
    if (!c || !canvas) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    undoStack.current.push(c.getImageData(0, 0, canvas.width, canvas.height));
    if (undoStack.current.length > MAX_UNDO) undoStack.current.shift();
    setCanUndo(true);
    const p = point(e);
    drawing.current = p;
    stroke(p, p);
  };

  const onMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const p = point(e);
    stroke(drawing.current, p);
    drawing.current = p;
  };

  const onUp = () => {
    drawing.current = null;
  };

  const undo = useCallback(() => {
    const c = ctx();
    const last = undoStack.current.pop();
    if (c && last) c.putImageData(last, 0, 0);
    setCanUndo(undoStack.current.length > 0);
  }, []);

  const clear = () => {
    const c = ctx();
    const canvas = canvasRef.current;
    if (!c || !canvas) return;
    undoStack.current.push(c.getImageData(0, 0, canvas.width, canvas.height));
    setCanUndo(true);
    c.fillStyle = BG;
    c.fillRect(0, 0, canvas.width, canvas.height);
  };

  const save = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const a = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    a.download = `그림-${stamp}.png`;
    a.href = canvas.toDataURL("image/png");
    a.click();
  };

  return (
    <div className="paint">
      <div className="paint__tools" role="toolbar" aria-label="그림판 도구">
        <div className="paint__group">
          <button className={`paint__tool ${tool === "pen" ? "is-on" : ""}`} onClick={() => setTool("pen")} aria-pressed={tool === "pen"}>
            ✏️ 펜
          </button>
          <button className={`paint__tool ${tool === "eraser" ? "is-on" : ""}`} onClick={() => setTool("eraser")} aria-pressed={tool === "eraser"}>
            🧽 지우개
          </button>
        </div>

        <div className="paint__group" aria-label="색">
          {COLORS.map((c) => (
            <button
              key={c}
              className={`paint__swatch ${color === c && tool === "pen" ? "is-on" : ""}`}
              style={{ background: c }}
              onClick={() => {
                setColor(c);
                setTool("pen");
              }}
              aria-label={`색 ${c}`}
            />
          ))}
        </div>

        <div className="paint__group" aria-label="굵기">
          {SIZES.map((s) => (
            <button key={s} className={`paint__size ${size === s ? "is-on" : ""}`} onClick={() => setSize(s)} aria-label={`굵기 ${s}`}>
              <span style={{ width: Math.min(s, 16), height: Math.min(s, 16) }} />
            </button>
          ))}
        </div>

        <div className="paint__group paint__group--end">
          <button className="btn btn--icon" onClick={undo} disabled={!canUndo}>
            ↶ 되돌리기
          </button>
          <button className="btn btn--icon" onClick={clear}>
            전체 지우기
          </button>
          <button className="btn btn--icon btn--primary" onClick={save}>
            PNG 저장
          </button>
        </div>
      </div>

      <div className="paint__canvas" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          className={tool === "eraser" ? "is-eraser" : ""}
        />
      </div>
    </div>
  );
}
