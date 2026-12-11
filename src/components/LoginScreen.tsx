import { useState } from "react";
import { useAuth } from "../lib/auth";

export default function LoginScreen() {
  const { signIn } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onClick = async () => {
    setError(null);
    setBusy(true);
    try {
      await signIn();
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code !== "auth/popup-closed-by-user" && code !== "auth/cancelled-popup-request") {
        setError("로그인하지 못했어요. 잠시 후 다시 시도해 주세요.");
        console.error(e);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <section className="window is-active login__window">
        <header className="window__bar">
          <span className="window__stripes" aria-hidden />
          <h2 className="window__title">환영해요</h2>
          <span className="window__stripes" aria-hidden />
        </header>
        <div className="window__body login__body">
          <div className="login__mark" aria-hidden>🏋️</div>
          <h1>유튜브 보면서 운동하기</h1>
          <p>구글 계정으로 로그인하면 유튜브 영상을 검색하고, 세트 기록이 계정에 저장돼요.</p>
          <button className="btn btn--primary btn--lg" onClick={onClick} disabled={busy}>
            {busy ? "로그인 중…" : "Google로 로그인"}
          </button>
          {error && <p className="error">{error}</p>}
        </div>
      </section>
    </div>
  );
}
