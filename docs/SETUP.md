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
2. **API 및 서비스 > OAuth 동의 화면 (Google 인증 플랫폼)**
   - **데이터 액세스(범위)**에 `https://www.googleapis.com/auth/youtube.readonly`를 추가해요.
   - 앱 상태가 **테스트**라면 **대상 > 테스트 사용자**에 본인 구글 계정을 추가해요.
     테스트 상태에서는 등록한 계정만 로그인할 수 있고, "확인되지 않은 앱" 경고가 떠요. 계속을 누르면 돼요.
3. **API 및 서비스 > 사용자 인증 정보**에서 "Web client (auto created by Google Service)"를 열고
   **승인된 JavaScript 원본**에 `https://app.yoonjeongho.com`을 추가해요 (없어도 팝업 로그인은 대체로 되지만 넣어두는 게 안전해요).
4. 같은 화면의 **API 키**("Browser key (auto created by Firebase)")에 API 제한이 걸려 있다면
   제한 목록에 Identity Toolkit, Firestore 등 기존 항목이 있는지만 확인해요. YouTube 검색은 로그인 토큰으로 호출하므로 API 키에 YouTube를 추가할 필요는 없어요.

## 3. Vercel

1. GitHub 저장소 `yoon-apps`를 Vercel 프로젝트로 가져와요 (Framework: Vite 자동 인식, 빌드 `npm run build`, 출력 `dist`).
2. **Settings > Environment Variables**에 `.env.example`의 6개 값을 그대로 넣어요 (Production, Preview 모두).
3. **Settings > Domains**에 `app.yoonjeongho.com`을 추가하고, 안내대로 DNS에 CNAME `app → cname.vercel-dns.com`을 등록해요.
4. 예전 채팅 앱이 이미 같은 저장소로 Vercel에 배포되어 있었다면, 이 변경이 main에 합쳐지는 순간 운동 앱으로 바뀌어요.
   예전 Supabase 환경변수(`VITE_SUPABASE_*`)는 지워도 돼요.

## 4. 로컬 실행

```bash
npm install
cp .env.example .env.local
npm run dev   # http://localhost:5173
```

## 알아둘 점

- YouTube 액세스 토큰은 약 1시간 유효해요. 만료되면 유튜브 창에 "YouTube 연결" 버튼이 뜨고, 누르면 다시 받아와요.
- YouTube Data API 검색은 1회에 100 할당량을 써서, 기본 일일 한도(10,000)로 하루 약 100번 검색할 수 있어요.
