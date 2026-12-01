-- 2026-12-01 메모 익명 공개 (feat/shared-memos)
-- Supabase SQL Editor에서 한 번 실행함. 앱은 동의한 메모만 보낸다.

alter table public.shared_ratings
  add column if not exists memo text;

alter table public.shared_ratings
  add constraint shared_ratings_memo_check check (
    memo is null or (
      char_length(memo) between 1 and 300
      and memo !~* '(https?://|www\.)'
      and memo !~ '0\d{1,2}[- .]?\d{3,4}[- .]?\d{4}'
    )
  );

create or replace function public.get_exhibition_memos(p_exhibition_id text)
returns table(memo text, stars smallint)
language sql
stable
security definer
set search_path = public
as $$
  select r.memo, r.stars
  from shared_ratings r
  where r.exhibition_id = p_exhibition_id
    and r.memo is not null
  order by r.updated_at desc
  limit 50
$$;

grant execute on function public.get_exhibition_memos(text) to anon, authenticated;

-- 되돌리기
-- drop function if exists public.get_exhibition_memos(text);
-- alter table public.shared_ratings drop constraint if exists shared_ratings_memo_check;
-- alter table public.shared_ratings drop column if exists memo;

-- 문제 글 내리기 (작성자 정보 없이 memo만 지움)
-- update public.shared_ratings set memo = null where exhibition_id = '<전시 id>' and memo like '%<문제 문장 일부>%';