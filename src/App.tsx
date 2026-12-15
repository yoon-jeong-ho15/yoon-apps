import { lazy, Suspense, useCallback, useEffect, useState, type ComponentType, type ReactNode } from "react";
import type { Video } from "./lib/youtube";
import Window, { MENU_H, type Rect } from "./components/Window";
import Dock from "./components/Dock";
import MenuBar from "./components/MenuBar";
import RequireLogin from "./components/RequireLogin";
import WeatherArt from "./components/WeatherArt";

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

const DOCK_H = 84;
const GAP = 14;

// 휴대폰 화면(600px 이하)에서는 독 대신 메뉴 바의 앱 목록을 써요.
const MOBILE_QUERY = "(max-width: 600px)";
const isMobile = () => window.matchMedia(MOBILE_QUERY).matches;

function useIsMobile() {
  const [mobile, setMobile] = useState(isMobile);
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY);
    const on = () => setMobile(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return mobile;
}

// 기본 배치를 계산할 때 쓰는 화면 정보
type Screen = { vw: number; top: number; height: number; narrow: boolean; usable: number; ytW: number };

function screen(): Screen {
  const vw = window.innerWidth;
  const top = MENU_H + GAP;
  // 휴대폰에서는 독이 없어서 아래쪽까지 써요.
  const bottom = isMobile() ? 0 : DOCK_H;
  const height = Math.max(320, window.innerHeight - top - bottom - GAP);
  const usable = vw - GAP * 3;
  return { vw, top, height, narrow: vw < 820, usable, ytW: Math.round(usable * 0.75) };
}

// 가운데에 띄우는 창
const centered = (s: Screen, w: number, h: number): Rect => ({
  x: Math.round((s.vw - w) / 2),
  y: s.top + Math.round((s.height - h) / 2),
  w,
  h,
});

// 각 앱은 독 버튼을 처음 누를 때 불러와요. 첫 화면은 바탕화면과 독만 받아요.
// load 는 미리 받기(prefetch)에, C 는 창 안에 그릴 때 써요.
function lazyApp<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  return { load, C: lazy(load) };
}
const youtube = lazyApp(() => import("./components/YouTubeWindow"));
const workout = lazyApp(() => import("./components/WorkoutWindow"));
const paint = lazyApp(() => import("./components/PaintWindow"));
const pixel = lazyApp(() => import("./components/PixelWindow"));
const bricks = lazyApp(() => import("./components/BrickWindow"));
const blocks = lazyApp(() => import("./components/BlocksWindow"));

// 유튜브 창과 운동기록 창이 같이 쓰는 값 (보고 있는 영상)
type Shared = { video: Video | null; setVideo: (v: Video | null) => void };

type AppDef = {
  id: string;
  title: string;
  icon: string;
  load: () => Promise<unknown>;
  // active: 맨 앞 창인지 (게임은 뒤로 가면 멈춰요)
  render: (shared: Shared, active: boolean) => ReactNode;
  rect: (s: Screen) => Rect;
  minW: number;
  minH?: number;
  // 로그인이 필요한 앱이면 안내 문구
  login?: string;
  // 데스크톱 전용 앱 (휴대폰 앱 목록에 안 보여요)
  desktopOnly?: boolean;
};

// 새 앱은 여기에 한 항목만 추가하면 독, 창, 기본 위치가 다 생겨요.
// (독 버튼 순서도 이 순서예요.)
const APPS = [
  {
    id: "youtube",
    title: "유튜브",
    icon: "📺",
    load: youtube.load,
    render: ({ video, setVideo }) => <youtube.C current={video} onSelect={setVideo} />,
    // 기본 배치: 유튜브 왼쪽 75%, 운동기록 오른쪽 25%. 좁은 화면에서는 위아래로 쌓아요.
    rect: (s) =>
      s.narrow
        ? { x: GAP, y: s.top, w: s.vw - GAP * 2, h: Math.round(s.height * 0.55) }
        : { x: GAP, y: s.top, w: s.ytW, h: s.height },
    minW: 360,
    login: "유튜브 검색은 로그인하면 쓸 수 있어요.",
    desktopOnly: true,
  },
  {
    id: "workout",
    title: "운동기록",
    icon: "💪",
    load: workout.load,
    render: ({ video }) => <workout.C currentVideo={video} />,
    rect: (s) => {
      if (!s.narrow) return { x: GAP * 2 + s.ytW, y: s.top, w: s.usable - s.ytW, h: s.height };
      const ytH = Math.round(s.height * 0.55);
      return { x: GAP, y: s.top + ytH + GAP, w: s.vw - GAP * 2, h: Math.max(260, s.height - ytH - GAP) };
    },
    minW: 260,
    login: "운동기록은 계정에 저장돼서 로그인이 필요해요.",
    desktopOnly: true,
  },
  {
    id: "paint",
    title: "그림판",
    icon: "🎨",
    load: paint.load,
    render: () => <paint.C />,
    // 그림판은 가운데에 조금 작게 띄워요.
    rect: (s) =>
      s.narrow
        ? { x: GAP, y: s.top, w: s.vw - GAP * 2, h: s.height }
        : centered(s, Math.min(900, Math.round(s.vw * 0.6)), Math.min(640, Math.round(s.height * 0.8))),
    minW: 380,
    minH: 300,
  },
  {
    id: "pixel",
    title: "픽셀아트",
    icon: "👾",
    load: pixel.load,
    render: () => <pixel.C />,
    // 픽셀아트는 정사각형 판이 잘 보이게 세로에 맞춰요.
    rect: (s) => {
      if (s.narrow) return { x: GAP, y: s.top, w: s.vw - GAP * 2, h: s.height };
      const h = Math.min(760, s.height);
      return centered(s, Math.min(s.vw - GAP * 2, Math.max(520, h - 60)), h);
    },
    minW: 420,
    minH: 420,
  },
  {
    id: "bricks",
    title: "벽돌깨기",
    icon: "🧱",
    load: bricks.load,
    render: (_shared, active) => <bricks.C active={active} />,
    // 세로로 긴 3:5 판이 잘 보이게, 휴대폰에선 화면 전체를, 데스크탑에선 세로로 긴 창을 가운데에 띄워요.
    rect: (s) => {
      if (s.narrow) return { x: GAP, y: s.top, w: s.vw - GAP * 2, h: s.height };
      const h = Math.min(820, s.height);
      return centered(s, Math.min(s.vw - GAP * 2, Math.max(400, Math.round((h - 110) * (3 / 5)) + 22)), h);
    },
    minW: 300,
    minH: 420,
  },
  {
    id: "blocks",
    title: "블록 조립",
    icon: "🏗️",
    load: blocks.load,
    render: (_shared, active) => <blocks.C active={active} />,
    // 3D 바닥판이 잘 보이게 가운데에 크게 띄워요. 좁은 창(태블릿)에선 화면 전체.
    rect: (s) =>
      s.narrow
        ? { x: GAP, y: s.top, w: s.vw - GAP * 2, h: s.height }
        : centered(s, Math.min(1100, Math.round(s.vw * 0.7)), Math.min(780, Math.round(s.height * 0.92))),
    minW: 420,
    minH: 400,
    desktopOnly: true,
  },
] as const satisfies readonly AppDef[];

