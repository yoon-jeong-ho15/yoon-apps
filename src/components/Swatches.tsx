// 색 견본 버튼 묶음. 그림판과 픽셀아트가 같이 써요.
type Props = {
  colors: readonly string[];
  selected: string | null;
  onPick: (color: string) => void;
  className?: string;
};

export default function Swatches({ colors, selected, onPick, className = "" }: Props) {
  return (
    <div className={`swatches ${className}`} role="radiogroup" aria-label="색">
      {colors.map((c) => (
        <button
          key={c}
          role="radio"
          aria-checked={selected === c}
          aria-label={`색 ${c}`}
          className={`swatch ${selected === c ? "is-on" : ""}`}
          style={{ background: c }}
          onClick={() => onPick(c)}
        />
      ))}
    </div>
  );
}
