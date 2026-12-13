import { useEffect, useRef, useState } from "react";
import type { DockItem } from "./Dock";
import { useAuth } from "../lib/auth";
import { useSignIn } from "./RequireLogin";
import RainPlayer from "./RainPlayer";

// 휴대폰에서 독 대신 쓰는 앱 목록: 메뉴 바 왼쪽 버튼을 누르면 아래로 펼쳐져요.
function AppMenu({ apps }: { apps: DockItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // 목록 바깥을 누르거나 Esc 를 누르면 닫혀요.
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  return (
    <div className="appmenu" ref={ref}>
      <button
        className={`menubar__btn appmenu__toggle ${open ? "is-open" : ""}`}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="appmenu-list"
      >
        <span className="appmenu__caret" aria-hidden>▾</span> 앱
      </button>
      <nav id="appmenu-list" className={`appmenu__list ${open ? "is-open" : ""}`} aria-label="앱" inert={!open}>
        {apps.map((item) =>
          item.unavailable ? (
            <div key={item.id} className="appmenu__item is-unavailable" aria-disabled="true">
              <span className="appmenu__icon" aria-hidden>{item.icon}</span>
              <span className="appmenu__label">{item.label}</span>
              <span className="appmenu__note">{item.unavailable}</span>
            </div>
          ) : (
            <button
              key={item.id}
              className={`appmenu__item ${item.open ? "is-open" : ""}`}
              onClick={() => {
                item.onClick();
                setOpen(false);
              }}
              onFocus={item.onPrefetch}
              onPointerEnter={item.onPrefetch}
            >
              <span className="appmenu__icon" aria-hidden>{item.icon}</span>
              <span className="appmenu__label">{item.label}</span>
              {item.open && <span className="appmenu__dot" aria-label="열림" />}
            </button>
          ),
        )}
      </nav>
    </div>
  );
}

// apps 를 주면(휴대폰) 왼쪽에 앱 목록 버튼이 생겨요.
export default function MenuBar({ apps }: { apps?: DockItem[] }) {
  const { user, loading, logOut } = useAuth();
  const signIn = useSignIn();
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
        {apps && <AppMenu apps={apps} />}
      </div>
      <div className="menubar__right">
        <RainPlayer />
        {user && (
          <>
            <span className="menubar__user">{user.displayName ?? user.email}</span>
            <button className="menubar__btn" onClick={() => void logOut()}>
              로그아웃
            </button>
          </>
        )}
        {!user && !loading && (
          <button className="menubar__btn" onClick={() => void signIn.run()} disabled={signIn.busy}>
            {signIn.busy ? "로그인 중…" : "로그인"}
          </button>
        )}
        <span className="menubar__date">{date}</span>
        <span>{time}</span>
      </div>
    </div>
  );
}
