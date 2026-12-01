import { describe, expect, it } from 'vitest';
import seedJson from '../../data/reviews/seed.json';
import type { SeedReviewInput } from './ratings';
import { MIN_EXAMPLE_TAG_COUNT, SEED_EXAMPLE_TAGS, SEED_RECORDS, buildExampleTagStats } from './seed';
import { MAX_TAGS, normalizeTags } from './userTags';

const r = (exhibitionId: string, tags?: unknown): SeedReviewInput =>
  ({ exhibitionId, venueId: 'v1', rating: 4, visitMinutes: 60, tags }) as SeedReviewInput;

describe('buildExampleTagStats', () => {
  it('normalizeTags로 정리해서 센다 (# 제거·영문 소문자·한 기록 안 중복은 한 번)', () => {
    const stats = buildExampleTagStats([r('e1', ['#공예', '공예', ' #DDP ']), r('e1', ['공예', 'ddp'])]);
    expect(stats.get('e1')).toEqual([
      { tag: '공예', count: 2 },
      { tag: 'ddp', count: 2 },
    ]);
  });

  it(`같은 전시에서 ${MIN_EXAMPLE_TAG_COUNT}건 미만인 태그는 뺀다`, () => {
    const stats = buildExampleTagStats([r('e1', ['공예', '조용함']), r('e1', ['공예']), r('e2', ['조용함'])]);
    expect(stats.get('e1')).toEqual([{ tag: '공예', count: 2 }]);
    expect(stats.has('e2')).toBe(false);
  });

  it('다른 전시의 태그는 합치지 않는다', () => {
    const stats = buildExampleTagStats([r('e1', ['공예']), r('e2', ['공예'])]);
    expect(stats.size).toBe(0);
  });

  it('건수 많은 순, 같으면 처음 나온 순서', () => {
    const stats = buildExampleTagStats([
      r('e1', ['a', 'b', 'c']),
      r('e1', ['a', 'b', 'c']),
      r('e1', ['c']),
    ]);
    expect(stats.get('e1')?.map((s) => s.tag)).toEqual(['c', 'a', 'b']);
  });

  it('tags가 없거나 잘못된 값이어도 깨지지 않는다', () => {
    expect(buildExampleTagStats([r('e1'), r('e1', 'not array'), r('e1', [1, null])]).size).toBe(0);
  });
});

describe('data/reviews/seed.json (시연용 예시 기록)', () => {
  const seed = seedJson as SeedReviewInput[];

  it('모든 기록이 별점 1~5 정수, 관람 시간 10~480 정수, 정리된 태그 최대 5개', () => {
    for (const s of seed) {
      expect(Number.isInteger(s.rating) && s.rating >= 1 && s.rating <= 5).toBe(true);
      expect(Number.isInteger(s.visitMinutes) && s.visitMinutes >= 10 && s.visitMinutes <= 480).toBe(true);
      expect(s.tags).toEqual(normalizeTags(s.tags));
      expect((s.tags ?? []).length).toBeLessThanOrEqual(MAX_TAGS);
      expect(typeof s.venueId).toBe('string');
    }
  });

  it('관람일 등 다른 필드는 없다 (memo는 선택, 있으면 빈 문자열이 아님)', () => {
    for (const s of seed) {
      const keys = Object.keys(s).filter((k) => k !== 'memo').sort();
      expect(keys).toEqual(['exhibitionId', 'rating', 'tags', 'venueId', 'visitMinutes']);
      const memo = (s as { memo?: unknown }).memo;
      if (memo !== undefined) expect(typeof memo === 'string' && memo.trim().length > 0).toBe(true);
    }
  });

  it('SEED_RECORDS에는 memo가 들어가지 않는다', () => {
    for (const rec of SEED_RECORDS) expect(rec).not.toHaveProperty('memo');
  });

  it('SEED_RECORDS에는 tags가 들어가지 않는다', () => {
    expect(SEED_RECORDS).toHaveLength(seed.length);
    for (const rec of SEED_RECORDS) expect(rec).not.toHaveProperty('tags');
  });

  it(`SEED_EXAMPLE_TAGS의 모든 태그는 ${MIN_EXAMPLE_TAG_COUNT}건 이상`, () => {
    for (const stats of SEED_EXAMPLE_TAGS.values()) {
      for (const s of stats) expect(s.count).toBeGreaterThanOrEqual(MIN_EXAMPLE_TAG_COUNT);
    }
  });
});
