/**
 * 상세 창 '관람 메모' 구역(src/components/VisitorMemos.tsx)에 보여 줄 메모.
 *
 * - kind 'example': 시연용 예시 기록(data/reviews/seed.json)의 memo
 * - kind 'shared': 관람객이 익명 공개에 동의한 메모(서버 get_exhibition_memos, sharedRatings.ts fetchExhibitionMemos).
 *   작성자·날짜는 받지도 보여 주지도 않는다.
 * 고르는 규칙은 pickVisitorMemos: 공개 메모 구역(있을 때) → 예시 메모 구역(예시 기록 level 'seed'일 때). 두 구역은 섞지 않는다.
 */
import seedJson from '../../data/reviews/seed.json';
import type { RatingLevel, SeedReviewInput } from './ratings';
import type { ExhibitionMemo } from './sharedRatings';

export type VisitorMemoKind = 'example' | 'shared';

export type VisitorMemo = {
  text: string;
  // 1~5 정수
  rating: number;
  kind: VisitorMemoKind;
};

/**
 * 시드 기록 → 전시 id별 예시 메모 목록.
 * 빈 메모(공백만 있는 것 포함)·별점이 1~5 정수가 아닌 기록은 뺀다.
 * 별점 높은 순, 같으면 seed.json 순서(Array.prototype.sort는 안정 정렬).
 * 시설 단위로 합치지 않는다: 각 목록에는 그 전시 자신의 기록만 들어간다.
 */
export function buildExampleMemos(seed: readonly SeedReviewInput[]): Map<string, VisitorMemo[]> {
  const out = new Map<string, VisitorMemo[]>();
  for (const r of seed) {
    if (!r || typeof r.exhibitionId !== 'string') continue;
    const text = typeof r.memo === 'string' ? r.memo.trim() : '';
    if (!text) continue;
    if (!Number.isInteger(r.rating) || r.rating < 1 || r.rating > 5) continue;
    const list = out.get(r.exhibitionId) ?? [];
    list.push({ text, rating: r.rating, kind: 'example' });
    out.set(r.exhibitionId, list);
  }
  for (const list of out.values()) list.sort((a, b) => b.rating - a.rating);
  return out;
}

const SEED_MEMOS: ReadonlyMap<string, readonly VisitorMemo[]> = buildExampleMemos(seedJson as SeedReviewInput[]);

const NONE: readonly VisitorMemo[] = [];

/** 그 전시 자신의 예시 메모 (별점 높은 순, 같으면 seed.json 순서). 없으면 빈 배열 */
export function memosFor(
  exhibitionId: string,
  source: ReadonlyMap<string, readonly VisitorMemo[]> = SEED_MEMOS,
): readonly VisitorMemo[] {
  return source.get(exhibitionId) ?? NONE;
}

/** 서버 공개 메모 → 화면 메모 (kind 'shared', 받은 순서 = 최신순) */
export function toSharedMemos(rows: readonly ExhibitionMemo[]): VisitorMemo[] {
  return rows.map((r) => ({ text: r.memo, rating: r.stars, kind: 'shared' }));
}

/** 메모 구역 하나. 한 구역에는 한 종류(kind)의 메모만 들어간다 */
export type VisitorMemoSection = { kind: VisitorMemoKind; memos: readonly VisitorMemo[] };

/**
 * 상세 창에 보여 줄 메모 구역들을 고른다. 순서는 항상 관람객 메모(shared) → 예시(example).
 * - 구역 'shared': 공개 메모가 1개 이상일 때만 (받는 중(undefined)이면 없음)
 * - 구역 'example': 별점 요약이 예시 기록(level 'seed')이고 그 전시 자신의 예시 메모가 1개 이상일 때.
 *   공개 메모가 있어도 숨기지 않는다
 * - 둘 다 없으면 빈 배열 (아무것도 그리지 않는다)
 */
export function pickVisitorMemos(
  exhibitionId: string,
  level: RatingLevel | undefined,
  shared: readonly ExhibitionMemo[] | undefined,
  source: ReadonlyMap<string, readonly VisitorMemo[]> = SEED_MEMOS,
): VisitorMemoSection[] {
  const sections: VisitorMemoSection[] = [];
  if (shared && shared.length > 0) sections.push({ kind: 'shared', memos: toSharedMemos(shared) });
  const examples = level === 'seed' ? memosFor(exhibitionId, source) : NONE;
  if (examples.length > 0) sections.push({ kind: 'example', memos: examples });
  return sections;
}
