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

  it('공개 메모가 있으면 공개 메모만 (kind shared, 받은 순서 그대로), 예시 메모는 숨긴다', () => {
    for (const level of ['seed', 'exhibition', 'venue', 'none', undefined] as const) {
      const pick = pickVisitorMemos('e1', level, shared, source);
      expect(pick?.kind).toBe('shared');
      expect(pick?.memos).toEqual([
        { text: '관람객 메모 1', rating: 4, kind: 'shared' },
        { text: '관람객 메모 2', rating: 2, kind: 'shared' },
      ]);
      expect(pick?.memos.some((m) => m.kind === 'example')).toBe(false);
    }
  });

  it('공개 메모가 0개면 level seed일 때만 예시 메모', () => {
    expect(pickVisitorMemos('e1', 'seed', [], source)).toEqual({ kind: 'example', memos: [{ text: '예시 메모', rating: 5, kind: 'example' }] });
    expect(pickVisitorMemos('e1', 'exhibition', [], source)).toBeNull();
    expect(pickVisitorMemos('e1', 'venue', [], source)).toBeNull();
    expect(pickVisitorMemos('e1', undefined, [], source)).toBeNull();
  });

  it('받는 중(undefined)이면 지금처럼 예시 조건 그대로', () => {
    expect(pickVisitorMemos('e1', 'seed', undefined, source)?.kind).toBe('example');
    expect(pickVisitorMemos('e1', 'exhibition', undefined, source)).toBeNull();
  });

  it('공개 메모도 예시 메모도 없으면 null', () => {
    expect(pickVisitorMemos('없는 전시', 'seed', [], source)).toBeNull();
  });

  it('공개 메모에는 작성자·날짜가 없다 (text·rating·kind만)', () => {
    const pick = pickVisitorMemos('e1', 'seed', shared, source);
    for (const m of pick?.memos ?? []) expect(Object.keys(m).sort()).toEqual(['kind', 'rating', 'text']);
  });
});
