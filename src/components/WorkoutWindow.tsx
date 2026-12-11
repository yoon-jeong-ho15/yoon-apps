import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useAuth } from "../lib/auth";
import {
  attachVideo,
  changeSets,
  createWorkout,
  removeWorkout,
  todayKey,
  watchWorkouts,
  type Workout,
} from "../lib/workouts";
import type { Video } from "../lib/youtube";
import CalendarView from "./CalendarView";

function formatDate(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("ko-KR", {
    month: "long",
    day: "numeric",
    weekday: "short",
  });
}

export default function WorkoutWindow({ currentVideo }: { currentVideo: Video | null }) {
  const { user } = useAuth();
  const uid = user!.uid;
  const today = todayKey();
  const [date, setDate] = useState(today);
  const [view, setView] = useState<"day" | "calendar">("day");
  const [items, setItems] = useState<Workout[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [reps, setReps] = useState("12");
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const isToday = date === today;

  useEffect(() => {
    setError(null);
    return watchWorkouts(uid, date, setItems, (e) => {
      console.error(e);
      setError("기록을 불러오지 못했어요. Firestore 보안 규칙을 확인해 주세요.");
    });
  }, [uid, date]);

  const active = useMemo(
    () => items.find((w) => w.id === activeId) ?? items.at(-1) ?? null,
    [items, activeId],
  );

  const pickDate = (d: string) => {
    setDate(d);
    setActiveId(null);
    setPendingDelete(null);
    setView("day");
  };

  const totalReps = items.reduce((sum, w) => sum + w.reps * w.sets, 0);
  const totalSets = items.reduce((sum, w) => sum + w.sets, 0);

  const fail = (e: unknown) => {
    console.error(e);
    setError("저장하지 못했어요. 잠시 후 다시 시도해 주세요.");
  };

  const onAdd = async (e: FormEvent) => {
    e.preventDefault();
    const exercise = name.trim();
    const r = Number(reps);
    if (!exercise || !Number.isInteger(r) || r <= 0) return;
    try {
      // 보던 영상은 오늘 기록에만 붙여요.
      const id = await createWorkout(uid, date, exercise, r, isToday ? currentVideo : null);
      setActiveId(id);
      setName("");
    } catch (err) {
      fail(err);
    }
  };

  const plus = (w: Workout) => {
    changeSets(uid, w.id, 1).catch(fail);
    if (isToday && !w.videoId && currentVideo) attachVideo(uid, w.id, currentVideo).catch(fail);
  };

  const minus = (w: Workout) => {
    if (w.sets > 0) changeSets(uid, w.id, -1).catch(fail);
  };

  const onDelete = (w: Workout) => {
    if (pendingDelete !== w.id) {
      setPendingDelete(w.id);
      return;
    }
    setPendingDelete(null);
    removeWorkout(uid, w.id).catch(fail);
  };

  if (view === "calendar") {
    return (
      <div className="wo">
        <CalendarView uid={uid} selected={date} onPick={pickDate} />
      </div>
    );
  }

  return (
    <div className="wo">
      <div className="wo__date">
        <button className="btn btn--icon" onClick={() => setView("calendar")} aria-label="달력 보기">
          ◀ 달력
        </button>
        <span>{isToday ? `오늘 · ${formatDate(date)}` : formatDate(date)}</span>
        {isToday ? (
          <span className="wo__date-spacer" />
        ) : (
          <button className="btn btn--icon" onClick={() => pickDate(today)}>
            오늘
          </button>
        )}
      </div>

      {!isToday && <p className="wo__past">지난 날짜에 기록하고 있어요.</p>}

      <form className="wo__form" onSubmit={onAdd}>
        <input
          className="input"
          placeholder="운동 이름 (예: 스쿼트)"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={40}
        />
        <div className="wo__form-row">
          <label className="wo__reps">
            <input
              className="input"
              type="number"
              min={1}
              max={999}
              value={reps}
              onChange={(e) => setReps(e.target.value)}
            />
            <span>회 / 세트</span>
          </label>
          <button className="btn" type="submit" disabled={!name.trim()}>
            추가
          </button>
        </div>
      </form>

      {active && (
        <section className="counter" aria-label={`${active.exercise} 카운터`}>
          <header className="counter__head">
            <span className="counter__name">{active.exercise}</span>
            <span className="counter__chip">세트당 {active.reps}회</span>
          </header>

          <div className="counter__screen">
            <div className="counter__readout">
              <span key={active.sets} className="counter__sets">
                {String(active.sets).padStart(2, "0")}
              </span>
              <span className="counter__unit">SETS</span>
            </div>
            <div className="counter__stats">
              <span>총</span>
              <strong>{active.reps * active.sets}</strong>
              <span>회</span>
            </div>
          </div>

          <ol className="counter__pips" aria-hidden>
            {Array.from({ length: Math.max(5, Math.ceil((active.sets + 1) / 5) * 5) }, (_, i) => (
              <li key={i} className={i < active.sets ? "is-done" : i === active.sets ? "is-next" : ""} />
            ))}
          </ol>

          <button className="counter__plus" onClick={() => plus(active)}>
            <span className="counter__plus-inner">
              <span className="counter__plus-label">+1 세트</span>
              <span className="counter__plus-hint">{active.sets + 1}세트째 끝나면 눌러요</span>
            </span>
          </button>

          <button className="counter__minus" onClick={() => minus(active)} disabled={active.sets === 0}>
            ↶ 한 세트 취소
          </button>
        </section>
      )}

      {error && <p className="error">{error}</p>}

      <div className="wo__list-head">
        <span>{isToday ? "오늘 기록" : "이 날 기록"}</span>
        <span>
          {totalSets}세트 · {totalReps}회
        </span>
      </div>
      {items.length === 0 ? (
        <p className="empty">
          {isToday ? "운동 이름과 횟수를 넣고 추가해 보세요." : "이 날은 기록이 없어요. 위에서 추가할 수 있어요."}
        </p>
      ) : (
        <ul className="wo__list">
          {items.map((w) => (
            <li key={w.id} className={active?.id === w.id ? "is-active" : ""}>
              <button
                className="wo__item"
                onClick={() => setActiveId(w.id)}
              >
                <span className="wo__item-name">{w.exercise}</span>
                <span className="wo__item-count">
                  {w.reps}회 × {w.sets}세트
                </span>
                {w.videoTitle && <span className="wo__item-video">▶ {w.videoTitle}</span>}
              </button>
              <button
                className={`wo__delete ${pendingDelete === w.id ? "is-confirm" : ""}`}
                onClick={() => onDelete(w)}
                onBlur={() => setPendingDelete(null)}
                aria-label={`${w.exercise} 삭제`}
              >
                {pendingDelete === w.id ? "삭제?" : "×"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
