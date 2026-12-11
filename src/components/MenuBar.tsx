import { useEffect, useState } from "react";
import { useAuth } from "../lib/auth";

export default function MenuBar() {
  const { user, logOut } = useAuth();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);

  const time = now.toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });
  const date = now.toLocaleDateString("ko-KR", { month: "short", day: "numeric", weekday: "short" });

  return (
    <div className="menubar">
      <div className="menubar__left">
        <span className="menubar__logo" aria-hidden>●</span>
        <strong>운동 데스크톱</strong>
      </div>
      <div className="menubar__right">
        {user && (
          <>
            <span className="menubar__user">{user.displayName ?? user.email}</span>
            <button className="menubar__btn" onClick={() => void logOut()}>
              로그아웃
            </button>
          </>
        )}
        <span className="menubar__date">{date}</span>
        <span>{time}</span>
      </div>
    </div>
  );
}
