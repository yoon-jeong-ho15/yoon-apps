import type { User } from "firebase/auth";

export type Video = {
  id: string;
  title: string;
  channel: string;
  thumbnail: string;
};

function decodeHtml(text: string) {
  const el = document.createElement("textarea");
  el.innerHTML = text;
  return el.value;
}

// 검색은 서버 함수(/api/youtube-search)가 API 키로 대신 해요.
export async function searchVideos(query: string, user: User): Promise<Video[]> {
  const token = await user.getIdToken();
  const res = await fetch(`/api/youtube-search?q=${encodeURIComponent(query)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = (await res.json().catch(() => null)) as
    | { items?: Video[]; error?: string }
    | null;
  if (!res.ok || !body?.items) {
    throw new Error(body?.error ?? `검색하지 못했어요 (${res.status}).`);
  }
  return body.items.map((v) => ({
    ...v,
    title: decodeHtml(v.title),
    channel: decodeHtml(v.channel),
  }));
}
