import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import { auth, createGoogleProvider } from "./firebase";

// Firebase는 구글 액세스 토큰을 보관하지 않아서, 로그인 시 받은 토큰을
// 세션 동안만 저장해요. 구글 액세스 토큰은 약 1시간 유효해요.
const TOKEN_KEY = "yt_access_token";
const TOKEN_TTL_MS = 55 * 60 * 1000;

type StoredToken = { token: string; expiresAt: number; uid: string };

function loadToken(uid: string): string | null {
  try {
    const raw = sessionStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredToken;
    if (parsed.uid !== uid || parsed.expiresAt < Date.now()) return null;
    return parsed.token;
  } catch {
    return null;
  }
}

function saveToken(uid: string, token: string) {
  const value: StoredToken = { token, uid, expiresAt: Date.now() + TOKEN_TTL_MS };
  sessionStorage.setItem(TOKEN_KEY, JSON.stringify(value));
}

type AuthState = {
  user: User | null;
  loading: boolean;
  youtubeToken: string | null;
  signIn: () => Promise<void>;
  reconnectYouTube: () => Promise<void>;
  clearYouTubeToken: () => void;
  logOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [youtubeToken, setYoutubeToken] = useState<string | null>(null);

  useEffect(() => {
    return onAuthStateChanged(auth, (u) => {
      setUser(u);
      setYoutubeToken(u ? loadToken(u.uid) : null);
      setLoading(false);
    });
  }, []);

  const signIn = useCallback(async () => {
    const result = await signInWithPopup(auth, createGoogleProvider());
    const token = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
    if (token) {
      saveToken(result.user.uid, token);
      setYoutubeToken(token);
    }
  }, []);

  const clearYouTubeToken = useCallback(() => {
    sessionStorage.removeItem(TOKEN_KEY);
    setYoutubeToken(null);
  }, []);

  const logOut = useCallback(async () => {
    clearYouTubeToken();
    await signOut(auth);
  }, [clearYouTubeToken]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        youtubeToken,
        signIn,
        reconnectYouTube: signIn,
        clearYouTubeToken,
        logOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
