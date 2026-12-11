import { lazy, Suspense, useCallback, useState, type ReactNode } from "react";
import { useAuth } from "./lib/auth";
import type { Video } from "./lib/youtube";
import Window, { type Rect } from "./components/Window";
import Dock from "./components/Dock";
import MenuBar from "./components/MenuBar";
import LoginScreen from "./components/LoginScreen";

// 각 앱은 독 버튼을 처음 누를 때 불러와요. 첫 화면은 바탕화면과 독만 받아요.
const loaders = {
  youtube: () => import("./components/YouTubeWindow"),
  workout: () => import("./components/WorkoutWindow"),
  paint: () => import("./components/PaintWindow"),
  pixel: () => import("./components/PixelWindow"),
  music: () => import("./components/MusicWindow"),
};
const YouTubeWindow = lazy(loaders.youtube);
const WorkoutWindow = lazy(loaders.workout);
const PaintWindow = lazy(loaders.paint);
const PixelWindow = lazy(loaders.pixel);
const MusicWindow = lazy(loaders.music);

// 마우스를 독 버튼에 올리면 미리 받아 둬요.
const prefetch = (id: keyof typeof loaders) => void loaders[id]().catch(() => {});

function AppLoading({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="app-loading" role="status">
          <span className="app-loading__bar" />
          불러오는 중…
        </div>
      }
    >
      {children}
    </Suspense>
  );
}

type WinId = "youtube" | "workout" | "paint" | "pixel" | "music";
type WinState = { open: boolean; rect: Rect };

const MENU_H = 30;
const DOCK_H = 84;
const GAP = 14;

// 기본 배치: 유튜브 왼쪽 75%, 운동기록 오른쪽 25%.
// 좁은 화면에서는 위아래로 쌓아요.
function defaultRects(): Record<WinId, Rect> {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const top = MENU_H + GAP;
  const height = Math.max(320, vh - top - DOCK_H - GAP);
  if (vw < 820) {
    const w = vw - GAP * 2;
    const ytH = Math.round(height * 0.55);
    return {
      youtube: { x: GAP, y: top, w, h: ytH },
      workout: { x: GAP, y: top + ytH + GAP, w, h: Math.max(260, height - ytH - GAP) },
      paint: { x: GAP, y: top, w, h: height },
      pixel: { x: GAP, y: top, w, h: height },
      music: { x: GAP, y: top, w, h: Math.min(height, 460) },
    };
  }
  const usable = vw - GAP * 3;
  const ytW = Math.round(usable * 0.75);
  // 그림판은 가운데에 조금 작게 띄워요.
  const pw = Math.min(900, Math.round(vw * 0.6));
  const ph = Math.min(640, Math.round(height * 0.8));
  return {
    youtube: { x: GAP, y: top, w: ytW, h: height },
    workout: { x: GAP * 2 + ytW, y: top, w: usable - ytW, h: height },
    paint: { x: Math.round((vw - pw) / 2), y: top + Math.round((height - ph) / 2), w: pw, h: ph },
    // 픽셀아트는 정사각형 판이 잘 보이게 세로에 맞춰요.
    pixel: (() => {
      const h = Math.min(760, height);
      const w = Math.min(vw - GAP * 2, Math.max(520, h - 60));
      return { x: Math.round((vw - w) / 2), y: top + Math.round((height - h) / 2), w, h };
    })(),
    // 음악 플레이어는 오른쪽 아래에 작게 띄워요.
    music: { x: vw - 320 - GAP * 2, y: Math.max(top, vh - DOCK_H - GAP - 460), w: 320, h: 460 },
  };
}

