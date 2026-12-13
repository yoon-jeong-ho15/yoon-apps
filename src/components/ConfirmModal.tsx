import { useEffect, useId, useRef, type ReactNode } from "react";

type Props = {
  title: string;
  children: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
};

// 창 안을 살짝 덮고 가운데에 작은 창 모양으로 한 번 더 묻는 모달이에요.
// 지우는 일이라 기본 포커스는 "취소"에 두고, Esc 는 취소예요.
export default function ConfirmModal({ title, children, confirmLabel = "확인", cancelLabel = "취소", onConfirm, onCancel }: Props) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const bodyId = useId();

  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  return (
    <div
      className="modal"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <div className="modal__box" role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={bodyId}>
        <header className="modal__bar">
          <span className="window__stripes" aria-hidden />
          <h3 id={titleId} className="window__title">{title}</h3>
          <span className="window__stripes" aria-hidden />
        </header>
        <div className="modal__body">
          <span className="modal__icon" aria-hidden>!</span>
          <div id={bodyId} className="modal__text">{children}</div>
        </div>
        <div className="modal__actions">
          <button ref={cancelRef} className="btn" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button className="btn btn--primary" onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
