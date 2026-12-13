import { useEffect, useRef, useState, type ChangeEvent, type CSSProperties, type DragEvent, type PointerEvent as ReactPointerEvent } from "react";
import { downloadCanvasPng, floodFill, useCanvasHistory } from "../lib/canvas";
import { fitRect, loadImageFile, majorityCells, placeRect, sampleCells, VIEW0, zoomAt, ZOOM_MAX, ZOOM_MIN, type Fit, type View } from "../lib/trace";
import ConfirmModal from "./ConfirmModal";
import Swatches from "./Swatches";

const SIZES = [16, 32, 64] as const;
type Size = (typeof SIZES)[number];
const EXPORT_PX = 1024; // 어느 크기든 저장할 때 1024×1024 로 또렷하게 키워요.
// 빈 칸은 투명이에요. 화면에선 판의 흰 바탕(또는 밑그림)이 비치고, PNG 로 저장할 때만 흰색을 깔아요.
const BG = "#ffffff";
type Tool = "pen" | "bucket" | "picker" | "move";
const FITS: { id: Fit; label: string; title: string }[] = [
  { id: "contain", label: "비율 유지", title: "이미지 전체가 보이게 비율을 지켜 맞춰요" },
  { id: "cover", label: "꽉 채우기", title: "비율을 지키며 판을 꽉 채워요 (넘치는 곳은 잘려요)" },
  { id: "stretch", label: "늘리기", title: "판 크기에 맞게 늘려요" },
];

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
// 투명한 칸은 -1 로 따로 묶어요.
const nearestPalette = (r: number, g: number, b: number, a = 255) => {
  if (a < 128) return -1;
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

  // 밑그림: 화면에만 반투명하게 깔리고, 저장·지우기에는 들어가지 않아요.
  const fileRef = useRef<HTMLInputElement>(null);
  const [trace, setTrace] = useState<HTMLImageElement | null>(null);
  const [traceShown, setTraceShown] = useState(true);
  const [traceOpacity, setTraceOpacity] = useState(40);
  const [fit, setFitState] = useState<Fit>("contain");
  // 밑그림을 옮기고 키운 정도. 맞춤을 바꾸거나 새 이미지를 불러오면 처음 자리로 돌아가요.
  const [view, setView] = useState<View>(VIEW0);
  const boardRef = useRef<HTMLDivElement>(null);
  const dragStart = useRef<{ x: number; y: number; w: number; h: number; v: View } | null>(null);
  const baseRect = trace ? fitRect(trace.naturalWidth, trace.naturalHeight, fit) : null;
  const traceRect = baseRect ? placeRect(baseRect, view) : null;
  const setFit = (f: Fit) => {
    setFitState(f);
    setView(VIEW0);
  };
  const [traceError, setTraceError] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [confirmConvert, setConfirmConvert] = useState(false);

  // 창을 닫거나 다른 이미지로 바꾸면 이전 이미지 URL 을 풀어 줘요.
  useEffect(() => () => {
    if (trace) URL.revokeObjectURL(trace.src);
  }, [trace]);

  // 크기가 바뀌면 (처음 열 때도) 빈 캔버스로 새로 시작해요. 예전 크기의 되돌리기 기록은 맞지 않아 비워요.
  useEffect(() => {
    const c = canvasRef.current?.getContext("2d");
    if (!c) return;
    c.clearRect(0, 0, size, size);
    reset();
  }, [size, reset]);

  const isBlank = () => {
    const c = canvasRef.current?.getContext("2d");
    if (!c) return true;
    const d = c.getImageData(0, 0, size, size).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] !== 0) return false;
    return true;
  };

  const openTrace = async (file: File | undefined) => {
    if (!file) return;
    try {
      const img = await loadImageFile(file);
      setTrace(img);
      setView(VIEW0);
      setTraceShown(true);
      setTraceError("");
    } catch (err) {
      setTraceError(err instanceof Error ? err.message : "이미지를 읽지 못했어요");
    }
  };

  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    void openTrace(e.target.files?.[0]);
    e.target.value = ""; // 같은 파일을 다시 골라도 불러오게
  };

  const removeTrace = () => {
    setTrace(null);
    if (tool === "picker" || tool === "move") setTool("pen");
  };

  const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");
  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    setDragOver(true);
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    setDragOver(false);
    void openTrace(e.dataTransfer.files[0]);
  };

  // 스포이드: 누른 칸의 밑그림 색과 가장 가까운 팔레트 색을 골라요.
  const pickFromTrace = (x: number, y: number) => {
    if (!trace || x < 0 || y < 0 || x >= size || y >= size) return;
    if (!traceRect) return;
    const d = sampleCells(trace, size, traceRect).data;
    const i = (y * size + x) * 4;
    const k = nearestPalette(d[i], d[i + 1], d[i + 2], d[i + 3]);
    if (k < 0) return;
    setColor(PALETTE[k]);
    setTool("pen"); // 색을 집으면 바로 찍을 수 있게 펜으로 돌아가요.
  };

  // 자동 변환: 밑그림을 캔버스 칸 수로 줄여 칸마다 가장 가까운 팔레트 색으로 칠해요. 이미지 밖(투명)은 빈 칸.
  const convertTrace = () => {
    const c = canvasRef.current?.getContext("2d");
    if (!c || !trace) return;
    if (!traceRect) return;
    const keys = majorityCells(trace, size, traceRect, nearestPalette);
    const img = new ImageData(size, size);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const k = keys[i >> 2];
      if (k < 0) {
        d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0;
      } else {
        [d[i], d[i + 1], d[i + 2]] = PALETTE_RGB[k];
        d[i + 3] = 255;
      }
    }
    snapshot();
    c.putImageData(img, 0, 0);
  };

  const askConvert = () => {
    if (isBlank()) convertTrace();
    else setConfirmConvert(true);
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

  // 옮기기 도구: 판 위를 끌면 밑그림이 따라 움직여요. 그림은 건드리지 않아요.
  useEffect(() => {
    const board = boardRef.current;
    if (!board || tool !== "move" || !trace) return;
    const base = fitRect(trace.naturalWidth, trace.naturalHeight, fit);
    // 휠(트랙패드 두 손가락 오므리기 포함)로 커서 자리를 중심으로 확대·축소해요. 창이 스크롤되지 않게 passive 를 꺼요.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = board.getBoundingClientRect();
      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;
      const step = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
      setView((v) => zoomAt(base, v, v.zoom * step, px, py));
    };
    board.addEventListener("wheel", onWheel, { passive: false });
    return () => board.removeEventListener("wheel", onWheel);
  }, [tool, trace, fit]);

  // 슬라이더·버튼으로 키울 땐 판 가운데를 중심으로 해요.
  const zoomTo = (zoom: number) => {
    if (baseRect) setView((v) => zoomAt(baseRect, v, zoom, 0.5, 0.5));
  };

  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    if (tool === "move") {
      const rect = e.currentTarget.getBoundingClientRect();
      e.currentTarget.setPointerCapture(e.pointerId);
      dragStart.current = { x: e.clientX, y: e.clientY, w: rect.width, h: rect.height, v: view };
      return;
    }
    if (tool === "picker") {
      const cell = cellAt(e);
      if (cell) pickFromTrace(cell[0], cell[1]);
      return;
    }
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
    const d = dragStart.current;
    if (d) {
      setView({ ...d.v, dx: d.v.dx + (e.clientX - d.x) / d.w, dy: d.v.dy + (e.clientY - d.y) / d.h });
      return;
    }
    if (painting.current) paint(e);
  };

  const stop = () => {
    dragStart.current = null;
    painting.current = false;
    lastCell.current = null;
  };

  const save = () => {
    if (canvasRef.current) downloadCanvasPng(canvasRef.current, "픽셀아트", EXPORT_PX / size, BG);
  };

  return (
    <div className="pixel">
      <div className="pixel__bar">
        <Swatches className="pixel__palette" colors={PALETTE} selected={color} onPick={setColor} />
        <div className="pixel__row">
          <div className="pixel__tools">
            <div className="seg" role="radiogroup" aria-label="도구">
              <button role="radio" aria-checked={tool === "pen"} className={`seg__btn ${tool === "pen" ? "is-on" : ""}`} onClick={() => setTool("pen")} aria-label="펜">
                ✏️<span className="pixel__lbl"> 펜</span>
              </button>
              <button
                role="radio"
                aria-checked={tool === "bucket"}
                className={`seg__btn ${tool === "bucket" ? "is-on" : ""}`}
                onClick={() => setTool("bucket")}
                aria-label="채우기"
                title="페인트 버킷 · 누른 칸과 이어진 같은 색 칸을 모두 칠해요"
              >
                🪣<span className="pixel__lbl"> 채우기</span>
              </button>
              <button
                role="radio"
                aria-checked={tool === "picker"}
                className={`seg__btn ${tool === "picker" ? "is-on" : ""}`}
                onClick={() => setTool("picker")}
                aria-label="스포이드"
                disabled={!trace}
                title={trace ? "스포이드 · 누른 칸의 밑그림 색과 가장 가까운 색을 골라요" : "밑그림을 불러오면 쓸 수 있어요"}
              >
                💧<span className="pixel__lbl"> 스포이드</span>
              </button>
            </div>
            <div className="seg" role="radiogroup" aria-label="캔버스 크기">
              {SIZES.map((s) => (
                <button key={s} role="radio" aria-checked={size === s} className={`seg__btn ${size === s ? "is-on" : ""}`} onClick={() => pickSize(s)} aria-label={`${s}×${s}`}>
                  {s}<span className="pixel__lbl">×{s}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="pixel__actions">
            <button className="btn btn--icon" onClick={undo} disabled={!canUndo} aria-label="되돌리기" title="되돌리기">
              ↶<span className="pixel__lbl"> 되돌리기</span>
            </button>
            <button className="btn btn--icon" onClick={() => setConfirmClear(true)} aria-label="전부 지우기" title="전부 지우기">
              <span className="pixel__ico">🗑</span>
              <span className="pixel__lbl">전부 지우기</span>
            </button>
            <button className="btn btn--primary btn--icon" onClick={save} aria-label="PNG 저장" title="PNG 저장">
              <span className="pixel__ico">💾</span>
              <span className="pixel__lbl">PNG 저장</span>
            </button>
          </div>
        </div>
      </div>
      <div className="pixel__trace">
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={onFile} />
        <button className="btn btn--icon" onClick={() => fileRef.current?.click()} aria-label="밑그림 불러오기" title="이미지를 반투명하게 깔고 그 위에 따라 찍어요. 다시 누르면 다른 이미지로 바꿔요. 판에 끌어다 놓아도 돼요.">
          🖼<span className="pixel__lbl"> {trace ? "밑그림" : "밑그림 불러오기"}</span>
          {!trace && <span className="pixel__ico"> 밑그림</span>}
        </button>
        {trace ? (
          <>
            <button
              className={`btn btn--icon ${traceShown ? "is-on" : ""}`}
              aria-pressed={traceShown}
              onClick={() => setTraceShown((v) => !v)}
              title={traceShown ? "밑그림 숨기기" : "밑그림 보이기"}
              aria-label="밑그림 보이기"
            >
              👁
            </button>
            <label className="pixel__opacity" title={`밑그림 진하기 ${traceOpacity}%`}>
              투명
              <input
                type="range"
                min={10}
                max={90}
                step={5}
                value={traceOpacity}
                onChange={(e) => setTraceOpacity(Number(e.target.value))}
                disabled={!traceShown}
                aria-label="밑그림 진하기"
              />
            </label>
            <select className="pixel__select" value={fit} onChange={(e) => setFit(e.target.value as Fit)} aria-label="밑그림 맞춤" title={FITS.find((f) => f.id === fit)?.title}>
              {FITS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
            <button
              className={`btn btn--icon ${tool === "move" ? "is-on" : ""}`}
              aria-pressed={tool === "move"}
              aria-label="밑그림 옮기기"
              onClick={() => {
                if (tool === "move") return setTool("pen");
                setTool("move");
                setTraceShown(true);
              }}
              title="밑그림 옮기기 · 판을 끌어서 옮기고, 휠로 확대·축소해요. 다시 누르면 펜으로 돌아가요."
            >
              ✋<span className="pixel__lbl"> 옮기기</span>
            </button>
            <label className="pixel__opacity" title="밑그림 크기 · ✋ 옮기기 도구에선 휠로도 바꿀 수 있어요">
              🔍
              <input
                type="range"
                min={Math.log(ZOOM_MIN)}
                max={Math.log(ZOOM_MAX)}
                step={0.01}
                value={Math.log(view.zoom)}
                onChange={(e) => zoomTo(Math.exp(Number(e.target.value)))}
                aria-label="밑그림 크기"
              />
              <span className="pixel__num">{Math.round(view.zoom * 100)}%</span>
            </label>
            <button
              className="btn btn--icon"
              onClick={() => setView(VIEW0)}
              disabled={view === VIEW0}
              title="밑그림 위치와 크기를 처음대로"
              aria-label="밑그림 위치·크기 되돌리기"
            >
              ↺
            </button>
            <button className="btn btn--icon" onClick={askConvert} aria-label="자동 변환" title="밑그림을 지금 칸 수에 맞춰 한 번에 픽셀로 바꿔요">
              🪄<span className="pixel__lbl"> 자동 변환</span>
            </button>
            <button className="btn btn--icon" onClick={removeTrace} title="밑그림 빼기 (그린 그림은 그대로예요)" aria-label="밑그림 빼기">
              ✕
            </button>
          </>
        ) : (
          <span className="pixel__hint">{traceError || "이미지를 깔고 따라 찍어 보세요. 판에 끌어다 놓아도 돼요."}</span>
        )}
      </div>
      <div className={`pixel__stage ${dragOver ? "is-drop" : ""}`} onDragOver={onDragOver} onDragLeave={() => setDragOver(false)} onDrop={onDrop}>
        <div ref={boardRef} className="pixel__board" style={{ "--cells": size } as CSSProperties}>
          {trace && traceShown && traceRect && (
            <img
              className="pixel__underlay"
              src={trace.src}
              alt=""
              aria-hidden
              draggable={false}
              style={{
                left: `${traceRect.x * 100}%`,
                top: `${traceRect.y * 100}%`,
                width: `${traceRect.w * 100}%`,
                height: `${traceRect.h * 100}%`,
                opacity: traceOpacity / 100,
              }}
            />
          )}
          <canvas
            ref={canvasRef}
            className={tool === "bucket" ? "is-bucket" : tool === "picker" ? "is-picker" : tool === "move" ? "is-move" : ""}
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
            clear();
            setConfirmClear(false);
          }}
          onCancel={() => setConfirmClear(false)}
        >
          <p>그림을 전부 지울까요?</p>
          <p className="modal__hint">지운 뒤에도 ↶ 되돌리기로 되살릴 수 있어요. 밑그림은 그대로 남아요.</p>
        </ConfirmModal>
      )}
      {confirmConvert && (
        <ConfirmModal
          title="밑그림 자동 변환"
          confirmLabel="덮어쓰고 변환"
          onConfirm={() => {
            convertTrace();
            setConfirmConvert(false);
          }}
          onCancel={() => setConfirmConvert(false)}
        >
          <p>
            밑그림을 <b>{size}×{size}</b> 픽셀로 바꿔 지금 그림 위에 덮어써요.
          </p>
          <p className="modal__hint">↶ 되돌리기로 원래 그림을 되살릴 수 있어요.</p>
        </ConfirmModal>
      )}
    </div>
  );
}
