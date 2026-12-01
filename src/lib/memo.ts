/**
 * 관람 메모 익명 공개 검사.
 *
 * 기록의 메모(VisitRecord.note)는 사용자가 '메모 공개'에 따로 동의한 경우(memoShared)에만 서버로 보낸다.
 * 보내기 전에 normalizeSharedMemo로 정리·검사하고, 통과하지 못하면 메모 대신 null을 보낸다.
 * 서버(public.shared_ratings.memo 검사)도 같은 규칙으로 한 번 더 막는다.
 */

/** 공개 메모 최대 글자 수 (서버 검사: char_length(memo) between 1 and 300) */
export const SHARED_MEMO_MAX = 300;

// 아래 두 정규식은 Supabase shared_ratings.memo 검사(SQL)와 같은 규칙이다. 한쪽을 바꾸면 다른 쪽도 바꾼다.
// - 링크: 'http://', 'https://', 'www.' 를 포함하면 안 된다 (대소문자 무시)
/** 링크 검사. SQL 검사(memo에 http:// · https:// · www. 포함 불가)와 같다 */
export const MEMO_LINK_RE = /https?:\/\/|www\./i;
// - 전화번호: 0으로 시작하는 2~3자리 - 3~4자리 - 4자리. 구분자는 '-', 공백, '.' 또는 없음
/** 전화번호 검사. SQL 검사(0[0-9]{1,2}[-. ]?[0-9]{3,4}[-. ]?[0-9]{4} 형태 포함 불가)와 같다 */
export const MEMO_PHONE_RE = /0[0-9]{1,2}[-. ]?[0-9]{3,4}[-. ]?[0-9]{4}/;

/** shareRating 실패 이유: 서버가 memo 검사(링크·전화번호·글자 수)로 행을 거부했다 */
export const MEMO_REJECTED = 'memo_rejected';

export type SharedMemoProblem = 'empty' | 'too-long' | 'link' | 'phone';

export const SHARED_MEMO_PROBLEM_MESSAGE: Record<SharedMemoProblem, string> = {
  empty: '공개할 메모가 비어 있어요.',
  'too-long': `공개할 메모는 ${SHARED_MEMO_MAX}자까지예요.`,
  link: '메모에 링크(http·www)가 있어 공개할 수 없어요.',
  phone: '메모에 전화번호가 있어 공개할 수 없어요.',
};

/**
 * 공개용으로 정리한 메모 (검사 전). 줄바꿈을 \n으로 맞추고, 앞뒤 공백을 지우고,
 * 빈 줄이 3줄을 넘게 이어지면 3줄로 줄인다. 그 밖의 연속 공백·줄바꿈은 그대로 둔다.
 */
export function cleanSharedMemo(text: unknown): string {
  if (typeof text !== 'string') return '';
  return text
    .replace(/\r\n?/g, '\n')
    .trim()
    .replace(/\n(?:[^\S\n]*\n){4,}/g, '\n\n\n\n');
}

/** 글자 수 (서버 char_length와 같게 코드 포인트로 센다) */
export function memoLength(text: string): number {
  return [...text].length;
}

/** 공개할 수 없는 이유. 공개할 수 있으면 null */
export function sharedMemoProblem(text: unknown): SharedMemoProblem | null {
  const memo = cleanSharedMemo(text);
  if (memo === '') return 'empty';
  if (memoLength(memo) > SHARED_MEMO_MAX) return 'too-long';
  if (MEMO_LINK_RE.test(memo)) return 'link';
  if (MEMO_PHONE_RE.test(memo)) return 'phone';
  return null;
}

/** 공개해도 되는 메모면 정리한 값, 아니면(빈 값·300자 초과·링크·전화번호·문자열 아님) null */
export function normalizeSharedMemo(text: unknown): string | null {
  return sharedMemoProblem(text) === null ? cleanSharedMemo(text) : null;
}
