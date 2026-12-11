# 운동 데스크톱

유튜브 운동 영상을 보면서 세트 수를 세고, 기록을 구글 계정별로 저장하는 웹앱이에요.
바탕화면 위에 창을 띄우는 방식이고, 아래 독에서 **유튜브**와 **운동기록** 창을 열어요.

- 구글 로그인 (Firebase Auth, 기본 범위만 사용해 구글 심사 불필요). 로그인은 유튜브와 운동기록에만 필요하고, 다른 앱은 로그인 없이 써요.
- 유튜브 창: Vercel 서버 함수(`api/youtube-search.ts`)가 서버 API 키로 YouTube Data API 검색, 공식 임베드 플레이어로 재생
- 운동기록 창: 운동 이름과 세트당 횟수를 정하고, 큰 버튼을 눌러 세트 +1 (−1로 수정)
- 기록 저장: Firestore `users/{uid}/workouts/{id}` (날짜, 운동, 횟수, 세트, 보던 영상)
- 날짜를 넘겨 지난 기록 보기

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
Firestore 보안 규칙은 기존 규칙에 합칠 블록만 [firestore.rules.snippet](firestore.rules.snippet)에 있어요.
