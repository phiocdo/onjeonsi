# docs/supabase

공유 별점·관람 시간·태그·공개 메모를 저장하는 Supabase 설정입니다.
Supabase를 설정하지 않아도 앱은 동작하며, 이때 공유 기능은 꺼집니다(`src/lib/supabase.ts`).

## 파일과 실행 순서

| 파일 | 내용 | 언제 실행 |
| --- | --- | --- |
| `schema.sql` | 전체 스키마: `shared_ratings` 테이블·RLS 정책, RPC `get_rating_stats`·`get_tag_stats`·`get_exhibition_memos` | **새 프로젝트는 이 파일 하나만** SQL Editor에서 한 번 실행 |
| `2026-12-01-shared-memos.sql` | 기존 프로젝트에 메모 공개(memo 컬럼·검사 제약·`get_exhibition_memos`)를 추가한 변경 기록 | 새 프로젝트에서는 실행하지 않음(`schema.sql`에 포함) |

## 설정 순서

1. Supabase 프로젝트를 만듭니다.
2. Authentication 설정에서 **Anonymous sign-ins를 켭니다**. 앱은 `signInAnonymously()`로 로그인하며, 익명 사용자는 `authenticated` 역할입니다.
3. SQL Editor에서 `schema.sql`을 실행합니다.
4. 클라이언트 환경 변수 두 개를 넣습니다(값은 저장소에 쓰지 않습니다).

| 변수 | 내용 | 로컬 | 배포(GitHub Actions) |
| --- | --- | --- | --- |
| `VITE_SUPABASE_URL` | 프로젝트 URL | `.env` | Repository **Variables** |
| `VITE_SUPABASE_ANON_KEY` | anon(공개) 키 | `.env` | Repository **Variables** |

**service_role 키는 클라이언트·저장소에 넣지 않습니다.** `VITE_`로 시작하는 값은 브라우저 번들에 그대로 들어갑니다.

## 공개 범위

| 대상 | 공개 조건 | 돌려주는 값 |
| --- | --- | --- |
| 테이블 `shared_ratings` | RLS로 자기 행만 읽고 씀. 다른 사람 행은 직접 읽을 수 없음 | — |
| 별점·관람 시간 통계 (`get_rating_stats`) | 전시·시설별 **3건 이상**일 때만 | 건수, 평균 별점, 관람 시간 중앙값 |
| 사용자 태그 (`get_tag_stats`) | 서로 다른 사용자 **2명 이상**이 단 태그만 | 전시 id, 태그, 사용자 수 |
| 공개 메모 (`get_exhibition_memos`) | 사용자가 **메모 공개에 동의한 것만**, 전시별 최신 50개 | 메모, 별점 (**작성자·날짜 없음**) |

관람 날짜와 작성자 이름은 서버에 저장하지 않습니다.

## 문제 메모 내리기

신고 기능은 없습니다. 운영자가 해당 행의 `memo`를 `null`로 바꿉니다(별점·관람 시간·태그 공유는 남음).
`2026-12-01-shared-memos.sql` 끝의 주석을 참고합니다.

```sql
update public.shared_ratings set memo = null
where exhibition_id = '<전시 id>' and memo like '%<문제 문장 일부>%';
```
