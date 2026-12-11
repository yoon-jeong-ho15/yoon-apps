import { useEffect, useRef, useState } from "react";

// 상단 바의 빗소리 플레이어: 재생/일시정지 + 볼륨만. 항상 반복 재생.
// 출처: "Calming Rain" by liecio (Pixabay). Pixabay 라이선스는 출처 표기가 필수가 아니라 화면에는 표시하지 않아요.
const SRC = "/audio/calming-rain.mp3";

export default function RainPlayer() {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(0.7);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
  }, [volume]);

  const toggle = async () => {
    const a = audioRef.current;
    if (!a) return;
    setFailed(false);
    if (a.paused) {
      try {
        await a.play();
      } catch (e) {
        console.error(e);
        setFailed(true);
      }
    } else {
      a.pause();
    }
  };

  return (
    <div className="rain" title={failed ? "빗소리를 재생하지 못했어요. 다시 눌러 주세요." : "빗소리"}>
      {/* 첫 화면에서 음악 파일을 받지 않도록, 재생을 누를 때 받아요. */}
      <audio
        ref={audioRef}
        src={SRC}
        preload="none"
        loop
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onError={() => setFailed(true)}
      />
      <span className="rain__icon" aria-hidden>🌧️</span>
      <button
        className={`rain__play ${failed ? "is-failed" : ""}`}
        onClick={() => void toggle()}
        aria-label={playing ? "빗소리 일시정지" : "빗소리 재생"}
      >
        <span className={playing ? "rain__pause" : "rain__tri"} aria-hidden />
      </button>
      <input
        className="rain__vol"
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={volume}
        onChange={(e) => setVolume(Number(e.target.value))}
        aria-label="빗소리 볼륨"
      />
    </div>
  );
}
