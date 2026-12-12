import { useEffect, useState } from "react";
import { useWeather, type WeatherKind } from "../lib/weather";
import { draw, W } from "../lib/weatherScene";

// 바탕화면 가운데에 거는 날씨 그림. 아스키 문자 액자 안에 장면을 그리고,
// 아래쪽 테에 [ 도시 · 날씨 · 기온 ] 이름표를 끼워요.

const TICK_MS = 300; // 0.3초마다 한 칸씩 (천천히, CPU도 절반)

// 이름표는 글자 폭이 일정해야 테두리가 맞아서 영어로 적어요.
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

const PAD = W + 2; // 그림 + 양옆 한 칸
const SPAN = PAD + 6; // 바깥 테 사이 길이

export default function WeatherArt() {
  const { kind, temp, city } = useWeather();
  const frame = useFrame();
  const grid = draw(kind, frame);

  // 이름표는 늘 보여요. 날씨를 아직 못 받았으면 도시와 기온 자리는 "--" 로 비워 둬요.
  const info = [city ?? "--", PLATE_LABEL[kind], temp != null ? `${temp}°C` : "--°C"].join(" · ");
  const plate = `[ ${info.slice(0, SPAN - 8)} ]`;
  const edge = "o" + "=".repeat(SPAN) + "o";
  const left = Math.floor((SPAN - plate.length) / 2);
  const bottom = "o" + "=".repeat(left) + plate + "=".repeat(SPAN - left - plate.length) + "o";
  const inner = "|| +" + "-".repeat(PAD) + "+ ||";
  const blank = "|| |" + " ".repeat(PAD) + "| ||";

  // 색 없이 글자만: 액자와 그림을 한 덩어리 글자로 그려요.
  const lines = [
    edge,
    inner,
    blank,
    ...grid.map((row) => `|| | ${row.map((cell) => cell.ch).join("")} | ||`),
    blank,
    inner,
    bottom,
  ];

  return (
    <div className="weather-art" aria-hidden>
      <pre className="wa">{lines.join("\n")}</pre>
    </div>
  );
}
