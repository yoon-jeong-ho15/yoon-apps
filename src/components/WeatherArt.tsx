import { useEffect, useState, type ReactNode } from "react";
import { useWeather, type WeatherKind } from "../lib/weather";
import { BOLT_PERIOD, draw, W, type Cell } from "../lib/weatherScene";

// 바탕화면 가운데에 거는 날씨 그림. 아스키 문자 액자 안에 장면을 그리고,
// 아래쪽 테에 [ 도시 · 날씨 · 기온 ] 이름표를 끼워요.

const TICK_MS = 150;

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

// 같은 색이 이어지는 칸을 한 덩어리로 묶어 그려요.
function Runs({ cells }: { cells: Cell[] }) {
  const out: ReactNode[] = [];
  let start = 0;
  for (let i = 1; i <= cells.length; i++) {
    if (i < cells.length && cells[i].c === cells[start].c) continue;
    const text = cells
      .slice(start, i)
      .map((x) => x.ch)
      .join("");
    const c = cells[start].c;
    out.push(c ? <span key={start} className={`c-${c}`}>{text}</span> : text);
    start = i;
  }
  return <>{out}</>;
}

const PAD = W + 2; // 그림 + 양옆 한 칸
const SPAN = PAD + 6; // 바깥 테 사이 길이

function Frame({ children }: { children: ReactNode }) {
  return <div className="wa__row wa__frame">{children}</div>;
}

function PaintRow({ children }: { children: ReactNode }) {
  return (
    <div className="wa__row">
      <span className="wa__frame">{"|| |"}</span>
      <span className="wa__paint">{children}</span>
      <span className="wa__frame">{"| ||"}</span>
    </div>
  );
}

export default function WeatherArt() {
  const { kind, isDay, temp, city } = useWeather();
  const frame = useFrame();
  const flash = kind === "thunder" && frame % BOLT_PERIOD < 2;
  const grid = draw(kind, isDay, frame);

  // 실제 날씨를 받았을 때만 이름표에 도시, 날씨, 기온을 적어요.
  const plate = city
    ? `[ ${[city, PLATE_LABEL[kind], temp != null ? `${temp}°C` : null].filter(Boolean).join(" · ").slice(0, SPAN - 8)} ]`
    : "";
  const left = Math.floor((SPAN - plate.length) / 2);
  const edge = "o" + "=".repeat(SPAN) + "o";
  const inner = "|| +" + "-".repeat(PAD) + "+ ||";

  const classes = ["weather-art", `is-${kind}`, isDay ? "is-day" : "is-night", flash ? "is-flash" : ""];

  return (
    <div className={classes.join(" ")} aria-hidden>
      <div className="wa">
        <Frame>{edge}</Frame>
        <Frame>{inner}</Frame>
        <PaintRow>{" ".repeat(PAD)}</PaintRow>
        {grid.map((row, i) => (
          <PaintRow key={i}>
            {" "}
            <Runs cells={row} />{" "}
          </PaintRow>
        ))}
        <PaintRow>{" ".repeat(PAD)}</PaintRow>
        <Frame>{inner}</Frame>
        <Frame>
          {plate ? (
            <>
              {"o" + "=".repeat(left)}
              <span className="wa__plate">{plate}</span>
              {"=".repeat(SPAN - left - plate.length) + "o"}
            </>
          ) : (
            edge
          )}
        </Frame>
      </div>
    </div>
  );
}