export default function App() {
  const { user, loading } = useAuth();
  const [wins, setWins] = useState<Record<WinId, WinState>>(() => {
    const r = defaultRects();
    return {
      // 처음 접속하면 빈 바탕화면이에요. 독 버튼으로 창을 열어요.
      youtube: { open: false, rect: r.youtube },
      workout: { open: false, rect: r.workout },
      paint: { open: false, rect: r.paint },
      pixel: { open: false, rect: r.pixel },
      music: { open: false, rect: r.music },
    };
  });
  const [order, setOrder] = useState<WinId[]>(["music", "pixel", "paint", "youtube", "workout"]);
  const [video, setVideo] = useState<Video | null>(null);

  const focus = useCallback((id: WinId) => {
    setOrder((o) => (o.at(-1) === id ? o : [...o.filter((x) => x !== id), id]));
  }, []);

  const openWin = (id: WinId) => {
    setWins((w) => {
      if (w[id].open) return w;
      // 닫았다 다시 열면 기본 자리로 돌아와요.
      return { ...w, [id]: { open: true, rect: defaultRects()[id] } };
    });
    focus(id);
  };

  const closeWin = (id: WinId) => {
    setWins((w) => ({ ...w, [id]: { ...w[id], open: false } }));
    // 유튜브 창을 닫으면 재생 중인 영상도 비워서, 다시 열 때 빈 창으로 시작해요.
    if (id === "youtube") setVideo(null);
  };
  const moveWin = (id: WinId, rect: Rect) => setWins((w) => ({ ...w, [id]: { ...w[id], rect } }));

  if (loading) {
    return (
      <div className="desktop">
        <MenuBar />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="desktop">
        <MenuBar />
        <LoginScreen />
      </div>
    );
  }

  const top = order.at(-1);
  const z = (id: WinId) => 10 + order.indexOf(id);

  return (
    <div className="desktop">
      <MenuBar />

      {wins.youtube.open && (
        <Window
          title="유튜브"
          rect={wins.youtube.rect}
          z={z("youtube")}
          active={top === "youtube"}
          onFocus={() => focus("youtube")}
          onClose={() => closeWin("youtube")}
          onChange={(r) => moveWin("youtube", r)}
          minW={360}
        >
          <AppLoading><YouTubeWindow current={video} onSelect={setVideo} /></AppLoading>
        </Window>
      )}

      {wins.workout.open && (
        <Window
          title="운동기록"
          rect={wins.workout.rect}
          z={z("workout")}
          active={top === "workout"}
          onFocus={() => focus("workout")}
          onClose={() => closeWin("workout")}
          onChange={(r) => moveWin("workout", r)}
          minW={260}
        >
          <AppLoading><WorkoutWindow currentVideo={video} /></AppLoading>
        </Window>
      )}

      {wins.paint.open && (
        <Window
          title="그림판"
          rect={wins.paint.rect}
          z={z("paint")}
          active={top === "paint"}
          onFocus={() => focus("paint")}
          onClose={() => closeWin("paint")}
          onChange={(r) => moveWin("paint", r)}
          minW={380}
          minH={300}
        >
          <AppLoading><PaintWindow /></AppLoading>
        </Window>
      )}

      {wins.pixel.open && (
        <Window
          title="픽셀아트"
          rect={wins.pixel.rect}
          z={z("pixel")}
          active={top === "pixel"}
          onFocus={() => focus("pixel")}
          onClose={() => closeWin("pixel")}
          onChange={(r) => moveWin("pixel", r)}
          minW={420}
          minH={420}
        >
          <AppLoading>
            <PixelWindow />
          </AppLoading>
        </Window>
      )}

      {/* 창을 닫으면 음악도 멈춰요 */}
      {wins.music.open && (
        <Window
          title="음악"
          rect={wins.music.rect}
          z={z("music")}
          active={top === "music"}
          onFocus={() => focus("music")}
          onClose={() => closeWin("music")}
          onChange={(r) => moveWin("music", r)}
          minW={260}
          minH={380}
        >
          <AppLoading>
            <MusicWindow />
          </AppLoading>
        </Window>
      )}

      <Dock
        items={[
          { id: "youtube", label: "유튜브", icon: "📺", open: wins.youtube.open, onClick: () => openWin("youtube"), onPrefetch: () => prefetch("youtube") },
          { id: "workout", label: "운동기록", icon: "💪", open: wins.workout.open, onClick: () => openWin("workout"), onPrefetch: () => prefetch("workout") },
          { id: "paint", label: "그림판", icon: "🎨", open: wins.paint.open, onClick: () => openWin("paint"), onPrefetch: () => prefetch("paint") },
          { id: "pixel", label: "픽셀아트", icon: "👾", open: wins.pixel.open, onClick: () => openWin("pixel"), onPrefetch: () => prefetch("pixel") },
          { id: "music", label: "음악", icon: "🎧", open: wins.music.open, onClick: () => openWin("music"), onPrefetch: () => prefetch("music") },
        ]}
      />
    </div>
  );
}
