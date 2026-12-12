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

  const clear = useCallback(
    (bg: string) => {
      const ctx = context(canvasRef);
      if (!ctx) return;
      snapshot();
      ctx.c.fillStyle = bg;
      ctx.c.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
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
export function downloadCanvasPng(canvas: HTMLCanvasElement, name: string, scale = 1) {
  let src = canvas;
  if (scale !== 1) {
    src = document.createElement("canvas");
    src.width = canvas.width * scale;
    src.height = canvas.height * scale;
    const c = src.getContext("2d")!;
    c.imageSmoothingEnabled = false;
    c.drawImage(canvas, 0, 0, src.width, src.height);
  }
  const a = document.createElement("a");
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  a.download = `${name}-${stamp}.png`;
  a.href = src.toDataURL("image/png");
  a.click();
}
