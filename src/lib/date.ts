// 날짜는 "YYYY-MM-DD" 문자열(사용자 현지 날짜)로 다뤄요. Firestore 의 date 필드도 이 형식이에요.

export function todayKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// "12월 12일 (토)" 처럼 보여 줘요.
export function formatDate(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("ko-KR", {
    month: "long",
    day: "numeric",
    weekday: "short",
  });
}

// 한 달의 첫날과 마지막 날 (문자열 비교용이라 31일로 둬도 괜찮아요)
export function monthRange(year: number, month: number) {
  const mm = String(month).padStart(2, "0");
  return { from: `${year}-${mm}-01`, to: `${year}-${mm}-31` };
}
