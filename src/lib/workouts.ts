import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  increment,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  type Timestamp,
} from "firebase/firestore";
import { db } from "./firebase";
import type { Video } from "./youtube";

export type Workout = {
  id: string;
  date: string; // YYYY-MM-DD (사용자 현지 날짜)
  exercise: string;
  reps: number; // 한 세트당 횟수
  sets: number;
  videoId: string | null;
  videoTitle: string | null;
  createdAt: Timestamp | null;
};

export function todayKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

const workoutsCol = (uid: string) => collection(db, "users", uid, "workouts");

export function watchWorkouts(
  uid: string,
  date: string,
  onChange: (items: Workout[]) => void,
  onError: (e: Error) => void,
) {
  // 단일 조건만 써서 복합 색인 없이 동작하고, 정렬은 클라이언트에서 해요.
  const q = query(workoutsCol(uid), where("date", "==", date));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Workout);
      items.sort((a, b) => (a.createdAt?.toMillis() ?? Infinity) - (b.createdAt?.toMillis() ?? Infinity));
      onChange(items);
    },
    onError,
  );
}

export type DaySummary = { count: number; sets: number; reps: number };

// 한 달치 기록을 날짜별로 묶어서 달력에 표시해요. date 필드 하나에만 범위 조건을 써서 색인이 필요 없어요.
export function watchMonth(
  uid: string,
  year: number,
  month: number, // 1-12
  onChange: (days: Record<string, DaySummary>) => void,
  onError: (e: Error) => void,
) {
  const mm = String(month).padStart(2, "0");
  const q = query(
    workoutsCol(uid),
    where("date", ">=", `${year}-${mm}-01`),
    where("date", "<=", `${year}-${mm}-31`),
  );
  return onSnapshot(
    q,
    (snap) => {
      const days: Record<string, DaySummary> = {};
      snap.docs.forEach((d) => {
        const w = d.data() as Workout;
        const day = (days[w.date] ??= { count: 0, sets: 0, reps: 0 });
        day.count += 1;
        day.sets += w.sets;
        day.reps += w.reps * w.sets;
      });
      onChange(days);
    },
    onError,
  );
}

export async function createWorkout(
  uid: string,
  date: string,
  exercise: string,
  reps: number,
  video: Video | null,
) {
  const ref = await addDoc(workoutsCol(uid), {
    date,
    exercise,
    reps,
    sets: 0,
    videoId: video?.id ?? null,
    videoTitle: video?.title ?? null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export function changeSets(uid: string, id: string, delta: 1 | -1) {
  return updateDoc(doc(db, "users", uid, "workouts", id), {
    sets: increment(delta),
    updatedAt: serverTimestamp(),
  });
}

export function attachVideo(uid: string, id: string, video: Video) {
  return updateDoc(doc(db, "users", uid, "workouts", id), {
    videoId: video.id,
    videoTitle: video.title,
    updatedAt: serverTimestamp(),
  });
}

export function removeWorkout(uid: string, id: string) {
  return deleteDoc(doc(db, "users", uid, "workouts", id));
}
