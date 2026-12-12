import { useEffect, useState } from "react";
import type { WeatherKind } from "../../api/weather";

export type { WeatherKind };

export type Weather = {
  kind: WeatherKind;
  isDay: boolean;
  temp: number | null;
  city: string | null;
};

const KINDS: WeatherKind[] = ["clear", "partly", "cloudy", "fog", "rain", "snow", "thunder"];
const REFRESH_MS = 30 * 60 * 1000;

export const KIND_LABEL: Record<WeatherKind, string> = {
  clear: "맑음",
  partly: "구름 조금",
  cloudy: "흐림",
  fog: "안개",
  rain: "비",
  snow: "눈",
  thunder: "뇌우",
};

// 날씨를 못 받으면(로컬 실행, 오류) 시계로 낮/밤만 맞춘 맑은 하늘을 보여줘요.
function fallback(): Weather {
  const h = new Date().getHours();
  return { kind: "clear", isDay: h >= 6 && h < 18, temp: null, city: null };
}

// 미리보기용: 주소에 ?weather=rain&night=1 을 붙이면 그 날씨로 고정돼요.
function override(): Weather | null {
  const q = new URLSearchParams(window.location.search);
  const kind = q.get("weather") as WeatherKind | null;
  if (!kind || !KINDS.includes(kind)) return null;
  return { kind, isDay: q.get("night") !== "1", temp: null, city: null };
}

async function fetchWeather(): Promise<Weather> {
  const res = await fetch("/api/weather");
  const body = (await res.json().catch(() => null)) as
    | { kind?: WeatherKind; isDay?: boolean; temp?: number | null; city?: string }
    | null;
  if (!res.ok || !body?.kind || !KINDS.includes(body.kind)) throw new Error("weather unavailable");
  return { kind: body.kind, isDay: body.isDay !== false, temp: body.temp ?? null, city: body.city ?? null };
}

// 접속한 곳의 날씨. 30분마다 새로 받아요.
export function useWeather(): Weather {
  const [weather, setWeather] = useState<Weather>(() => override() ?? fallback());

  useEffect(() => {
    if (override()) return;
    let alive = true;
    const load = () =>
      fetchWeather()
        .then((w) => alive && setWeather(w))
        .catch(() => alive && setWeather((prev) => (prev.city ? prev : fallback())));
    void load();
    const t = setInterval(load, REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  return weather;
}
