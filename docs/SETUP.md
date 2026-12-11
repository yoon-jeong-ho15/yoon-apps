# 배포 전 설정 체크리스트

앱 코드는 Firebase 프로젝트 `yoon-apps`의 Auth와 Firestore만 써요. 호스팅은 Vercel이에요.
아래는 콘솔에서 직접 해주셔야 하는 일이에요.

## 1. Firebase 콘솔 (https://console.firebase.google.com/project/yoon-apps)

1. **Authentication > 로그인 방법**에서 **Google**이 사용 설정되어 있는지 확인해요.
2. **Authentication > 설정 > 승인된 도메인**에 `app.yoonjeongho.com`을 추가해요.
   (`localhost`는 기본으로 들어 있어요. Vercel 미리보기 주소에서도 테스트하려면 그 주소도 추가해요.)
3. **Firestore Database**가 없다면 만들어요 (위치는 asia-northeast3 서울 추천).
4. **Firestore > 규칙**에서 기존 규칙은 그대로 두고, 저장소의 `firestore.rules.snippet` 안의
   `match /users/{uid}/workouts/{workoutId}` 블록만 `match /databases/{database}/documents { ... }` 안에 붙여넣고 게시해요.

## 2. Google Cloud 콘솔 (프로젝트: yoon-apps)

1. **API 및 서비스 > 라이브러리**에서 **YouTube Data API v3**를 사용 설정해요.
2. **API 및 서비스 > 사용자 인증 정보 > API 키 만들기**로 검색용 키를 만들고,
   **API 제한사항**을 YouTube Data API v3 하나로 제한해요. 이 키는 Vercel 서버 함수에서만 쓰여서 브라우저에 노출되지 않아요.
3. **Google 인증 플랫폼 (Google Auth Platform)**: 앱은 기본 범위(이름, 이메일)만 요청해요.
   - Data Access에 `youtube.readonly` 범위가 남아 있다면 지우고 저장해요.
   - Audience에서 **Publish app**으로 In production 상태로 바꾸면 누구나 로그인할 수 있어요. 기본 범위만 쓰므로 심사가 필요 없어요.

## 3. Vercel

1. GitHub 저장소 `yoon-apps`를 Vercel 프로젝트로 가져와요 (Framework: Vite 자동 인식, 빌드 `npm run build`, 출력 `dist`).
2. **Settings > Environment Variables**에 `.env.example`의 Firebase 값 6개와 서버 전용 `YOUTUBE_API_KEY`를 넣어요 (Production, Preview 모두).
3. **Settings > Domains**에 `app.yoonjeongho.com`을 추가하고, 안내대로 DNS에 CNAME `app → cname.vercel-dns.com`을 등록해요.
4. 예전 채팅 앱이 이미 같은 저장소로 Vercel에 배포되어 있었다면, 이 변경이 main에 합쳐지는 순간 운동 앱으로 바뀌어요.
   예전 Supabase 환경변수(`VITE_SUPABASE_*`)는 지워도 돼요.

## 4. 로컬 실행

```bash
npm install
cp .env.example .env.local
npm run dev   # http://localhost:5173 (화면 확인용, 검색은 안 돼요)
npx vercel dev   # 검색 서버 함수까지 같이 실행 (.env.local 에 YOUTUBE_API_KEY 필요)
```

## 알아둘 점

- 검색은 `api/youtube-search.ts` 서버 함수가 하고, 로그인한 사용자(Firebase ID 토큰)만 호출할 수 있어요.
- YouTube Data API 검색은 1회에 100 할당량을 써서, 기본 일일 한도(10,000)로 하루 약 100번 검색할 수 있어요.
