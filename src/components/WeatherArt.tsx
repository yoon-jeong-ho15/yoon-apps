import { useEffect, useState } from "react";
import { useWeather, type WeatherKind } from "../lib/weather";
import { draw, W } from "../lib/weatherScene";

// 바탕화면 가운데에 그리는 날씨 아스키 그림. 아래에 [ 도시 · 날씨 · 기온 ] 을 적어요.

const TICK_MS = 500; // 0.5초마다 한 칸씩

// 글자 폭이 일정해야 가운데 정렬이 맞아서 영어로 적어요.
const PLATE_LABEL: Record<WeatherKind, string> = {
  clear: "Clear",
  partly: "Partly cloudy",
  cloudy: "Cloudy",
  fog: "Fog",
  rain: "Rain",
  snow: "Snow",
  thunder: "Thunderstorm",
};

// 움직임 줄이기 설정이면 멈춘 한 장면만 보여줘요. 탭이 안 보일 때도 멈춰요.
function useFrame() {
  const [frame, setFrame] = useState(7);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduce.matches) return;
    const t = setInterval(() => {
      if (!document.hidden) setFrame((f) => f + 1);
    }, TICK_MS);
    return () => clearInterval(t);
  }, []);
  return frame;
}

export default function WeatherArt() {
  const { kind, temp, city } = useWeather();
  const frame = useFrame();
  const grid = draw(kind, frame);

  // 그림 아래 가운데에 [ 도시 · 날씨 · 기온 ] 을 적어요. 날씨를 아직 못 받았으면 "--".
  const info = `[ ${[city ?? "--", PLATE_LABEL[kind], temp != null ? `${temp}°C` : "--°C"].join(" · ")} ]`;
  const pad = " ".repeat(Math.max(0, Math.floor((W - info.length) / 2)));
  const lines = [...grid.map((row) => row.map((cell) => cell.ch).join("")), "", pad + info];

  return (
    <div className="weather-art" aria-hidden>
      <pre className="wa">{lines.join("\n")}</pre>
    </div>
  );
}
