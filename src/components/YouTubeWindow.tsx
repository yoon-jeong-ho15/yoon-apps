import { useState, type FormEvent } from "react";
import { useAuth } from "../lib/auth";
import { searchVideos, type Video } from "../lib/youtube";

type Props = {
  current: Video | null;
  onSelect: (video: Video) => void;
};

export default function YouTubeWindow({ current, onSelect }: Props) {
  const { user } = useAuth();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Video[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (q: string) => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      setResults(await searchVideos(q, user));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    void run(q);
  };

  return (
    <div className="yt">
      <form className="yt__search" onSubmit={onSubmit}>
        <input
          className="input"
          type="search"
          placeholder="운동 영상 검색 (예: 10분 전신 홈트)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button className="btn btn--primary" type="submit" disabled={loading}>
          {loading ? "검색 중…" : "검색"}
        </button>
      </form>

      {error && <p className="error">{error}</p>}

      <div className={`yt__content ${current ? "has-player" : ""}`}>
        {current && (
          <div className="yt__player">
            <div className="yt__frame">
              <iframe
                key={current.id}
                src={`https://www.youtube.com/embed/${current.id}?autoplay=1&rel=0&playsinline=1`}
                title={current.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
              />
            </div>
            <p className="yt__now">
              <strong>{current.title}</strong>
              <span>{current.channel}</span>
            </p>
          </div>
        )}

        {results.length > 0 ? (
          <ul className="yt__results">
            {results.map((v) => (
              <li key={v.id}>
                <button
                  className={`yt__item ${current?.id === v.id ? "is-current" : ""}`}
                  onClick={() => onSelect(v)}
                >
                  <img src={v.thumbnail} alt="" loading="lazy" />
                  <span className="yt__meta">
                    <span className="yt__title">{v.title}</span>
                    <span className="yt__channel">{v.channel}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          !current && (
            <div className="empty">
              <p>보고 싶은 운동 영상을 검색해 보세요.</p>
            </div>
          )
        )}
      </div>
    </div>
  );
}
