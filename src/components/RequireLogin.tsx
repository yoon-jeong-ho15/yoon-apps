import { useState, type ReactNode } from "react";
import { useAuth } from "../lib/auth";

// 로그인이 필요한 앱(유튜브 검색, 운동기록)만 이걸로 감싸요.
// 로그인 안 한 상태면 창 안에 로그인 안내를 보여 주고, 다른 앱은 그대로 쓸 수 있어요.
export default function RequireLogin({ why, children }: { why: string; children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="app-loading" role="status">확인 중…</div>;
  if (user) return <>{children}</>;
  return <LoginPrompt why={why} />;
}

export function useSignIn() {
  const { signIn } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async () => {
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

  return { run, busy, error };
}

function LoginPrompt({ why }: { why: string }) {
  const { run, busy, error } = useSignIn();
  return (
    <div className="login-prompt">
      <div className="login-prompt__mark" aria-hidden>🔒</div>
      <p>{why}</p>
      <button className="btn btn--primary" onClick={() => void run()} disabled={busy}>
        {busy ? "로그인 중…" : "Google로 로그인"}
      </button>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
