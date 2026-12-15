import { useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import type { Builder } from "./blocks";
import type { Tool } from "./blocksModel";

type CanvasPointer = ReactPointerEvent<HTMLCanvasElement>;

// 이만큼(px) 넘게 움직이면 누르기가 아니라 끌기예요.
const DRAG_PX = 6;

// 화면 위치 → -1~1 (위가 +1)
function ndc(e: CanvasPointer) {
  const r = e.currentTarget.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -(((e.clientY - r.top) / r.height) * 2 - 1) };
}

// 블록 조립 판의 마우스 조작.
// 휠 끌기 = 돌려보기, 우클릭 끌기 = 화면 옮기기 (OrbitControls 가 해요).
// 거의 안 움직이고 떼면: 왼쪽 = 지금 도구, 오른쪽 = 빼기, 휠 = 블록 돌리기(onRotate).
// 선택 도구에서는 누르는 순간 블록을 고르고, 고른 블록을 끌면 옮겨요.
export function useBlocksPointer(builder: RefObject<Builder | null>, tool: Tool, onRotate: () => void) {
  // 누른 버튼. armed: 선택 도구에서 고른 블록을 끌 준비가 됨. moved: 끌기로 바뀜.
  const press = useRef<{ id: number; x: number; y: number; button: number; armed: boolean; moved: boolean } | null>(null);

  const onPointerDown = (e: CanvasPointer) => {
    if (e.button === 1) e.preventDefault(); // 자동 스크롤 아이콘 막기
    const { x, y } = ndc(e);
    const armed = tool === "select" && e.button === 0 && !!builder.current?.selectDown(x, y, e.shiftKey);
    press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, button: e.button, armed, moved: false };
  };

  const onPointerMove = (e: CanvasPointer) => {
    const at = ndc(e);
    const p = press.current;
    if (p && p.id === e.pointerId) {
      if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) > DRAG_PX) p.moved = true;
      if (p.armed && p.moved) builder.current?.dragMove(at.x, at.y);
    }
    builder.current?.aim(at);
  };

  const onPointerUp = (e: CanvasPointer) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    press.current = null;
    if (p.armed) return builder.current?.dragEnd();
    if (p.moved) return;
    if (p.button === 1) return onRotate();
    if (tool === "select" && p.button === 0) return; // 고르기는 누를 때 이미 했어요
    if (p.button !== 0 && p.button !== 2) return;
    const { x, y } = ndc(e);
    builder.current?.act(x, y, p.button);
  };

  const onPointerCancel = (e: CanvasPointer) => {
    if (press.current?.id !== e.pointerId) return;
    if (press.current.armed) builder.current?.dragEnd(false);
    press.current = null;
  };

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onPointerLeave: () => builder.current?.aim(null),
    onContextMenu: (e: ReactMouseEvent) => e.preventDefault(),
    onMouseDown: (e: ReactMouseEvent) => e.button === 1 && e.preventDefault(),
  };
}
