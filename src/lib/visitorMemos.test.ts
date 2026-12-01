import { describe, expect, it } from 'vitest';
import seedJson from '../../data/reviews/seed.json';
import { fromSeedReview, getRatingSummary, type SeedReviewInput } from './ratings';
import { buildExampleMemos, memosFor, pickVisitorMemos } from './visitorMemos';

const r = (exhibitionId: string, rating: number, memo?: unknown, venueId = 'v1'): SeedReviewInput =>
  ({ exhibitionId, venueId, rating, visitMinutes: 60, memo }) as SeedReviewInput;

describe('buildExampleMemos / memosFor', () => {
  it('별점 높은 순, 같으면 원래 순서', () => {
    const source = buildExampleMemos([
      r('e1', 3, '가'),
      r('e1', 5, '나'),
      r('e1', 4, '다'),
      r('e1', 5, '라'),
      r('e1', 3, '마'),
    ]);
    expect(memosFor('e1', source).map((m) => m.text)).toEqual(['나', '라', '다', '가', '마']);
  });

  it('모든 메모는 kind example, 별점을 그대로 담는다', () => {
    const source = buildExampleMemos([r('e1', 4, '좋았어요')]);
    expect(memosFor('e1', source)).toEqual([{ text: '좋았어요', rating: 4, kind: 'example' }]);
  });

  it('다른 전시 메모는 섞이지 않는다 (같은 시설이어도 합치지 않음)', () => {
    const source = buildExampleMemos([r('e1', 5, 'e1 메모'), r('e2', 5, 'e2 메모', 'v1'), r('e3', 4, 'e3 메모', 'v2')]);
    expect(memosFor('e1', source).map((m) => m.text)).toEqual(['e1 메모']);
    expect(memosFor('e2', source).map((m) => m.text)).toEqual(['e2 메모']);
    expect(memosFor('없는 전시', source)).toEqual([]);
  });

  it('빈 메모·공백만·문자열 아닌 값·메모 없음은 뺀다, 앞뒤 공백은 정리', () => {
    const source = buildExampleMemos([
      r('e1', 5, ''),
      r('e1', 5, '   '),
      r('e1', 5, 123),
      r('e1', 5),
      r('e1', 4, '  남는 메모  '),
    ]);
    expect(memosFor('e1', source)).toEqual([{ text: '남는 메모', rating: 4, kind: 'example' }]);
  });

  it('메모가 하나도 없는 전시는 목록에 없다', () => {
    const source = buildExampleMemos([r('e1', 5, ''), r('e1', 4)]);
    expect(source.has('e1')).toBe(false);
  });

  it('별점이 1~5 정수가 아니면 뺀다', () => {
    const source = buildExampleMemos([r('e1', 0, 'a'), r('e1', 6, 'b'), r('e1', 4.5, 'c'), r('e1', 1, 'd')]);
    expect(memosFor('e1', source).map((m) => m.text)).toEqual(['d']);
  });

  it('기본 출처는 seed.json: 각 메모는 그 전시의 seed 기록에서 온다', () => {
    const seed = seedJson as SeedReviewInput[];
    for (const id of new Set(seed.map((s) => s.exhibitionId))) {
      const own = seed.filter((s) => s.exhibitionId === id && typeof s.memo === 'string' && s.memo.trim());
      const memos = memosFor(id);
      expect(memos).toHaveLength(own.length);
      for (const m of memos) expect(own.some((s) => s.memo!.trim() === m.text && s.rating === m.rating)).toBe(true);
    }
  });
});

