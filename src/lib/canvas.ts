import { useCallback, useRef, useState, type RefObject } from "react";

// 그림판과 픽셀아트가 같이 쓰는 캔버스 도구: 되돌리기, 전체 지우기, PNG 저장.

const context = (ref: RefObject<HTMLCanvasElement | null>) => {
  const canvas = ref.current;
  const c = canvas?.getContext("2d");
  return canvas && c ? { canvas, c } : null;
};

export function useCanvasHistory(canvasRef: RefObject<HTMLCanvasElement | null>, max: number) {
  const stack = useRef<ImageData[]>([]);
  const [canUndo, setCanUndo] = useState(false);

  // 지금 캔버스를 되돌리기 목록에 넣고, 그 이미지를 돌려줘요 (도형 미리보기에서 다시 써요).
  const snapshot = useCallback(() => {
    const ctx = context(canvasRef);
    if (!ctx) return null;
    const img = ctx.c.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
    stack.current.push(img);
    if (stack.current.length > max) stack.current.shift();
    setCanUndo(true);
    return img;
  }, [canvasRef, max]);

  const undo = useCallback(() => {
    const last = stack.current.pop();
    if (last) context(canvasRef)?.c.putImageData(last, 0, 0);
    setCanUndo(stack.current.length > 0);
  }, [canvasRef]);

  // bg 를 안 주면 투명하게 비워요 (픽셀아트는 빈 칸이 투명이라 밑그림이 비쳐요).
  const clear = useCallback(
    (bg?: string) => {
      const ctx = context(canvasRef);
      if (!ctx) return;
      snapshot();
      if (bg) {
        ctx.c.fillStyle = bg;
        ctx.c.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      } else {
        ctx.c.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      }
    },
    [canvasRef, snapshot],
  );

  // 캔버스 크기가 바뀌면 예전 스냅샷은 맞지 않아서 비워요.
  const reset = useCallback(() => {
    stack.current = [];
    setCanUndo(false);
  }, []);

  return { canUndo, snapshot, undo, clear, reset };
}

// 캔버스를 "이름-2026-12-12-16-00-00.png" 로 내려받아요. scale 을 주면 픽셀 그대로 키워서 저장해요.
// bg 를 주면 투명한 칸을 그 색으로 깔고 저장해요.
export function downloadCanvasPng(canvas: HTMLCanvasElement, name: string, scale = 1, bg?: string) {
  let src = canvas;
  if (scale !== 1 || bg) {
    src = document.createElement("canvas");
    src.width = canvas.width * scale;
    src.height = canvas.height * scale;
    const c = src.getContext("2d")!;
    c.imageSmoothingEnabled = false;
    if (bg) {
      c.fillStyle = bg;
      c.fillRect(0, 0, src.width, src.height);
    }
    c.drawImage(canvas, 0, 0, src.width, src.height);
  }
  const a = document.createElement("a");
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  a.download = `${name}-${stamp}.png`;
  a.href = src.toDataURL("image/png");
  a.click();
}

const parseHex = (hex: string): [number, number, number] => {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((ch) => ch + ch).join("") : h;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

// 페인트 버킷: (x, y) 와 이어진 비슷한 색 영역을 color 로 칠해요.
// tolerance 는 색 차이 허용치(0~255). 그림판처럼 가장자리가 부드럽게 번진 그림은 조금 크게 줘야 틈이 안 남아요.
// keyOf 를 주면 색을 그 값(예: 가장 가까운 팔레트 색 번호)으로 묶어서 같은 묶음끼리 칠해요.
// 어떤 브라우저(사파리 등)는 개인정보 보호로 캔버스에서 읽은 색을 몇 단위씩 흔들어서, 정확히 같은 색만 비교하면 몇 칸만 칠해져요.
// 칠한 칸이 있으면 true.
export function floodFill(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  tolerance = 0,
  keyOf?: (r: number, g: number, b: number, a: number) => number,
) {
  const { width: w, height: h } = c.canvas;
  x = Math.floor(x);
  y = Math.floor(y);
  if (x < 0 || y < 0 || x >= w || y >= h) return false;
  const img = c.getImageData(0, 0, w, h);
  const d = img.data;
  const start = (y * w + x) * 4;
  const [tr, tg, tb, ta] = [d[start], d[start + 1], d[start + 2], d[start + 3]];
  const [fr, fg, fb] = parseHex(color);
  let matches: (i: number) => boolean;
  if (keyOf) {
    const target = keyOf(tr, tg, tb, ta);
    if (target === keyOf(fr, fg, fb, 255)) return false;
    const keys = new Int32Array(w * h);
    for (let p = 0; p < w * h; p++) keys[p] = keyOf(d[p * 4], d[p * 4 + 1], d[p * 4 + 2], d[p * 4 + 3]);
    matches = (i: number) => keys[i >> 2] === target;
  } else {
    if (Math.abs(tr - fr) <= 2 && Math.abs(tg - fg) <= 2 && Math.abs(tb - fb) <= 2 && ta === 255) return false;
    matches = (i: number) =>
      Math.abs(d[i] - tr) <= tolerance &&
      Math.abs(d[i + 1] - tg) <= tolerance &&
      Math.abs(d[i + 2] - tb) <= tolerance &&
      Math.abs(d[i + 3] - ta) <= tolerance;
  }
  const seen = new Uint8Array(w * h);

  // 가로줄 단위로 칠해 나가는 방식 (스택에는 줄의 시작점만 넣어요).
  const stack: number[] = [x, y];
  while (stack.length) {
    const py = stack.pop()!;
    let px = stack.pop()!;
    let p = py * w + px;
    while (px > 0 && !seen[p - 1] && matches((p - 1) * 4)) { px--; p--; }
    let up = false, down = false;
    while (px < w && !seen[p] && matches(p * 4)) {
      seen[p] = 1;
      const i = p * 4;
      d[i] = fr; d[i + 1] = fg; d[i + 2] = fb; d[i + 3] = 255;
      if (py > 0) {
        const q = p - w;
        const ok = !seen[q] && matches(q * 4);
        if (ok && !up) stack.push(px, py - 1);
        up = ok;
      }
      if (py < h - 1) {
        const q = p + w;
        const ok = !seen[q] && matches(q * 4);
        if (ok && !down) stack.push(px, py + 1);
        down = ok;
      }
      px++; p++;
    }
  }
  c.putImageData(img, 0, 0);
  return true;
}
