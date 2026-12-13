import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { downloadCanvasPng, floodFill, useCanvasHistory } from "../lib/canvas";
import ConfirmModal from "./ConfirmModal";
import Swatches from "./Swatches";

const SIZES = [16, 32, 64] as const;
type Size = (typeof SIZES)[number];
const EXPORT_PX = 1024; // 어느 크기든 저장할 때 1024×1024 로 또렷하게 키워요.
const BG = "#ffffff";
type Tool = "pen" | "bucket";

// 이 앱용으로 고른 32색: 무채색 7 + 빨강·갈색·주황 9 + 노랑·초록 6 + 파랑·남색 6 + 보라·분홍·살구 4
const PALETTE = [
  "#1b1b1f", "#3d3d45", "#6b6b75", "#9a9aa3", "#c9c3b8", "#e6e1d8", "#ffffff", "#5a2a2a",
  "#a3262a", "#e2484b", "#f2786d", "#f7b2a8", "#a0603a", "#d08b4f", "#f2864a", "#f6b97a",
  "#f6cf57", "#fbe9a0", "#b9c94a", "#7cc35a", "#2f8f5b", "#1f5a45", "#9fd8c4", "#57b6e0",
  "#2d7fb8", "#3a5fcd", "#2e3a59", "#a7b8f0", "#7a4fc4", "#b98ae0", "#f29ac0", "#f3d2b0",
];
const MAX_UNDO = 50;

// 채우기에서 칸 색을 "가장 가까운 팔레트 색"으로 읽어요. 브라우저가 읽은 색을 살짝 흔들어도 같은 색으로 봐요.
const PALETTE_RGB = PALETTE.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
const nearestPalette = (r: number, g: number, b: number) => {
  let best = 0, bestD = Infinity;
  for (let k = 0; k < PALETTE_RGB.length; k++) {
    const [pr, pg, pb] = PALETTE_RGB[k];
    const dd = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (dd < bestD) { bestD = dd; best = k; }
  }
  return best;
};

export default function PixelWindow() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const painting = useRef(false);
  const lastCell = useRef<[number, number] | null>(null);
  const [color, setColor] = useState(PALETTE[0]);
  const [tool, setTool] = useState<Tool>("pen");
  const [size, setSize] = useState<Size>(64);
  // 그림이 있는 채로 크기를 바꾸려 하면, 지워진다고 한 번 물어봐요.
  const [pendingSize, setPendingSize] = useState<Size | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const { canUndo, snapshot, undo, clear, reset } = useCanvasHistory(canvasRef, MAX_UNDO);

  // 크기가 바뀌면 (처음 열 때도) 흰 캔버스로 새로 시작해요. 예전 크기의 되돌리기 기록은 맞지 않아 비워요.
  useEffect(() => {
    const c = canvasRef.current?.getContext("2d");
    if (!c) return;
    c.fillStyle = BG;
    c.fillRect(0, 0, size, size);
    reset();
  }, [size, reset]);

  const isBlank = () => {
    const c = canvasRef.current?.getContext("2d");
    if (!c) return true;
    const d = c.getImageData(0, 0, size, size).data;
    for (let i = 0; i < d.length; i++) if (d[i] !== 255) return false;
    return true;
  };

  const pickSize = (next: Size) => {
    if (next === size) return setPendingSize(null);
    if (isBlank()) {
      setPendingSize(null);
      setSize(next);
    } else {
      setPendingSize(next);
    }
  };

  const cellAt = (e: ReactPointerEvent<HTMLCanvasElement>): [number, number] | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * size);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * size);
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
      if (x0 >= 0 && y0 >= 0 && x0 < size && y0 < size) c.fillRect(x0, y0, 1, 1);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  };

  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    if (tool === "bucket") {
      const c = canvasRef.current?.getContext("2d");
      const cell = cellAt(e);
      if (!c || !cell) return;
      snapshot();
      floodFill(c, cell[0], cell[1], color, 0, nearestPalette);
      return;
    }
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
    if (canvasRef.current) downloadCanvasPng(canvasRef.current, "픽셀아트", EXPORT_PX / size);
  };

  return (
    <div className="pixel">
      <div className="pixel__bar">
        <Swatches className="pixel__palette" colors={PALETTE} selected={color} onPick={setColor} />
        <div className="pixel__tools">
          <div className="seg" role="radiogroup" aria-label="도구">
            <button role="radio" aria-checked={tool === "pen"} className={`seg__btn ${tool === "pen" ? "is-on" : ""}`} onClick={() => setTool("pen")}>
              ✏️ 펜
            </button>
            <button
              role="radio"
              aria-checked={tool === "bucket"}
              className={`seg__btn ${tool === "bucket" ? "is-on" : ""}`}
              onClick={() => setTool("bucket")}
              title="페인트 버킷 · 누른 칸과 이어진 같은 색 칸을 모두 칠해요"
            >
              🪣 채우기
            </button>
          </div>
          <div className="seg" role="radiogroup" aria-label="캔버스 크기">
            {SIZES.map((s) => (
              <button key={s} role="radio" aria-checked={size === s} className={`seg__btn ${size === s ? "is-on" : ""}`} onClick={() => pickSize(s)}>
                {s}×{s}
              </button>
            ))}
          </div>
        </div>
        <div className="pixel__actions">
          <button className="btn btn--icon" onClick={undo} disabled={!canUndo}>
            ↶ 되돌리기
          </button>
          <button className="btn btn--icon" onClick={() => setConfirmClear(true)}>
            전부 지우기
          </button>
          <button className="btn btn--primary btn--icon" onClick={save}>
            PNG 저장
          </button>
        </div>
      </div>
      <div className="pixel__stage">
        <div className="pixel__board" style={{ "--cells": size } as CSSProperties}>
          <canvas
            ref={canvasRef}
            className={tool === "bucket" ? "is-bucket" : ""}
            width={size}
            height={size}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={stop}
            onPointerCancel={stop}
            onLostPointerCapture={stop}
          />
          <div className="pixel__grid" aria-hidden />
        </div>
      </div>
      {pendingSize && (
        <ConfirmModal
          title="캔버스 크기 바꾸기"
          confirmLabel="지우고 바꾸기"
          onConfirm={() => {
            setSize(pendingSize);
            setPendingSize(null);
          }}
          onCancel={() => setPendingSize(null)}
        >
          <p>
            <b>{pendingSize}×{pendingSize}</b>로 바꾸면 지금 그림이 지워져요.
          </p>
          <p className="modal__hint">필요하면 먼저 PNG로 저장해 두세요.</p>
        </ConfirmModal>
      )}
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
