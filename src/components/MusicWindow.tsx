import { useEffect, useRef, useState } from "react";

type Track = { id: string; title: string; artist: string; src: string; credit: string };

// 트랙을 늘리려면 public/audio 에 파일을 넣고 여기에 한 줄 추가해요.
const TRACKS: Track[] = [
  {
    id: "rain",
    title: "Calming Rain",
    artist: "liecio",
    src: "/audio/calming-rain.mp3",
    credit: "Music by liecio from Pixabay",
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
  const [loop, setLoop] = useState(true);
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
        loop={loop}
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

      <div className="music__screen" aria-hidden>
        <div className="music__rain">
          {Array.from({ length: 18 }, (_, i) => (
            <span key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i * 0.23) % 1.4}s` }} />
          ))}
        </div>
        <div className="music__cloud">
          <span />
          <span />
          <span />
        </div>
        <div className="music__eq">
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i} style={{ animationDelay: `${i * 0.12}s` }} />
          ))}
        </div>
      </div>

      <div className="music__info">
        <strong>{track.title}</strong>
        <span>{track.artist}</span>
      </div>

      <div className="music__progress">
        <input
          type="range"
          min={0}
          max={duration || 0}
          step={0.1}
          value={time}
          onChange={(e) => seek(Number(e.target.value))}
          aria-label="재생 위치"
        />
        <div className="music__time">
          <span>{fmt(time)}</span>
          <span>{fmt(duration)}</span>
        </div>
      </div>

      <div className="music__controls">
        <button
          className={`music__loop ${loop ? "is-on" : ""}`}
          onClick={() => setLoop((l) => !l)}
          aria-pressed={loop}
          title="반복 재생"
        >
          ↻ 반복
        </button>
        <button className="music__play" onClick={() => void toggle()} aria-label={playing ? "일시정지" : "재생"}>
          {playing ? "❚❚" : "▶"}
        </button>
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
      </div>

      {error && <p className="error">{error}</p>}
      <p className="music__credit">{track.credit}</p>
    </div>
  );
}