type WinId = (typeof APPS)[number]["id"];
type WinState = { open: boolean; rect: Rect };

// 마우스를 독 버튼에 올리면 미리 받아 둬요.
const prefetch = (app: AppDef) => void app.load().catch(() => {});

const defaultRect = (id: WinId) => APPS.find((a) => a.id === id)!.rect(screen());

export default function App() {
  // 처음 접속하면 빈 바탕화면이에요. 독 버튼으로 창을 열어요.
  const [wins, setWins] = useState(() => {
    const s = screen();
    return Object.fromEntries(APPS.map((a) => [a.id, { open: false, rect: a.rect(s) }])) as Record<WinId, WinState>;
  });
  const [order, setOrder] = useState<WinId[]>(() => APPS.map((a) => a.id));
  const [video, setVideo] = useState<Video | null>(null);

  const focus = useCallback((id: WinId) => {
    setOrder((o) => (o.at(-1) === id ? o : [...o.filter((x) => x !== id), id]));
  }, []);

  const openWin = (id: WinId) => {
    setWins((w) => {
      if (w[id].open) return w;
      // 닫았다 다시 열면 기본 자리로 돌아와요.
      return { ...w, [id]: { open: true, rect: defaultRect(id) } };
    });
    focus(id);
  };

  const closeWin = (id: WinId) => {
    setWins((w) => ({ ...w, [id]: { ...w[id], open: false } }));
    // 유튜브 창을 닫으면 재생 중인 영상도 비워서, 다시 열 때 빈 창으로 시작해요.
    if (id === "youtube") setVideo(null);
  };
  const moveWin = (id: WinId, rect: Rect) => setWins((w) => ({ ...w, [id]: { ...w[id], rect } }));

  const top = order.at(-1);
  const shared: Shared = { video, setVideo };
  const mobile = useIsMobile();

  // 독 버튼과 휴대폰 앱 목록이 같이 써요.
  // 휴대폰에서 데스크톱 전용 앱은 목록에 보이지만 열 수 없고 안내 문구가 붙어요.
  const items = APPS.map((app: AppDef & { id: WinId }) => {
    const blocked = mobile && !!app.desktopOnly;
    return {
      id: app.id,
      label: app.title,
      icon: app.icon,
      open: wins[app.id].open,
      onClick: () => openWin(app.id),
      onPrefetch: blocked ? undefined : () => prefetch(app),
      unavailable: blocked ? "데스크톱에서만 사용 가능" : undefined,
    };
  });

  return (
    <div className="desktop">
      <MenuBar apps={mobile ? items : undefined} />
      <WeatherArt />

      {APPS.map((app: AppDef & { id: WinId }) => {
        const win = wins[app.id];
        if (!win.open || (mobile && app.desktopOnly)) return null;
        const body = <AppLoading>{app.render(shared, top === app.id)}</AppLoading>;
        return (
          <Window
            key={app.id}
            title={app.title}
            rect={win.rect}
            z={10 + order.indexOf(app.id)}
            active={top === app.id}
            onFocus={() => focus(app.id)}
            onClose={() => closeWin(app.id)}
            onChange={(r) => moveWin(app.id, r)}
            minW={app.minW}
            minH={app.minH}
          >
            {app.login ? <RequireLogin why={app.login}>{body}</RequireLogin> : body}
          </Window>
        );
      })}

      {!mobile && <Dock items={items} />}
    </div>
  );
}