describe('memo는 별점 집계에 영향을 주지 않는다', () => {
  it('fromSeedReview는 memo를 옮기지 않는다', () => {
    const rec = fromSeedReview({ ...r('e1', 4, '메모'), tags: ['공예'] });
    expect(rec).toEqual({ exhibitionId: 'e1', venueId: 'v1', rating: 4, visitMinutes: 60 });
    expect(rec).not.toHaveProperty('memo');
  });

  it('memo가 있어도 없어도 getRatingSummary 결과가 같다', () => {
    const withMemo = [r('e1', 5, '가'), r('e1', 4, '나'), r('e1', 3, '다')];
    const without: SeedReviewInput[] = withMemo.map((s) => ({
      exhibitionId: s.exhibitionId,
      venueId: s.venueId,
      rating: s.rating,
      visitMinutes: s.visitMinutes,
    }));
    const a = getRatingSummary('e1', 'v1', { seed: withMemo.map(fromSeedReview) });
    const b = getRatingSummary('e1', 'v1', { seed: without.map(fromSeedReview) });
    expect(a).toEqual(b);
    expect(a).toMatchObject({ level: 'seed', count: 3, averageRating: 4, label: '예시 기록' });
  });
});

describe('pickVisitorMemos (상세 창에 보여 줄 메모 고르기)', () => {
  const source = buildExampleMemos([r('e1', 5, '예시 메모')]);
  const shared = [
    { memo: '관람객 메모 1', stars: 4 },
    { memo: '관람객 메모 2', stars: 2 },
  ];

  const sharedMemos = [
    { text: '관람객 메모 1', rating: 4, kind: 'shared' },
    { text: '관람객 메모 2', rating: 2, kind: 'shared' },
  ];
  const exampleMemos = [{ text: '예시 메모', rating: 5, kind: 'example' }];

  it('공개 메모만 있고 seed가 아니면 관람객 메모 구역만 (받은 순서 그대로)', () => {
    for (const level of ['exhibition', 'venue', 'none', undefined] as const) {
      expect(pickVisitorMemos('e1', level, shared, source)).toEqual([{ kind: 'shared', memos: sharedMemos }]);
    }
  });

  it('공개 메모 + seed 메모면 두 구역 모두, 순서는 관람객 메모 → 예시, 구역끼리 섞이지 않는다', () => {
    const sections = pickVisitorMemos('e1', 'seed', shared, source);
    expect(sections).toEqual([
      { kind: 'shared', memos: sharedMemos },
      { kind: 'example', memos: exampleMemos },
    ]);
    for (const section of sections) expect(section.memos.every((m) => m.kind === section.kind)).toBe(true);
  });

  it('공개 메모 0개 + seed면 예시 구역만', () => {
    expect(pickVisitorMemos('e1', 'seed', [], source)).toEqual([{ kind: 'example', memos: exampleMemos }]);
  });

  it('공개 메모 0개 + seed가 아니면 아무 구역도 없다', () => {
    for (const level of ['exhibition', 'venue', 'none', undefined] as const) {
      expect(pickVisitorMemos('e1', level, [], source)).toEqual([]);
    }
  });

  it('받는 중(undefined)이면 예시 구역만 지금 조건 그대로', () => {
    expect(pickVisitorMemos('e1', 'seed', undefined, source)).toEqual([{ kind: 'example', memos: exampleMemos }]);
    expect(pickVisitorMemos('e1', 'exhibition', undefined, source)).toEqual([]);
  });

  it('다른 전시의 seed 메모는 섞이지 않는다', () => {
    const two = buildExampleMemos([r('e1', 5, '예시 메모'), r('e2', 3, '다른 전시 메모')]);
    expect(pickVisitorMemos('e1', 'seed', shared, two)).toEqual([
      { kind: 'shared', memos: sharedMemos },
      { kind: 'example', memos: exampleMemos },
    ]);
    expect(pickVisitorMemos('없는 전시', 'seed', [], two)).toEqual([]);
    expect(pickVisitorMemos('없는 전시', 'seed', shared, two)).toEqual([{ kind: 'shared', memos: sharedMemos }]);
  });

  it('공개 메모에는 작성자·날짜가 없다 (text·rating·kind만)', () => {
    const sections = pickVisitorMemos('e1', 'seed', shared, source);
    for (const m of sections[0].memos) expect(Object.keys(m).sort()).toEqual(['kind', 'rating', 'text']);
  });
});
