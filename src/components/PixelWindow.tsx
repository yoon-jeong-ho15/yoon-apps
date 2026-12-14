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
type Tool = "pen" | "eraser" | "bucket" | "picker" | "move";
// 마우스 왼쪽·오른쪽 버튼에 따로 지정할 수 있는 도구 (✋ 옮기기는 두 버튼 모두 쓰는 모드라 빠져요)
type DrawTool = Exclude<Tool, "move">;
const DRAW_TOOLS: { id: DrawTool; icon: string; label: string; desc: string }[] = [
  { id: "pen", icon: "✏️", label: "펜", desc: "그어서 칠해요" },
  { id: "eraser", icon: "🧽", label: "지우개", desc: "펜처럼 그어서 지나간 칸을 지워요" },
  { id: "bucket", icon: "🪣", label: "채우기", desc: "페인트 버킷 · 누른 칸과 이어진 같은 색 칸을 모두 칠해요" },
  { id: "picker", icon: "💧", label: "스포이드", desc: "누른 칸의 밑그림 색과 가장 가까운 색을 골라요" },
];
const ASSIGN_HINT = "그냥 클릭하면 좌클릭, 우클릭하면 우클릭 도구로 정해져요";
// 맥에서 control+클릭은 우클릭이에요.
const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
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

// 손가락이 버튼 밖으로 미끄러져도 뗄 때를 알 수 있게 잡아 둬요. (가짜 이벤트 등으로 실패해도 괜찮아요.)
const capture = (e: ReactPointerEvent<HTMLElement>) => {
  try {
    e.currentTarget.setPointerCapture(e.pointerId);
  } catch {
    /* 무시 */
  }
};

