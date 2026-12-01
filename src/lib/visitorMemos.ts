/**
 * 상세 창 '관람 메모' 구역(src/components/VisitorMemos.tsx)에 보여 줄 메모.
 *
 * 지금은 시연용 예시 기록(data/reviews/seed.json)의 memo만 쓴다(kind 'example').
 * 실제 사용자의 아카이브 기록 메모(VisitRecord.note)는 공유하지 않기로 했으므로 여기서 읽지 않는다.
 * 나중에 '동의한 사용자의 메모 익명 공유'를 붙이면 kind에 'shared'를 더하고, 출처를 따로 받아 합친다.
 */
import seedJson from '../../data/reviews/seed.json';
import type { SeedReviewInput } from './ratings';

export type VisitorMemoKind = 'example';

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
