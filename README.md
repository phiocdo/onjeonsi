# 온전시

서울 종로구·중구에서 열리는 전시를 모아, **지금(또는 내가 고른 시간대에) 가서 관람을 마칠 수 있는지** 알려주는 웹입니다.

- 판정 결과는 세 가지입니다: **가능 / 불가 / 확인 필요**.
- 원칙: **틀린 '가능'보다 '확인 필요'가 낫다.** 운영시간·휴관 정보를 확실히 읽지 못하면 추측하지 않고 '확인 필요'로 답합니다.
- 배포: <https://phiocdo.github.io/onjeonsi/>
- 동국대학교 공개SW프로젝트 (2026학년도 2학기)

## 화면

| 화면 | 주소 | 하는 일 |
| --- | --- | --- |
| 내 주변 | `#/` | 지도 반경(500m·1km·2km) 안 전시를 날짜·시간대(여러 개)로 판정, 추천 입장 시각. 기준 위치는 현재 위치 버튼이나 지도 두 번 누르기로 바꿈 |
| 한눈에 | `#/overview` | 오늘 진행 중 전시 전체, 지역·오늘 관람 가능·분야·태그 필터, 기본순·인기순 |
| 가볼 전시 | `#/saved` | 북마크한 전시를 "지금부터 2시간" 기준으로 판정 (상단 북마크 메뉴에서 진입) |
| 아카이브 | `#/archive` | 관람 기록(달력), 익명 공유·메모 공개 동의, 내보내기·가져오기, 맞춤 추천 |
| 팀 | `#/team` | 팀·저장소 구조 |
| 전시 상세 창 | (모든 화면) | 판정 사유, 관람 안내, 다른 관람자 기록, 방문자 그래프, 메모, 비슷한 전시 |

## 판정 방식 요약

- 규칙 기반 순수 함수 엔진입니다(AI 미사용, 같은 입력엔 같은 결과).
- 전시 운영시간 문구(서울시 API의 자유 문구)를 해석기(`src/lib/parseHours.ts`)로 읽고, 사람이 조사한 시설 운영시간·휴관 규칙과 합쳐 판정합니다.
- 가능이 되려면 전시 기간 안, 운영일, 입장 마감 전 도착, 폐관 전 관람 종료, 머물 수 있는 시간 안 관람 종료를 모두 만족해야 합니다.
- 휴관 요일·공휴일 대체 휴관·점심 휴관·회차제·공휴일 운영 미안내 등은 규칙으로 처리하며, 판정마다 사유를 함께 보여 줍니다.

판정 규칙·사유·시나리오 전체는 [src/engine/README.md](src/engine/README.md)를 봅니다.

## 기술 스택

| 구분 | 사용 | 버전 |
| --- | --- | --- |
| UI | React, react-dom | 19.3 |
| 라우팅 | react-router-dom (`HashRouter`) | 7.18 |
| 언어 | TypeScript | 6.0 |
| 빌드·개발 서버 | Vite (+ @vitejs/plugin-react) | 8.3 |
| 테스트 | Vitest | 5.0 |
| 린트 | ESLint, typescript-eslint | 10.13, 8.72 |
| 공유 서버(BaaS) | Supabase (`@supabase/supabase-js`) | 2.119 |
| 데이터 형식 검사 | ajv (JSON Schema) | 8.20 |
| 스크립트 실행 | tsx | 4.23 |
| 지도 | 카카오맵 JavaScript SDK (npm 아님, `index.html`에서 `<script>`로 불러옴) | — |
| 수집·배포 | GitHub Actions (Node 22), GitHub Pages | — |

버전은 `package.json`에 적힌 범위의 설치 버전(2026-12-02 기준)입니다.

## 시작하기

```bash
npm install
cp .env.example .env   # 키를 채웁니다 (아래 환경 변수 참고)
npm run dev            # http://localhost:5173
```

| 명령어 | 하는 일 |
| --- | --- |
| `npm run dev` | 개발 서버 (`http://localhost:5173`) |
| `npm test` | 전체 테스트 한 번 실행 (`vitest run`) |
| `npm run test:watch` | 파일이 바뀔 때마다 테스트 다시 실행 |
| `npm run validate` | `data/`의 JSON이 `schema/` 형식에 맞는지 검사 |
| `npm run build` | 타입 검사(`tsc -b`) 후 `dist/`에 빌드 |
| `npm run preview` | 빌드 결과를 로컬에서 확인 |
| `npm run lint` | ESLint 검사 |

