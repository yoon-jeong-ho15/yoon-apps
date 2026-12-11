export type Video = {
  id: string;
  title: string;
  channel: string;
  thumbnail: string;
};

export class YouTubeAuthError extends Error {}

function decodeHtml(text: string) {
  const el = document.createElement("textarea");
  el.innerHTML = text;
  return el.value;
}

type SearchItem = {
  id: { videoId: string };
  snippet: {
    title: string;
    channelTitle: string;
    thumbnails: { medium?: { url: string }; default?: { url: string } };
  };
};

export async function searchVideos(query: string, token: string): Promise<Video[]> {
  const params = new URLSearchParams({
    part: "snippet",
    type: "video",
    videoEmbeddable: "true",
    maxResults: "20",
    q: query,
  });
  const res = await fetch(`https://www.googleapis.com/youtube/v3/search?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) throw new YouTubeAuthError("YouTube 연결이 만료됐어요.");
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const message = body?.error?.message ?? `검색 실패 (${res.status})`;
    if (res.status === 403 && /scope|permission/i.test(message)) {
      throw new YouTubeAuthError("YouTube 권한이 없어요. 다시 연결해 주세요.");
    }
    throw new Error(message);
  }
  const data = (await res.json()) as { items: SearchItem[] };
  return data.items.map((item) => ({
    id: item.id.videoId,
    title: decodeHtml(item.snippet.title),
    channel: decodeHtml(item.snippet.channelTitle),
    thumbnail:
      item.snippet.thumbnails.medium?.url ?? item.snippet.thumbnails.default?.url ?? "",
  }));
}
