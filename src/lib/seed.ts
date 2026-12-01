/**
 * 정적 시드 기록(data/reviews/seed.json)을 집계용 기록 형식으로 바꾼 것.
 * 전시 상세 창(OneExhibit.tsx)과 아카이브 추천(Archive.tsx)이 같은 값을 쓴다.
 *
 * seed.json은 시연용 예시 데이터다. 실제 사용자 기록이 아니며 서버(Supabase)에 넣지 않는다.
 * 화면에서는 별점·관람 시간을 '예시 기록'으로, 태그를 예시 태그 칩(ExhibitKeywords.tsx)으로 구분해 보여 준다.
 * 예시 태그(SEED_EXAMPLE_TAGS)는 키워드 칩 표시에만 쓴다. 맞춤 추천·비슷한 전시·공유 동기화에는 넣지 않는다.
 */
import seedJson from '../../data/reviews/seed.json';
import { fromSeedReview, type RatingRecord, type SeedReviewInput } from './ratings';
import { normalizeTags, type ExampleTagStat } from './userTags';

/** 예시 태그로 보여 줄 최소 건수: 같은 전시의 예시 기록에서 이만큼 이상 나온 태그만 */
export const MIN_EXAMPLE_TAG_COUNT = 2;

export const SEED_RECORDS: readonly RatingRecord[] = (seedJson as SeedReviewInput[]).map(fromSeedReview);

/**
 * 전시별 예시 태그 통계. 각 기록의 tags를 normalizeTags로 정리한 뒤(한 기록 안의 중복은 한 번),
 * 같은 전시에서 MIN_EXAMPLE_TAG_COUNT건 이상 나온 태그만 건수 많은 순(같으면 처음 나온 순서)으로 둔다.
 */
export function buildExampleTagStats(seed: readonly SeedReviewInput[]): Map<string, ExampleTagStat[]> {
  const counts = new Map<string, Map<string, number>>();
  for (const r of seed) {
    if (!r || typeof r.exhibitionId !== 'string') continue;
    let byTag = counts.get(r.exhibitionId);
    if (!byTag) {
      byTag = new Map();
      counts.set(r.exhibitionId, byTag);
    }
    for (const tag of normalizeTags(r.tags)) byTag.set(tag, (byTag.get(tag) ?? 0) + 1);
  }
  const out = new Map<string, ExampleTagStat[]>();
  for (const [exhibitionId, byTag] of counts) {
    const stats = [...byTag]
      .filter(([, count]) => count >= MIN_EXAMPLE_TAG_COUNT)
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count);
    if (stats.length) out.set(exhibitionId, stats);
  }
  return out;
}

/** 전시 id → 예시 태그 통계 (화면 키워드 칩 표시 전용) */
export const SEED_EXAMPLE_TAGS: ReadonlyMap<string, readonly ExampleTagStat[]> = buildExampleTagStats(
  seedJson as SeedReviewInput[],
);
