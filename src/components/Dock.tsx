export type DockItem = {
  id: string;
  label: string;
  icon: string;
  open: boolean;
  onClick: () => void;
};

export default function Dock({ items }: { items: DockItem[] }) {
  return (
    <nav className="dock" aria-label="앱">
      {items.map((item) => (
        <button
          key={item.id}
          className={`dock__item ${item.open ? "is-open" : ""}`}
          onClick={item.onClick}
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
