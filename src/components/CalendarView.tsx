import { useEffect, useState } from "react";
import { todayKey } from "../lib/date";
import { watchMonth, type DaySummary } from "../lib/workouts";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

type Props = {
  uid: string;
  selected: string;
  onPick: (date: string) => void;
};

export default function CalendarView({ uid, selected, onPick }: Props) {
  const today = todayKey();
  const [sy, sm] = selected.split("-").map(Number);
  const [year, setYear] = useState(sy);
  const [month, setMonth] = useState(sm); // 1-12
  const [days, setDays] = useState<Record<string, DaySummary>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    return watchMonth(uid, year, month, setDays, (e) => {
      console.error(e);
      setError("달력 기록을 불러오지 못했어요.");
    });
  }, [uid, year, month]);

  const now = new Date();
  const isCurrentMonth = year === now.getFullYear() && month === now.getMonth() + 1;

  const shift = (delta: number) => {
    const d = new Date(year, month - 1 + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth() + 1);
  };

  const firstWeekday = new Date(year, month - 1, 1).getDay();
  const daysInMonth = new Date(year, month, 0).getDate();
  const cells: (string | null)[] = [
    ...Array<null>(firstWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => todayKey(new Date(year, month - 1, i + 1))),
  ];
  while (cells.length % 7) cells.push(null);

  const summaries = Object.values(days).filter((d) => d.sets > 0 || d.count > 0);
  const monthSets = summaries.reduce((s, d) => s + d.sets, 0);

  return (
    <div className="cal">
      <div className="cal__head">
        <button className="btn btn--icon" onClick={() => shift(-1)} aria-label="이전 달">
          ◀
        </button>
        <span className="cal__title">
          {year}년 {month}월
        </span>
        <button className="btn btn--icon" onClick={() => shift(1)} disabled={isCurrentMonth} aria-label="다음 달">
          ▶
        </button>
      </div>

      <div className="cal__grid" role="grid">
        {WEEKDAYS.map((w, i) => (
          <span key={w} className={`cal__wd ${i === 0 ? "is-sun" : ""}`}>
            {w}
          </span>
        ))}
        {cells.map((key, i) => {
          if (!key) return <span key={`e${i}`} />;
          const info = days[key];
          const future = key > today;
          const dayNum = Number(key.slice(8));
          return (
            <button
              key={key}
              className={[
                "cal__day",
                key === today && "is-today",
                key === selected && "is-selected",
                info && "has-record",
              ]
                .filter(Boolean)
                .join(" ")}
              disabled={future}
              onClick={() => onPick(key)}
              aria-label={`${month}월 ${dayNum}일${info ? `, ${info.sets}세트` : ""}`}
            >
              <span className="cal__num">{dayNum}</span>
              {info && <span className="cal__mark">{info.sets}</span>}
            </button>
          );
        })}
      </div>

      {error && <p className="error">{error}</p>}
      <p className="cal__summary">
        이번 달 <strong>{summaries.length}</strong>일 운동 · <strong>{monthSets}</strong>세트
      </p>
      <button className="btn" onClick={() => onPick(today)}>
        오늘로 가기
      </button>
    </div>
  );
}
