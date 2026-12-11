import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

const SIZE = 64;
const EXPORT_SCALE = 16; // 저장할 때 1024×1024 로 키워요.

// 이 앱용으로 고른 16색: 검정·흰색·회색 계열 + 따뜻한 색 + 차가운 색 + 피부·갈색
const PALETTE = [
  "#1b1b1f", "#ffffff", "#8b8c94", "#c9c3b8",
  "#e2484b", "#f2864a", "#f6cf57", "#7cc35a",
  "#2f8f5b", "#57b6e0", "#3a5fcd", "#2e3a59",
  "#7a4fc4", "#f29ac0", "#f3d2b0", "#a0603a",
];

export default function PixelWindow() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const painting = useRef(false);
  const [color, setColor] = useState(PALETTE[0]);

  useEffect(() => {
    const c = canvasRef.current?.getContext("2d");
    if (!c) return;
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, SIZE, SIZE);
  }, []);

  const paint = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const c = canvas?.getContext("2d");
    if (!canvas || !c) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * SIZE);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * SIZE);
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
    c.fillStyle = color;
    c.fillRect(x, y, 1, 1);
  };

  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    painting.current = true;
    paint(e);
  };

  const onMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (painting.current) paint(e);
  };

  const stop = () => {
    painting.current = false;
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
        <button className="btn btn--primary btn--icon" onClick={save}>
          PNG 저장
        </button>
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
