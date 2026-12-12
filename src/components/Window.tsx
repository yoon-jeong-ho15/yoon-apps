import { useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

export type Rect = { x: number; y: number; w: number; h: number };

type Props = {
  title: string;
  rect: Rect;
  z: number;
  active: boolean;
  onFocus: () => void;
  onClose: () => void;
  onChange: (rect: Rect) => void;
  children: ReactNode;
  minW?: number;
  minH?: number;
};

// 위쪽 메뉴바 높이 (styles.css 의 .menubar 와 맞춰요). 창은 이 아래로만 움직여요.
export const MENU_H = 30;

export default function Window({
  title,
  rect,
  z,
  active,
  onFocus,
  onClose,
  onChange,
  children,
  minW = 260,
  minH = 220,
}: Props) {
  const start = useRef<{ px: number; py: number; rect: Rect } | null>(null);

  const begin = (e: ReactPointerEvent, mode: "move" | "resize") => {
    if (e.button !== 0) return;
    e.preventDefault();
    onFocus();
    start.current = { px: e.clientX, py: e.clientY, rect };
    document.body.classList.add("is-dragging");
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);

    const move = (ev: PointerEvent) => {
      const s = start.current;
      if (!s) return;
      const dx = ev.clientX - s.px;
      const dy = ev.clientY - s.py;
      if (mode === "move") {
        const maxX = window.innerWidth - 80;
        const maxY = window.innerHeight - 60;
        onChange({
          ...s.rect,
          x: Math.min(Math.max(s.rect.x + dx, -s.rect.w + 80), maxX),
          y: Math.min(Math.max(s.rect.y + dy, MENU_H), maxY),
        });
      } else {
        onChange({
          ...s.rect,
          w: Math.max(minW, s.rect.w + dx),
          h: Math.max(minH, s.rect.h + dy),
        });
      }
    };
    const end = () => {
      start.current = null;
      document.body.classList.remove("is-dragging");
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", end);
      target.removeEventListener("pointercancel", end);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", end);
    target.addEventListener("pointercancel", end);
  };

  return (
    <section
      className={`window ${active ? "is-active" : ""}`}
      style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h, zIndex: z }}
      onPointerDown={onFocus}
      aria-label={title}
    >
      <header className="window__bar" onPointerDown={(e) => begin(e, "move")}>
        <button
          className="window__close"
          aria-label={`${title} 닫기`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onClose}
        />
        <span className="window__stripes" aria-hidden />
        <h2 className="window__title">{title}</h2>
        <span className="window__stripes" aria-hidden />
      </header>
      <div className="window__body">{children}</div>
      <div
        className="window__resize"
        aria-hidden
        onPointerDown={(e) => {
          e.stopPropagation();
          begin(e, "resize");
        }}
      />
    </section>
  );
}
