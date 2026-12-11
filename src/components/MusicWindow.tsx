import { useEffect, useRef, useState } from "react";

// 출처: "Calming Rain" by liecio (Pixabay). Pixabay 라이선스는 출처 표기가 필수가 아니라 화면에는 표시하지 않아요.
type Track = { id: string; title: string; artist: string; src: string };

// 트랙을 늘리려면 public/audio 에 파일을 넣고 여기에 한 줄 추가해요.
const TRACKS: Track[] = [
  {
    id: "rain",
    title: "Calming Rain",
    artist: "liecio",
    src: "/audio/calming-rain.mp3",
  },
];

const fmt = (s: number) => {
  if (!Number.isFinite(s)) return "0:00";
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
};

export default function MusicWindow() {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [track] = useState(TRACKS[0]);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(0.7);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
  }, [volume]);

  const toggle = async () => {
    const a = audioRef.current;
    if (!a) return;
    setError(null);
    if (a.paused) {
      try {
        await a.play();
      } catch (e) {
        console.error(e);
        setError("재생하지 못했어요. 다시 눌러 주세요.");
      }
    } else {
      a.pause();
    }
  };

  const seek = (v: number) => {
    const a = audioRef.current;
    if (a && Number.isFinite(a.duration)) a.currentTime = v;
  };

  return (
    <div className={`music ${playing ? "is-playing" : ""}`}>
      <audio
        ref={audioRef}
        src={track.src}
        preload="metadata"
        loop
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => {
          setTime(e.currentTarget.currentTime);
          if (Number.isFinite(e.currentTarget.duration)) setDuration(e.currentTarget.duration);
        }}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onDurationChange={(e) => setDuration(e.currentTarget.duration)}
        onError={() => setError("음악 파일을 불러오지 못했어요.")}
      />

      <div className="music__row">
        <button className="music__play" onClick={() => void toggle()} aria-label={playing ? "일시정지" : "재생"}>
          {playing ? "❚❚" : "▶"}
        </button>
        <input
          className="music__seek"
          type="range"
          min={0}
          max={duration || 0}
          step={0.1}
          value={time}
          onChange={(e) => seek(Number(e.target.value))}
          aria-label="재생 위치"
        />
        <span className="music__time">
          {fmt(time)} / {fmt(duration)}
        </span>
      </div>

      <label className="music__vol">
        <span aria-hidden>🔈</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={volume}
          onChange={(e) => setVolume(Number(e.target.value))}
          aria-label="볼륨"
        />
      </label>

      {error && <p className="error">{error}</p>}
    </div>
  );
}
