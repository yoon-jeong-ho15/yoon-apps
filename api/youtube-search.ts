// Vercel 서버 함수: YouTube 검색을 서버의 API 키로 대신 해요.
// API 키는 브라우저에 노출되지 않고, 로그인한 사용자(Firebase ID 토큰)만 호출할 수 있어요.

type SearchItem = {
  id: { videoId: string };
  snippet: {
    title: string;
    channelTitle: string;
    thumbnails: { medium?: { url: string }; default?: { url: string } };
  };
};

const json = (status: number, body: unknown) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function isSignedIn(idToken: string, firebaseKey: string) {
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${firebaseKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
    },
  );
  if (!res.ok) return false;
  const data = (await res.json()) as { users?: unknown[] };
  return Array.isArray(data.users) && data.users.length > 0;
}

export async function GET(request: Request) {
  const youtubeKey = process.env.YOUTUBE_API_KEY;
  const firebaseKey = process.env.VITE_FIREBASE_API_KEY;
  if (!youtubeKey || !firebaseKey) {
    return json(500, { error: "서버 설정이 아직 끝나지 않았어요 (API 키 없음)." });
  }

  const idToken = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!idToken || !(await isSignedIn(idToken, firebaseKey))) {
    return json(401, { error: "로그인이 필요해요." });
  }

  const q = new URL(request.url).searchParams.get("q")?.trim().slice(0, 100);
  if (!q) return json(400, { error: "검색어를 입력해 주세요." });

  const params = new URLSearchParams({
    part: "snippet",
    type: "video",
    videoEmbeddable: "true",
    maxResults: "20",
    q,
    key: youtubeKey,
  });
  const res = await fetch(`https://www.googleapis.com/youtube/v3/search?${params}`);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string; errors?: { reason?: string }[] } } | null;
    const reason = body?.error?.errors?.[0]?.reason;
    if (reason === "quotaExceeded") {
      return json(429, { error: "오늘 검색 한도를 다 썼어요. 내일 다시 시도해 주세요." });
    }
    return json(502, { error: body?.error?.message ?? `YouTube 검색 실패 (${res.status})` });
  }

  const data = (await res.json()) as { items: SearchItem[] };
  return json(200, {
    items: data.items.map((item) => ({
      id: item.id.videoId,
      title: item.snippet.title,
      channel: item.snippet.channelTitle,
      thumbnail: item.snippet.thumbnails.medium?.url ?? item.snippet.thumbnails.default?.url ?? "",
    })),
  });
}
