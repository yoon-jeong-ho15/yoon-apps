# 운동 데스크톱

바탕화면 위에 작은 앱 창을 띄우는 "미니 컴퓨터" 웹앱이에요.
아래 독에서 **유튜브**, **운동기록**, **그림판**, **픽셀아트** 창을 열고, 위쪽 메뉴바에서 빗소리를 틀 수 있어요.

- 구글 로그인 (Firebase Auth, 기본 범위만 사용해 구글 심사 불필요). 로그인은 유튜브와 운동기록에만 필요하고, 다른 앱은 로그인 없이 써요.
- 유튜브 창: Vercel 서버 함수(`api/youtube-search.ts`)가 서버 API 키로 YouTube Data API 검색, 공식 임베드 플레이어로 재생
- 운동기록 창: 운동 이름과 세트당 횟수를 정하고, 큰 버튼을 눌러 세트 +1 (−1로 수정)
- 기록 저장: Firestore `users/{uid}/workouts/{id}` (날짜, 운동, 횟수, 세트, 보던 영상)
- 달력으로 지난 날짜의 기록 보기, 지난 날짜에도 기록 추가
- 그림판: 펜, 지우개, 도형(사각형, 원), 되돌리기, PNG 저장
- 픽셀아트: 64×64 판, 32색 팔레트, 1024×1024 PNG 저장
- 블록 조립 (3D, Three.js, 데스크톱 전용): 돌기가 있는 블록(브릭·플레이트·타일, 1×1~2×6, 12색)을 16/32/48 바닥판에 끼워 쌓아요. 놓기·선택(옮기기)·빼기·칠하기·스포이드, ↻ 90도 돌리기, 되돌리기, PNG 그림 저장, JSON 작품 파일 저장·불러오기. 만든 작품은 이 브라우저(localStorage)에 자동 저장. 외부 에셋 없이 Three.js 기본 도형(상자+원기둥)만 써서 따로 표기할 라이선스가 없어요.
- 메뉴바 빗소리: 재생/일시정지와 볼륨, 반복 재생
- 바탕화면 날씨 아스키 아트: 서버 함수(`api/weather.ts`)가 Vercel IP 위치 헤더로 접속한 도시를 알고 Open-Meteo(키 없음)로 날씨를 받아요. 산, 집, 나무, 연못 풍경을 그리고 맑음·구름 조금·흐림·안개·비·눈·뇌우마다 하늘이 바뀌어요 (`src/lib/weatherScene.ts`). 30분마다 갱신. 주소에 `?weather=rain` 을 붙이면 미리보기할 수 있어요.

## 새 앱 추가하기

`src/App.tsx`의 `APPS` 배열에 항목 하나(제목, 아이콘, 불러오기, 기본 위치, 최소 크기, 로그인 필요 여부)를 추가하면 독 버튼과 창이 같이 생겨요.
캔버스 앱이라면 `src/lib/canvas.ts`(되돌리기, PNG 저장)와 `src/components/Swatches.tsx`(색 견본)를 같이 쓰면 돼요.

## 스택

React 19 + TypeScript + Vite, Firebase (Auth, Firestore), Vercel 호스팅 (`app.yoonjeongho.com`).

## 시작하기

```bash
npm install
cp .env.example .env.local
npm run dev        # 화면만
npx vercel dev     # 검색 서버 함수까지
```

배포 전 Firebase, Google Cloud, Vercel 설정은 [docs/SETUP.md](docs/SETUP.md)를 보세요.
Firestore 보안 규칙은 [firestore.rules](firestore.rules)에 있고, 이 앱 전용 Firebase 프로젝트 `yoon-apps-web`에 배포돼요.
