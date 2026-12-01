-- 온전시 Supabase 전체 스키마
-- 2026-12-02 운영 프로젝트 대시보드에서 추출한 정의를 재구성한 것이다.
-- 새 Supabase 프로젝트의 SQL Editor에서 한 번 실행한다.
-- 실행 전 Authentication 설정에서 Anonymous sign-ins를 켠다(익명 로그인 사용자는 authenticated 역할).
-- 메모 관련(memo 컬럼, shared_ratings_memo_check, get_exhibition_memos)은 2026-12-01-shared-memos.sql로 추가된 것이며 여기에 이미 포함되어 있다.

-- 태그 검사: 최대 5개, 각 1~15자
create or replace function public.valid_tags(t text[])
returns boolean language sql immutable as $$
  select coalesce(cardinality(t), 0) <= 5
     and not exists (select 1 from unnest(t) as x where char_length(x) not between 1 and 15)
$$;

-- 공유 기록: (전시, 익명 사용자)마다 한 행. 관람 날짜·작성자 이름은 저장하지 않는다.
create table if not exists public.shared_ratings (
  exhibition_id text not null check (char_length(exhibition_id) between 1 and 64),
  venue_id      text check (venue_id is null or char_length(venue_id) <= 64),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  stars         smallint not null check (stars between 1 and 5),
  minutes       smallint not null check (minutes between 10 and 480),
  updated_at    timestamptz not null default now(),
  tags          text[] not null default '{}'::text[] check (public.valid_tags(tags)),
  memo          text,
  primary key (exhibition_id, user_id),
  constraint shared_ratings_memo_check check (
    memo is null or (
      char_length(memo) between 1 and 300
      and memo !~* '(https?://|www\.)'
      and memo !~ '0\d{1,2}[- .]?\d{3,4}[- .]?\d{4}'
    )
  )
);

-- 행 단위 보안: 로그인한(익명 포함) 사용자는 자기 행만 읽고 쓴다. anon 정책은 없으므로 anon은 행에 접근할 수 없다.
alter table public.shared_ratings enable row level security;

create policy "own select" on public.shared_ratings
  for select to authenticated using (user_id = auth.uid());
create policy "own insert" on public.shared_ratings
  for insert to authenticated with check (user_id = auth.uid());
create policy "own update" on public.shared_ratings
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own delete" on public.shared_ratings
  for delete to authenticated using (user_id = auth.uid());

-- 통계: 3건 이상인 전시·시설만 (평균 별점, 관람 시간 중앙값)
create or replace function public.get_rating_stats()
returns table(scope text, id text, count integer, avg_stars numeric, median_minutes integer)
language sql stable security definer set search_path to 'public' as $$
  select 'exhibition', exhibition_id, count(*)::int, round(avg(stars), 1),
         round(percentile_cont(0.5) within group (order by minutes))::int
  from shared_ratings group by exhibition_id having count(*) >= 3
  union all
  select 'venue', venue_id, count(*)::int, round(avg(stars), 1),
         round(percentile_cont(0.5) within group (order by minutes))::int
  from shared_ratings where venue_id is not null group by venue_id having count(*) >= 3;
$$;

-- 태그: 서로 다른 사용자 2명 이상이 단 태그만
create or replace function public.get_tag_stats()
returns table(exhibition_id text, tag text, users integer)
language sql stable security definer set search_path to 'public' as $$
  select r.exhibition_id, t.tag, count(distinct r.user_id)::int as users
  from shared_ratings r
  cross join lateral unnest(r.tags) as t(tag)
  group by r.exhibition_id, t.tag
  having count(distinct r.user_id) >= 2
  order by r.exhibition_id, users desc, t.tag
$$;

-- 공개 메모: 메모 공개에 동의한 행의 메모·별점만, 최신 50개 (작성자·날짜는 반환하지 않음)
create or replace function public.get_exhibition_memos(p_exhibition_id text)
returns table(memo text, stars smallint)
language sql stable security definer set search_path to 'public' as $$
  select r.memo, r.stars
  from shared_ratings r
  where r.exhibition_id = p_exhibition_id
    and r.memo is not null
  order by r.updated_at desc
  limit 50
$$;

grant execute on function public.get_rating_stats() to anon, authenticated;
grant execute on function public.get_tag_stats() to anon, authenticated;
grant execute on function public.get_exhibition_memos(text) to anon, authenticated;

-- (선택) Supabase 기본 권한 중 API로 쓰지 않는 테이블 권한 회수
-- revoke truncate, references, trigger on public.shared_ratings from anon, authenticated;