> 카카오맵 키는 플랫폼 도메인을 등록해야 동작합니다.
> Kakao Developers → 내 애플리케이션 → 앱 설정 → 플랫폼 → Web에
> `http://localhost:5173`을 추가하세요. 배포 주소는 이미 등록되어 있습니다.

## 환경 변수

`.env`는 `.gitignore`에 들어 있습니다. 저장소가 공개되어 있으니 키를 커밋하면 안 됩니다.

| 변수 | 쓰는 곳 | 필수 | 배포 주입 | 발급 |
| --- | --- | --- | --- | --- |
| `SEOUL_DATA_API_KEY` | 전시 수집 스크립트 | 수집 시 필수 | Secret | [서울 열린데이터광장](https://data.seoul.go.kr) → 문화행사 정보 |
| `HOLIDAY_API_KEY` | 공휴일 수집 스크립트 | 수집 시 필수 | Secret | [공공데이터포털](https://www.data.go.kr) → 특일 정보 |
| `VITE_KAKAO_MAP_KEY` | 지도 표시, 상세 창 카카오맵 장소 찾기 (브라우저) | 지도에 필수 | Secret | [Kakao Developers](https://developers.kakao.com) → JavaScript 키 |
| `VITE_SUPABASE_URL` | 공유 별점·태그·메모 (브라우저) | 선택 | Variable | Supabase 프로젝트 설정 |
| `VITE_SUPABASE_ANON_KEY` | 공유 별점·태그·메모 (브라우저) | 선택 | Variable | Supabase 프로젝트 설정 (anon 키) |
| `KCISA_API_KEY` | `manual.json` 보충 후보 찾기 (환경 변수로만 읽음) | 선택 | 쓰지 않음 | [공공데이터포털](https://www.data.go.kr) → 한국문화정보원 한눈에보는문화정보 |
| `KAKAO_REST_API_KEY` | 시설 카카오맵 장소 ID(`kakaoPlaceId`) 후보 찾기 (환경 변수로만 읽음) | 선택 | 쓰지 않음 | [Kakao Developers](https://developers.kakao.com) → 같은 앱의 REST API 키 |

- 배포 주입: GitHub 저장소 설정의 Actions **Secrets** / **Variables**(`.github/workflows/deploy.yml`).
- `VITE_`로 시작하는 값은 브라우저 번들에 들어갑니다. Supabase는 anon 키만 쓰며, service_role 키는 넣지 않습니다.
- **Supabase 두 변수가 없으면 공유 기능이 꺼집니다**(`src/lib/supabase.ts`). 이때 다른 관람자 기록은 예시 기록 또는 '기록 부족'으로 보입니다.
- 수집 스크립트는 `.env`가 없으면 환경 변수에서 키를 찾습니다.

## 데이터

| 파일 | 내용 | 만드는 방법 |
| --- | --- | --- |
| `data/exhibitions/auto.json` | 종로·중구 전시 | 서울시 API 자동 수집 |
| `data/exhibitions/manual.json` | 서울시 API에 없는 전시 (국립현대미술관 서울관 등, 한국문화정보원 후보에서 사람이 검토해 추가) | 사람이 직접 추가 |
| `data/holidays/holidays.json` | 공휴일 | 공공데이터포털 자동 수집 |
| `data/venues/` | 시설 운영시간·휴관·입장 마감 (10곳: 종로구 9, 중구 1) | 사람이 공식 안내를 조사 |
| `data/venue-links.json` | 전시 → 시설 수동 연결표 (지금은 비어 있음) | 사람이 직접 추가 |
| `data/visitors/kakao-visitors.json` | 시간별 방문자 데이터 (6곳). 상세 창 참고용 그래프와 여유·보통·혼잡 구분에만 쓰고 판정에는 쓰지 않음 | 2026-11-30 화면 캡처를 사람이 옮긴 근사값 |
| `data/reviews/seed.json` | 시연용 **예시** 기록 (182건, 30개 전시) | 팀 작성 |

운영시간·휴관일은 API로 제공되지 않아 손으로 조사합니다. 그래서 시설 데이터는
수동이고, 각 항목에 출처(`source`)와 확인 날짜(`verified`)를 남깁니다.
전시와 시설은 장소 이름·별칭·좌표(`src/engine/matchVenue.ts`)와 `venue-links.json`으로 연결합니다.

### 사람이 채우는 전시 (`manual.json`)

서울시 API에 없는 전시를 손으로 추가하는 파일입니다. 화면은 `auto.json` 뒤에 이 파일을 붙여 씁니다.

- 형식은 `auto.json`과 같습니다(`schema/exhibitions.schema.json`).
- **추가만 합니다.** `id`는 `manual-`로 시작해야 하고(예: 한국문화정보원 API의 `seq`를 써서 `manual-kcisa-364451`), 한 번 정하면 바꾸지 않습니다. 찜·관람 기록이 이 `id`로 저장됩니다.
- 끝난 전시는 화면에 나오지 않습니다. 파일에서는 사람이 정리합니다.
- 같은 전시가 서울시 API로도 수집되면 자동 수집 쪽만 나오고 `manual.json` 쪽은 빠집니다(제목·기간·시설이 같으면 같은 전시로 봄). 그때는 `manual.json`에서 지웁니다.
- **운영시간은 `operatingHours`에 직접 씁니다.** 해석기를 거치지 않으므로 문구를 잘못 읽을 일이 없습니다.
  `hoursText`에는 공식 안내 문구를 화면 표시용으로 남기고, 휴관일은 `exceptions`에 날짜별로 `{ "isOpen": false, "intervals": [] }`로 씁니다.
- 시설에 연결되면 판정은 전시와 시설 중 좁은 쪽을 씁니다. 시설보다 늦게 여는 날을 빠뜨리면 그날 저녁이 "불가"가 됩니다.
- 운영시간을 시설 파일(`data/venues/`)에만 맡기려면 `scheduleType`을 `"unknown"`으로 두고 7개 요일을 `{ "isOpen": false, "intervals": [] }`로 씁니다.
  이때 `placeName`이 시설 이름·별칭과 맞아 시설에 연결되어야 합니다. 연결되지 않으면 늘 "확인 필요"가 나옵니다.
- 고친 뒤 `npm run validate`로 검사합니다.

### 보충 후보 찾기 (한국문화정보원 한눈에보는문화정보)

출처: 한국문화정보원 한눈에보는문화정보 (공공데이터포털, 이용허락범위 제한 없음).
**`manual.json` 보충 후보를 찾는 데만 쓰고 자동 수집하지 않습니다.** 배포 워크플로는 이 API를 부르지 않습니다.

- 서울시 API에 없는 종로구·중구 전시 중 `data/venues/`의 시설에 연결되는 것만 후보로 뽑습니다.
  이 API는 운영시간·휴관·입장 마감을 주지 않아서, 시설 운영시간으로 판정할 수 있는 전시만 다룹니다.
- 우선순위는 `auto.json` > `manual.json` > 이 API입니다. 같은 전시(제목·기간·시설이 같음)가 앞쪽에 있으면 "이미 있음"으로 둡니다.
- 결과는 `review/kcisa/`에만 씁니다(`candidates.md`, `candidates.json`, `manual-draft.json`). `data/`는 고치지 않습니다.
  사람이 공식 사이트에서 운영시간·휴관을 확인한 뒤 초안을 `manual.json`에 옮기고 `npm run validate`로 검사합니다.

```powershell
$env:KCISA_API_KEY = "<발급받은 키>"
npx tsx scripts/fetch-kcisa-candidates.ts            # API 호출 → review/kcisa/
npx tsx scripts/fetch-kcisa-candidates.ts --offline  # 네트워크 없이 review/kcisa/ 샘플 XML로 → review/kcisa/offline/
```

키는 환경 변수 `KCISA_API_KEY`에서만 읽습니다(`.env`를 읽지 않음). 일일 호출 한도는 10000회입니다.

### 수집 스크립트 실행

```bash
npx tsx scripts/fetch-exhibitions.ts   # data/exhibitions/auto.json 갱신
npx tsx scripts/fetch-holidays.ts      # data/holidays/holidays.json 갱신
```

## 데이터 출처와 이용 조건

| 출처 | 쓰는 곳 | 이용 조건 |
| --- | --- | --- |
| 서울 열린데이터광장 문화행사 정보 | 전시 목록·운영시간 문구 (`auto.json`) | 각 제공처의 이용 조건을 따름 |
| 공공데이터포털 특일 정보 | 공휴일 (`holidays.json`) | 각 제공처의 이용 조건을 따름 |
| 한국문화정보원 한눈에보는문화정보 (공공데이터포털) | `manual.json` 보충 후보 (수동) | 이용허락범위 제한 없음 |
| 각 시설 공식 안내 | 시설 운영시간·휴관 (`data/venues/`, `source`·`verified` 기록) | 각 제공처의 이용 조건을 따름 |
| 카카오맵 JavaScript SDK, 카카오 로컬 REST API | 지도, 장소 검색·링크, 시설 장소 ID 후보 (수동) | 각 제공처의 이용 조건을 따름 |
| 카카오맵 「시간별 방문자 데이터」 | 방문자 참고 그래프 (`kakao-visitors.json`) | 각 제공처의 이용 조건을 따름 |
| Supabase | 공유 별점·태그·메모 저장 | 각 제공처의 이용 조건을 따름 |

시간별 방문자 그래프의 값은 카카오맵 「시간별 방문자 데이터」 그래프에서 옮긴 근사값(2026-11-30, 6곳)이며, 서울 열린데이터광장의 서울 생활인구(250m 격자, 내국인) 데이터를 열어 시간대별 패턴과 비교해 참고 자료로 활용했습니다. 생활인구 데이터는 화면과 판정 계산에는 쓰지 않았습니다. 방문자 그래프는 참고용이며 판정에 쓰지 않습니다.

data/reviews/seed.json은 시연을 위해 팀이 작성한 예시 기록(182건, 30개 전시)입니다. 실제 관람객 기록이 아니며, 화면에는 항상 '예시'로 표시하고 서버에 넣거나 공유하지 않습니다. 실제 관람객 기록이 부족할 때는 예시 별점이 맞춤 추천의 인기순 보충에 반영될 수 있습니다.

## 자동 수집과 배포

`.github/workflows/deploy.yml` 하나가 수집과 배포를 함께 합니다.

| 항목 | 내용 |
| --- | --- |
| 실행 시점 | `main`에 머지될 때, 매일 05:17(KST, cron `17 20 * * *` UTC), 수동 실행(workflow_dispatch) |
| 1. 수집 | 전시·공휴일을 새로 수집. 실패한 쪽은 저장소에 있는 파일을 그대로 씀 |
| 2. 검사 | `scripts/validate-data.ts`로 `schema/` 형식 검사. 어긋나면 `data/`를 저장소 값으로 되돌려 다시 검사하고, 그래도 어긋나면 배포하지 않음 |
| 3. 0건 검사 | 전시가 0건이면 저장소의 전시 파일을 씀 |
| 4. 기록 | 실행 요약(Summary)에 수집 결과, `collected-data` 아티팩트(`data/`, **7일 보관**) |
| 5. 배포 | 빌드해서 GitHub Pages에 배포 (base `/onjeonsi/`, `HashRouter`) |

봇은 `main`에 커밋하지 않습니다(`main`은 보호 브랜치라 봇의 push가 GH006으로 거부됩니다).
그래서 매일 수집한 데이터는 그날 배포에만 쓰이고, 저장소의 `data/`는 자동으로 바뀌지 않습니다.
저장소의 `data/`를 갱신하려면 `collected-data` 아티팩트를 받거나 로컬에서 수집 스크립트를 돌려 PR로 올립니다.

## Supabase 설정

공유 별점·관람 시간·태그·공개 메모는 Supabase를 씁니다. 자세한 절차는 [docs/supabase/README.md](docs/supabase/README.md)를 봅니다.

1. Authentication 설정에서 **Anonymous sign-ins(익명 로그인)를 켭니다.**
2. 새 프로젝트는 SQL Editor에서 [docs/supabase/schema.sql](docs/supabase/schema.sql) 하나만 실행합니다(테이블 `shared_ratings`, RLS, RPC 3개).
3. `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`를 `.env`(로컬)와 저장소 Variables(배포)에 넣습니다.

## 검증

| 항목 | 결과 |
| --- | --- |
| 자동 테스트 | 40개 파일, 1,253개 모두 통과 (2026-12-02 기준, `npm test`) |
| 판정 시나리오 | 기능명세 F-05 인수 기준 S01~S69 (`src/engine/scenarios.test.ts`, 고정 데이터) |
| 데이터 형식 | `npm run validate` (CI에서도 배포 전 실행) |

판정 정확도: 틀린 '가능'이 나오기 쉬운 쪽으로 고른 표본 20건 중 공식 안내로 정답을 정할 수 있는 19건을 사람이 채점했습니다(2026-11-29). 엔진 수정 전 84%(16/19) → 수정 후 89%(17/19)이며, '가능'·'불가'로 답한 17건은 모두 맞았고 틀린 '가능'은 0건입니다. 나머지 2건은 '확인 필요'로 답했습니다.

## 개인정보 (관람 기록·익명 공유·공개 메모)

- 관람 기록(날짜·별점·관람 시간·메모·태그)과 **북마크**는 브라우저 localStorage에만 저장합니다. 다른 기기로는 내보내기·가져오기로만 옮길 수 있습니다.
- 기록마다 "별점·실제 관람 시간·태그 익명 공유"에 동의하면 그 값만 Supabase `shared_ratings`에
  익명 로그인 id로 올라갑니다. 날짜는 보내지 않습니다.
- 공유한 값은 통계로만 보입니다: 별점·관람 시간은 전시·시설별 3건 이상일 때, **사용자 태그는 서로 다른 사용자 2명 이상이 단 것만** 보입니다.
- **메모는 사용자가 따로 "메모 익명 공개"에 동의한 경우에만** 공개됩니다(공유 동의가 켜진 기록만 켤 수 있고,
  기본은 꺼짐). 링크(`http://`·`https://`·`www.`)나 전화번호 형태가 있거나 300자를 넘는 메모는
  브라우저와 서버 양쪽에서 막습니다. 공유를 끄거나 기록을 지우면 서버 행이 지워져 메모도 함께 사라지고,
  메모 공개만 끄면 `memo`가 `null`로 바뀝니다. 예전 기록 올리기로는 메모가 공개되지 않습니다.
- **내보내기 파일에는 메모가 포함됩니다.** 파일을 다른 사람에게 줄 때 주의하세요.
- **가져온 기록은 익명 공유와 메모 공개가 꺼진 상태로 들어옵니다.** 가져오기만으로는 서버에 아무것도 보내지 않습니다.
- 전시 상세의 '관람객 메모'는 `get_exhibition_memos`로 메모와 별점만, 전시별 **최신 50개**까지 받습니다. **작성자(user id)·날짜는 없습니다.**
- '관람 메모 [예시]' 구역의 메모는 팀이 시연을 위해 작성한 예시 글이며 **실제 관람객 후기가 아닙니다.**
- **신고 기능은 없습니다.** 문제 있는 공개 메모는 운영자가 Supabase 대시보드에서 해당 행의 `memo`를 `null`로 바꿔 내립니다
  (별점·관람 시간·태그 공유는 그대로 남습니다).
  - Table editor: `shared_ratings`에서 행을 찾아 `memo` 칸을 `NULL`로 바꿉니다.
  - SQL editor:
    ```sql
    update shared_ratings set memo = null where exhibition_id = '…' and memo like '…';
    ```

## 알려진 한계

| 한계 | 내용 |
| --- | --- |
| 저장소 데이터는 자동 갱신되지 않음 | 매일 수집 결과는 그날 배포에만 쓰이고, 저장소 `data/`는 사람이 PR로 갱신 |
| 시설 데이터가 적음 | 시설 10곳뿐. 시설에 연결되지 않은 전시는 전시 문구만으로 판정하거나 '확인 필요' |
| 입장 마감 가정 | 입장 마감 정보가 없으면 폐관 시각을 입장 마감으로 봄 → 폐관 직전 도착이 '가능'으로 나올 수 있음(화면에 "입장 마감 정보 없음" 표시) |
| 지난 시각 판정 | 사용자가 지난 시각을 직접 고르면 그대로 판정함 |
| 해석기가 못 읽는 문구 | "홈페이지 참고"처럼 정보가 없는 문구는 '확인 필요'. "17:30까지 입장가능" 같은 표현을 못 읽으면 폐관 기준 입장 마감이 됨 |
| 방문자 그래프 고정 | 2026-11-30 한 번 옮긴 근사값, 6곳만 |
| 공개 메모 신고 없음 | 운영자가 직접 `memo`를 지워야 함 |

## 폴더 구조

```
.github/workflows/   수집·검사·배포 (deploy.yml)
data/                exhibitions/ holidays/ venues/ visitors/ reviews/ venue-links.json
docs/supabase/       Supabase 전체 스키마(schema.sql)와 SQL 변경 기록
schema/              data/·내보내기 파일 JSON Schema
scripts/             수집·정제·검사·보조 도구 (tsx)
src/
  engine/            판정 엔진 (순수 함수, README 있음)
  lib/               카탈로그·해석기·아카이브·공유·추천
  pages/             화면 5개
  components/        상세 창·카드·북마크·메모·그래프
  types/             공용 타입
public/              정적 이미지
```

## 작업 규칙

- 기능별 브랜치를 만들고 PR로 올립니다. `main`에 직접 푸시하지 않습니다.
- 머지 전 팀원 1명이 리뷰합니다.
- 공용 파일(`package.json`, `index.html`, `src/types/`)을 고칠 때는 PR 본문에 적습니다.
- 소스 파일은 UTF-8로 저장합니다.

## 팀

| 이름 | 역할 | GitHub |
| --- | --- | --- |
| 임종민 | 판정 엔진·판정 규칙·공용 타입, 저장소 관리 | [phiocdo](https://github.com/phiocdo) |
| 임찬희 | 화면 | [imchanhui](https://github.com/imchanhui) |
| 김일중 | 데이터 수집·CI·지도·운영시간 해석기 | [iljungkim1](https://github.com/iljungkim1) |
| 김민제 | 시설 데이터·관람 기록장(아카이브) | [21kjminje](https://github.com/21kjminje) |

## 사용한 오픈소스

직접 의존성(`package.json`) 19개, 라이선스는 `node_modules/<패키지>/package.json`의 `license` 기준(2026-12-02): MIT 18개, Apache-2.0 1개.

| 이름 | 용도 | 라이선스 |
| --- | --- | --- |
| react, react-dom | UI | MIT |
| react-router-dom | 해시 라우팅 | MIT |
| @supabase/supabase-js | 공유 별점·태그·메모 클라이언트, 익명 로그인 | MIT |
| ajv | JSON Schema 검사 (`data/`, 내보내기 파일) | MIT |
| typescript | 타입 검사·빌드 | Apache-2.0 |
| vite | 개발 서버·빌드 | MIT |
| @vitejs/plugin-react | Vite React 플러그인 | MIT |
| vitest | 테스트 | MIT |
| tsx | TS 스크립트 실행 | MIT |
| eslint, @eslint/js | 린트 | MIT |
| typescript-eslint | TS 린트 | MIT |
| eslint-plugin-react-hooks | Hooks 린트 규칙 | MIT |
| eslint-plugin-react-refresh | Fast Refresh 린트 규칙 | MIT |
| globals | 린트용 전역 변수 정의 | MIT |
| @types/node, @types/react, @types/react-dom | 타입 정의 | MIT |

전이 의존성의 라이선스는 따로 집계하지 않았습니다.

## AI 활용

개발 과정에서 AI 도구(Anthropic Claude, Claude Code)를 코드 리뷰, 구현 보조, 테스트 작성, 문서 작성에 사용했습니다. 모든 변경은 팀원이 검토한 뒤 PR로 머지했습니다.

## 라이선스

[MIT](LICENSE). 수집 데이터·카카오 지도 등 외부 데이터·서비스는 각 제공처의 조건을 따르며 MIT 적용 대상이 아닙니다.