const DIRS = [
  { id: "up", label: "위", icon: "▲", dx: 0, dy: -1 },
  { id: "left", label: "왼쪽", icon: "◀", dx: -1, dy: 0 },
  { id: "right", label: "오른쪽", icon: "▶", dx: 1, dy: 0 },
  { id: "down", label: "아래", icon: "▼", dx: 0, dy: 1 },
] as const;
const KEYS = [
  { id: "paint", label: "칠하기", icon: "🖌️" },
  { id: "erase", label: "지우기", icon: "🧽" },
] as const;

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
  // tool 은 좌클릭(그리고 손가락·펜) 도구, rightTool 은 데스크톱 마우스 우클릭 도구예요.
  const [tool, setTool] = useState<Tool>("pen");
  const [rightTool, setRightTool] = useState<DrawTool>("eraser");
  // 지금 긋고 있는 선이 어느 도구(펜·지우개)인지. 누른 버튼에 따라 정해져요.
  const strokeTool = useRef<DrawTool>("pen");
  // 도구 버튼을 마지막으로 누른 게 마우스인지. 휴대폰 길게 누르기로는 우클릭 도구가 바뀌지 않게 해요.
  const toolPointer = useRef("");
  // 우클릭으로 그은 뒤 판 밖에서 버튼을 떼도 브라우저 메뉴가 뜨지 않게 한 번 막아요.
  const menuGuard = useRef(false);
  const [size, setSize] = useState<Size>(64);
  // 그림이 있는 채로 크기를 바꾸려 하면, 지워진다고 한 번 물어봐요.
  const [pendingSize, setPendingSize] = useState<Size | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const { canUndo, snapshot, undo, clear, reset } = useCanvasHistory(canvasRef, MAX_UNDO);

  // 휴대폰용 방향키: 커서 칸을 옮기고 칠하기/지우기 키로 한 칸씩 찍어요.
  // 칠하기·지우기 키를 누른 채 방향키를 누르면 지나가는 칸을 이어서 칠하거나 지워요.
  const [cursor, setCursorState] = useState<[number, number]>([32, 32]);
  const cursorRef = useRef<[number, number]>([32, 32]);
  const held = useRef<"paint" | "erase" | null>(null);
  const repeatTimer = useRef<{ wait?: number; tick?: number }>({});
  const setCursor = (xy: [number, number]) => {
    cursorRef.current = xy;
    setCursorState(xy);
  };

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
  // 옮기기 도구에서 판에 닿아 있는 손가락들. 두 개면 오므리고 벌려서 확대·축소해요.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; mx: number; my: number; v: View } | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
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
    const mid: [number, number] = [size / 2, size / 2];
    cursorRef.current = mid;
    setCursorState(mid);
  }, [size, reset]);

  const applyAt = (x: number, y: number, mode: "paint" | "erase") => {
    const c = canvasRef.current?.getContext("2d");
    if (!c) return;
    if (mode === "paint") {
      c.fillStyle = color;
      c.fillRect(x, y, 1, 1);
    } else {
      c.clearRect(x, y, 1, 1);
    }
  };

  const step = (dx: number, dy: number) => {
    const [x, y] = cursorRef.current;
    const nx = Math.min(size - 1, Math.max(0, x + dx));
    const ny = Math.min(size - 1, Math.max(0, y + dy));
    if (nx === x && ny === y) return;
    if (held.current) applyAt(nx, ny, held.current);
    setCursor([nx, ny]);
  };

  // 방향키를 꾹 누르고 있으면 잠깐 뒤부터 계속 움직여요.
  const stopRepeat = () => {
    window.clearTimeout(repeatTimer.current.wait);
    window.clearInterval(repeatTimer.current.tick);
    repeatTimer.current = {};
  };
  const startRepeat = (dx: number, dy: number) => {
    stopRepeat();
    step(dx, dy);
    repeatTimer.current.wait = window.setTimeout(() => {
      repeatTimer.current.tick = window.setInterval(() => step(dx, dy), 70);
    }, 300);
  };
  useEffect(() => stopRepeat, []);

  useEffect(() => {
    const onMenu = (e: MouseEvent) => {
      if (!menuGuard.current) return;
      menuGuard.current = false;
      e.preventDefault();
    };
    window.addEventListener("contextmenu", onMenu, true);
    return () => window.removeEventListener("contextmenu", onMenu, true);
  }, []);

  const pressKey = (mode: "paint" | "erase") => {
    snapshot();
    held.current = mode;
    applyAt(cursorRef.current[0], cursorRef.current[1], mode);
  };
  const releaseKey = () => {
    held.current = null;
  };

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
    if (rightTool === "picker") setRightTool("eraser");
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
  const pickFromTrace = (x: number, y: number, right = false) => {
    if (!trace || x < 0 || y < 0 || x >= size || y >= size) return;
    if (!traceRect) return;
    const d = sampleCells(trace, size, traceRect).data;
    const i = (y * size + x) * 4;
    const k = nearestPalette(d[i], d[i + 1], d[i + 2], d[i + 3]);
    if (k < 0) return;
    setColor(PALETTE[k]);
    // 색을 집으면 바로 찍을 수 있게 그 버튼을 펜으로 돌려요. 다른 버튼이 이미 펜이면 스포이드를 그대로 둬요.
    if (right) {
      if (tool !== "pen") setRightTool("pen");
    } else if (rightTool !== "pen") {
      setTool("pen");
    }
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

  // 마우스를 빨리 움직여도 칸이 비지 않게 이전 칸부터 선으로 이어 칠해요. 지우개면 지나간 칸을 비워요.
  const paint = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current?.getContext("2d");
    const cell = cellAt(e);
    if (!c || !cell) return;
    const [x1, y1] = cell;
    let [x0, y0] = lastCell.current ?? cell;
    lastCell.current = cell;
    c.fillStyle = color;
    const erase = strokeTool.current === "eraser";
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      if (x0 >= 0 && y0 >= 0 && x0 < size && y0 < size) {
        if (erase) c.clearRect(x0, y0, 1, 1);
        else c.fillRect(x0, y0, 1, 1);
      }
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
  const zoomBy = (factor: number) => {
    if (baseRect) setView((v) => zoomAt(baseRect, v, v.zoom * factor, 0.5, 0.5));
  };

  // 손가락 수가 바뀔 때마다 지금 자리에서 끌기(1개)나 오므리기(2개)를 새로 시작해요.
  const beginGesture = (el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const pts = [...pointers.current.values()];
    const v = viewRef.current;
    if (pts.length >= 2) {
      const [a, b] = pts;
      pinch.current = {
        d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        mx: ((a.x + b.x) / 2 - rect.left) / rect.width,
        my: ((a.y + b.y) / 2 - rect.top) / rect.height,
        v,
      };
      dragStart.current = null;
    } else if (pts.length === 1) {
      pinch.current = null;
      dragStart.current = { x: pts[0].x, y: pts[0].y, w: rect.width, h: rect.height, v };
    } else {
      pinch.current = null;
      dragStart.current = null;
    }
  };

  const moveGesture = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = pinch.current;
    if (p && pointers.current.size >= 2 && trace) {
      const rect = e.currentTarget.getBoundingClientRect();
      const [a, b] = [...pointers.current.values()];
      const ratio = Math.hypot(a.x - b.x, a.y - b.y) / p.d;
      const mx = ((a.x + b.x) / 2 - rect.left) / rect.width;
      const my = ((a.y + b.y) / 2 - rect.top) / rect.height;
      const base = fitRect(trace.naturalWidth, trace.naturalHeight, fit);
      const z = zoomAt(base, p.v, p.v.zoom * ratio, p.mx, p.my);
      setView({ ...z, dx: z.dx + (mx - p.mx), dy: z.dy + (my - p.my) });
      return;
    }
    const d = dragStart.current;
    if (d) setView({ ...d.v, dx: d.v.dx + (e.clientX - d.x) / d.w, dy: d.v.dy + (e.clientY - d.y) / d.h });
  };

  const endGesture = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (pointers.current.delete(e.pointerId)) beginGesture(e.currentTarget);
  };

  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (tool === "move") {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* 무시 */
      }
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      beginGesture(e.currentTarget);
      return;
    }
    // 마우스 우클릭(맥은 control+클릭도)이면 우클릭 도구, 나머지(좌클릭·손가락·펜)는 좌클릭 도구를 써요.
    const right = e.pointerType === "mouse" && (e.button === 2 || (e.button === 0 && e.ctrlKey && IS_MAC));
    if (!right && e.button !== 0) return;
    menuGuard.current = right;
    const t = right ? rightTool : tool;
    if (t === "picker") {
      const cell = cellAt(e);
      if (cell) pickFromTrace(cell[0], cell[1], right);
      return;
    }
    if (t === "bucket") {
      const c = canvasRef.current?.getContext("2d");
      const cell = cellAt(e);
      if (!c || !cell) return;
      snapshot();
      floodFill(c, cell[0], cell[1], color, 0, nearestPalette);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    snapshot();
    strokeTool.current = t;
    painting.current = true;
    lastCell.current = null;
    paint(e);
  };

  const onMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (tool === "move") return moveGesture(e);
    if (painting.current) paint(e);
  };

  const onUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (tool === "move") return endGesture(e);
    stop();
  };

  const stop = () => {
    // 손가락으로 그린 마지막 칸으로 방향키 커서도 옮겨 둬요.
    if (painting.current && lastCell.current) {
      const [x, y] = lastCell.current;
      if (x >= 0 && y >= 0 && x < size && y < size) setCursor([x, y]);
    }
    pointers.current.clear();
    pinch.current = null;
    dragStart.current = null;
    painting.current = false;
    lastCell.current = null;
  };

  const save = () => {
    if (canvasRef.current) downloadCanvasPng(canvasRef.current, "픽셀아트", EXPORT_PX / size, BG);
  };

  return (
    <div className={`pixel ${tool === "move" ? "is-moving" : ""}`}>
      {/* 데스크톱: 위에 색·저장 줄, 왼쪽에 도구 막대. 휴대폰: 색 / 도구·저장 / 밑그림 줄이 위에 차례로 (styles.css 의 grid 참고) */}
      <Swatches
        className="pixel__palette"
        colors={PALETTE}
        selected={color}
        onPick={(c) => {
          setColor(c);
          // 색을 고르면 바로 그릴 수 있게 펜으로 (우클릭이 이미 펜이면 그대로 둬요)
          if (tool === "eraser" && rightTool !== "pen") setTool("pen");
        }}
      />
      <div className="pixel__actions">
        <button className="btn btn--icon btn--undo" onClick={undo} disabled={!canUndo} aria-label="되돌리기" title="되돌리기">
          ↶
        </button>
        <button className="btn btn--icon" onClick={() => setConfirmClear(true)} aria-label="전부 지우기" title="전부 지우기">
          🗑
        </button>
        <button className="btn btn--primary btn--icon" onClick={save} aria-label="PNG 저장" title="PNG 저장">
          💾<span className="pixel__lbl"> PNG 저장</span>
        </button>
      </div>
      <div className="rail pixel__rail">
        <div
          className="seg pixel__toolseg"
          role="radiogroup"
          aria-label="도구"
          onPointerDownCapture={(e) => {
            toolPointer.current = e.pointerType;
          }}
        >
          {DRAW_TOOLS.map((t) => {
            const off = t.id === "picker" && !trace;
            const onRight = rightTool === t.id && tool !== "move";
            return (
              <button
                key={t.id}
                role="radio"
                aria-checked={tool === t.id}
                className={`seg__btn ${tool === t.id ? "is-on" : ""} ${onRight ? "is-right" : ""}`}
                onClick={() => setTool(t.id)}
                onContextMenu={(e) => {
                  // 휴대폰에서 길게 누를 땐 원래대로 둬요.
                  if (toolPointer.current === "touch" || toolPointer.current === "pen") return;
                  e.preventDefault();
                  if (!off) setRightTool(t.id);
                }}
                aria-label={t.label}
                disabled={off}
                title={off ? `${t.label} · 밑그림을 불러오면 쓸 수 있어요` : `${t.label} · ${t.desc}\n${ASSIGN_HINT}`}
              >
                {t.icon}
                {tool === t.id && (
                  <span className="pixel__mb pixel__mb--l" aria-hidden>
                    좌
                  </span>
                )}
                {onRight && (
                  <span className="pixel__mb pixel__mb--r" aria-hidden>
                    우
                  </span>
                )}
              </button>
            );
          })}
          {/* 데스크톱 도구 막대의 ✋. 휴대폰에선 숨기고 밑그림 줄의 ✋ 를 써요. */}
          <button
            role="radio"
            aria-checked={tool === "move"}
            className={`seg__btn pixel__railmove ${tool === "move" ? "is-on" : ""}`}
            onClick={() => {
              setTool("move");
              setTraceShown(true);
            }}
            onContextMenu={(e) => {
              if (toolPointer.current === "touch" || toolPointer.current === "pen") return;
              e.preventDefault();
            }}
            aria-label="밑그림 옮기기"
            disabled={!trace}
            title={trace ? "밑그림 옮기기 · 판을 끌어서 옮기고, 휠로 확대·축소해요" : "밑그림 옮기기 · 밑그림을 불러오면 쓸 수 있어요"}
          >
            ✋
            {tool === "move" && (
              <span className="pixel__mb pixel__mb--l" aria-hidden>
                좌
              </span>
            )}
          </button>
        </div>
        <div className="seg pixel__sizes" role="radiogroup" aria-label="캔버스 크기">
          {SIZES.map((s) => (
            <button key={s} role="radio" aria-checked={size === s} className={`seg__btn ${size === s ? "is-on" : ""}`} onClick={() => pickSize(s)} aria-label={`${s}×${s}`} title={`캔버스 ${s}×${s} 칸`}>
              {s}
            </button>
          ))}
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
              className={`btn btn--icon pixel__tracemove ${tool === "move" ? "is-on" : ""}`}
              aria-pressed={tool === "move"}
              aria-label="밑그림 옮기기"
              onClick={() => {
                if (tool === "move") return setTool("pen");
                setTool("move");
                setTraceShown(true);
              }}
              title="밑그림 옮기기 · 판을 끌어서 옮기고, 휠이나 두 손가락으로 확대·축소해요. 다시 누르면 펜으로 돌아가요."
            >
              ✋<span className="pixel__lbl"> 옮기기</span>
            </button>
            <div className="pixel__opacity pixel__zoom" title="밑그림 크기 · ✋ 옮기기 도구에선 휠이나 두 손가락으로도 바꿀 수 있어요">
              <button className="pixel__step" onClick={() => zoomBy(1 / 1.05)} disabled={view.zoom <= ZOOM_MIN + 1e-6} aria-label="밑그림 작게">
                −
              </button>
              <input
                type="range"
                min={Math.log(ZOOM_MIN)}
                max={Math.log(ZOOM_MAX)}
                step={0.01}
                value={Math.log(view.zoom)}
                onChange={(e) => zoomTo(Math.exp(Number(e.target.value)))}
                aria-label="밑그림 크기"
              />
              <button className="pixel__step" onClick={() => zoomBy(1.05)} disabled={view.zoom >= ZOOM_MAX - 1e-6} aria-label="밑그림 크게">
                ＋
              </button>
              <span className="pixel__num">{Math.round(view.zoom * 100)}%</span>
              <button
                className="btn btn--icon"
                onClick={() => setView(VIEW0)}
                disabled={view === VIEW0}
                title="밑그림 위치와 크기를 처음대로"
                aria-label="밑그림 위치·크기 되돌리기"
              >
                ↺
              </button>
            </div>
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
        <div ref={boardRef} className="pixel__board" style={{ "--cells": size } as CSSProperties} onContextMenu={(e) => e.preventDefault()}>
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
            className={tool === "bucket" ? "is-bucket" : tool === "picker" ? "is-picker" : tool === "move" ? "is-move" : tool === "eraser" ? "is-eraser" : ""}
            width={size}
            height={size}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onLostPointerCapture={onUp}
          />
          <div className="pixel__grid" aria-hidden />
          <div
            className="pixel__cursor"
            aria-hidden
            style={{
              left: `${(cursor[0] / size) * 100}%`,
              top: `${(cursor[1] / size) * 100}%`,
              width: `${100 / size}%`,
              height: `${100 / size}%`,
            }}
          />
        </div>
      </div>
      <div className="pixel__pad" onContextMenu={(e) => e.preventDefault()}>
        <div className="dpad" role="group" aria-label="방향키">
          {DIRS.map((d) => (
            <button
              key={d.id}
              className={`dpad__btn dpad__btn--${d.id}`}
              aria-label={d.label}
              onPointerDown={(e) => {
                e.preventDefault();
                capture(e);
                startRepeat(d.dx, d.dy);
              }}
              onPointerUp={stopRepeat}
              onPointerCancel={stopRepeat}
              onLostPointerCapture={stopRepeat}
              onClick={(e) => {
                if (e.detail === 0) step(d.dx, d.dy); // 키보드로 눌렀을 때
              }}
            >
              {d.icon}
            </button>
          ))}
          <span className="dpad__mid" aria-hidden />
        </div>
        <div className="pixel__keys">
          {KEYS.map((k) => (
            <button
              key={k.id}
              className={`padkey padkey--${k.id}`}
              aria-label={`커서 칸 ${k.label}`}
              onPointerDown={(e) => {
                e.preventDefault();
                capture(e);
                pressKey(k.id);
              }}
              onPointerUp={releaseKey}
              onPointerCancel={releaseKey}
              onLostPointerCapture={releaseKey}
              onClick={(e) => {
                if (e.detail === 0) {
                  pressKey(k.id);
                  releaseKey();
                }
              }}
            >
              {k.id === "paint" ? <span className="padkey__swatch" style={{ background: color }} /> : <span className="padkey__icon">{k.icon}</span>}
              <span className="padkey__label">{k.label}</span>
            </button>
          ))}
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
