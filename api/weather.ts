// Vercel 서버 함수: 접속한 곳의 날씨를 알려줘요.
// 위치는 Vercel 이 요청마다 붙여 주는 IP 위치 헤더(도시 단위)를 써서, 위치 권한 팝업이 없어요.
// 날씨는 Open-Meteo (키 필요 없음). 로그인 없이 누구나 호출할 수 있어요.

export type WeatherKind = "clear" | "partly" | "cloudy" | "fog" | "rain" | "snow" | "thunder";

// 헤더가 없을 때(로컬 실행 등) 기본 위치: 서울
const FALLBACK = { lat: 37.5665, lon: 126.978, city: "Seoul" };

// WMO 날씨 코드 → 배경 그림 종류
function kindOf(code: number): WeatherKind {
  if (code <= 1) return "clear";
  if (code === 2) return "partly";
  if (code === 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "thunder";
  return "rain"; // 51–67 이슬비·비, 80–82 소나기
}

const json = (status: number, body: unknown, cache = "no-store") =>
  // 위치마다 답이 달라서 CDN 에는 캐시하지 않고, 브라우저에만 잠깐 둬요.
  Response.json(body, { status, headers: { "Cache-Control": cache } });

function num(v: string | null) {
  const n = v == null ? NaN : Number(v);
  return Number.isFinite(n) ? n : null;
}

export async function GET(request: Request) {
  const h = request.headers;
  const lat = num(h.get("x-vercel-ip-latitude"));
  const lon = num(h.get("x-vercel-ip-longitude"));
  const located = lat != null && lon != null;
  let city = FALLBACK.city;
  const rawCity = h.get("x-vercel-ip-city");
  if (located && rawCity) {
    try {
      city = decodeURIComponent(rawCity);
    } catch {
      city = rawCity;
    }
  }

  const params = new URLSearchParams({
    latitude: String(located ? lat : FALLBACK.lat),
    longitude: String(located ? lon : FALLBACK.lon),
    current: "temperature_2m,weather_code,is_day",
    timezone: "auto",
  });

  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return json(502, { error: `날씨를 못 받았어요 (${res.status})` });
    const data = (await res.json()) as {
      current?: { temperature_2m?: number; weather_code?: number; is_day?: number };
    };
    const cur = data.current;
    if (!cur || typeof cur.weather_code !== "number") return json(502, { error: "날씨 응답이 이상해요." });

    return json(
      200,
      {
        kind: kindOf(cur.weather_code),
        code: cur.weather_code,
        isDay: cur.is_day !== 0,
        temp: typeof cur.temperature_2m === "number" ? Math.round(cur.temperature_2m) : null,
        city,
        located,
      },
      "private, max-age=600",
    );
  } catch {
    return json(502, { error: "날씨 서버에 연결하지 못했어요." });
  }
}
