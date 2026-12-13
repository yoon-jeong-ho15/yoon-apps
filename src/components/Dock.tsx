export type DockItem = {
  id: string;
  label: string;
  icon: string;
  open: boolean;
  onClick: () => void;
  onPrefetch?: () => void;
  // 이 기기에서 못 여는 앱이면 이유 (휴대폰의 데스크톱 전용 앱)
  unavailable?: string;
};

export default function Dock({ items }: { items: DockItem[] }) {
  return (
    <nav className="dock" aria-label="앱">
      {items.map((item) => (
        <button
          key={item.id}
          className={`dock__item ${item.open ? "is-open" : ""}`}
          onClick={item.onClick}
          onPointerEnter={item.onPrefetch}
          onFocus={item.onPrefetch}
          aria-pressed={item.open}
        >
          <span className="dock__icon" aria-hidden>
            {item.icon}
          </span>
          <span className="dock__label">{item.label}</span>
        </button>
      ))}
    </nav>
  );
}
