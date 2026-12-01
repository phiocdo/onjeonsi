import { describe, it, expect } from 'vitest';
import {
  fromVisitRecord,
  fromSeedReview,
  getRatingSummary,
  type RatingRecord,
} from './ratings';

const rec = (
  exhibitionId: string,
  venueId: string | null,
  rating: number,
  visitMinutes: number,
): RatingRecord => ({ exhibitionId, venueId, rating, visitMinutes });

describe('getRatingSummary 단계', () => {
  it('① shared의 그 전시가 3건 이상이면 exhibition', () => {
    const shared = [rec('e1', 'v1', 5, 60), rec('e1', 'v1', 4, 90), rec('e1', 'v1', 4, 30)];
    expect(getRatingSummary('e1', 'v1', { shared })).toEqual({
      level: 'exhibition',
      count: 3,
      averageRating: 4.3,
      medianMinutes: 60,
      label: '이 전시 기록 3건',
    });
  });

  it('② 그 전시가 모자라면 shared의 그 시설', () => {
    const shared = [rec('e1', 'v1', 5, 60), rec('e2', 'v1', 3, 40), rec('e3', 'v1', 4, 50)];
    const s = getRatingSummary('e1', 'v1', { shared });
    expect(s.level).toBe('venue');
    expect(s.label).toBe('이 시설 기록 3건');
    expect(s.averageRating).toBe(4);
    expect(s.medianMinutes).toBe(50);
  });

  it('③ shared가 모자라면 seed의 그 전시', () => {
    const seed = [rec('e1', 'v1', 3, 20), rec('e1', 'v1', 3, 40), rec('e1', 'v1', 4, 60)];
    const s = getRatingSummary('e1', 'v1', { shared: [], seed });
    expect(s).toMatchObject({ level: 'seed', count: 3, label: '예시 기록', averageRating: 3.3 });
  });

  it('③ seed의 그 전시가 없으면 seed의 그 시설', () => {
    const seed = [rec('e2', 'v1', 5, 20), rec('e3', 'v1', 5, 40), rec('e4', 'v1', 4, 60)];
    expect(getRatingSummary('e1', 'v1', { seed })).toMatchObject({ level: 'seed', count: 3 });
  });

  it('④ 그 밖이면 기록 부족', () => {
    expect(getRatingSummary('e1', 'v1', {})).toEqual({
      level: 'none',
      count: 0,
      averageRating: null,
      medianMinutes: null,
      label: '기록 부족',
    });
  });

  it('venueId가 없으면 시설 단계는 건너뛴다', () => {
    const shared = [rec('e2', null, 5, 60), rec('e3', null, 5, 60), rec('e4', null, 5, 60)];
    expect(getRatingSummary('e1', null, { shared }).level).toBe('none');
  });
});

describe('3건 경계', () => {
  it('shared 전시 2건이면 다음 단계(시설)로 간다', () => {
    const shared = [rec('e1', 'v1', 5, 60), rec('e1', 'v1', 5, 60), rec('e2', 'v1', 1, 60)];
    expect(getRatingSummary('e1', 'v1', { shared }).level).toBe('venue');
  });

  it('shared 시설 2건이면 seed로 간다', () => {
    const shared = [rec('e1', 'v1', 5, 60), rec('e2', 'v1', 5, 60)];
    const seed = [rec('e1', 'v1', 2, 60), rec('e1', 'v1', 2, 60), rec('e1', 'v1', 2, 60)];
    expect(getRatingSummary('e1', 'v1', { shared, seed }).level).toBe('seed');
  });

  it('seed 2건이면 기록 부족', () => {
    const seed = [rec('e1', 'v1', 2, 60), rec('e1', 'v1', 2, 60)];
    expect(getRatingSummary('e1', 'v1', { seed }).level).toBe('none');
  });
});

describe('값 검증과 계산', () => {
  it('범위 밖 기록은 버리고 건수에서도 뺀다', () => {
    const shared = [
      rec('e1', 'v1', 5, 60),
      rec('e1', 'v1', 4, 60),
      rec('e1', 'v1', 0, 60), // 별점 범위 밖
      rec('e1', 'v1', 6, 60), // 별점 범위 밖
      rec('e1', 'v1', 4.5, 60), // 정수 아님
      rec('e1', 'v1', 4, 9), // 시간 범위 밖
      rec('e1', 'v1', 4, 481), // 시간 범위 밖
    ];
    expect(getRatingSummary('e1', 'v1', { shared }).level).toBe('none');
    const s = getRatingSummary('e1', 'v1', { shared: [...shared, rec('e1', 'v1', 3, 480)] });
    expect(s).toMatchObject({ level: 'exhibition', count: 3, averageRating: 4 });
  });

  it('평균 별점은 소수 첫째 자리로 반올림', () => {
    const shared = [rec('e1', null, 5, 60), rec('e1', null, 5, 60), rec('e1', null, 4, 60)];
    expect(getRatingSummary('e1', null, { shared }).averageRating).toBe(4.7);
  });

  it('중앙값: 홀수는 가운데, 짝수는 가운데 두 값의 평균', () => {
    const odd = [rec('e1', null, 3, 100), rec('e1', null, 3, 10), rec('e1', null, 3, 50)];
    expect(getRatingSummary('e1', null, { shared: odd }).medianMinutes).toBe(50);
    const even = [...odd, rec('e1', null, 3, 70)];
    expect(getRatingSummary('e1', null, { shared: even }).medianMinutes).toBe(60);
  });

  it('입력을 바꾸지 않는다', () => {
    const shared = [rec('e1', 'v1', 5, 90), rec('e1', 'v1', 1, 30), rec('e1', 'v1', 3, 60)];
    const seed = [rec('e2', 'v1', 4, 40)];
    const before = JSON.stringify({ shared, seed });
    getRatingSummary('e1', 'v1', { shared, seed });
    expect(JSON.stringify({ shared, seed })).toBe(before);
  });
});

describe('변환 함수', () => {
  it('fromSeedReview는 필드를 그대로 옮긴다', () => {
    expect(
      fromSeedReview({ exhibitionId: 'e1', venueId: 'venue-a', rating: 4, visitMinutes: 70 }),
    ).toEqual({ exhibitionId: 'e1', venueId: 'venue-a', rating: 4, visitMinutes: 70 });
  });

  it('fromSeedReview는 예시 태그(tags)를 옮기지 않고, 별점 집계도 태그 유무와 같다', () => {
    const base = [
      { exhibitionId: 'e1', venueId: 'venue-a', rating: 5, visitMinutes: 60 },
      { exhibitionId: 'e1', venueId: 'venue-a', rating: 4, visitMinutes: 90 },
      { exhibitionId: 'e1', venueId: 'venue-a', rating: 3, visitMinutes: 30 },
    ];
    const tagged = base.map((r) => ({ ...r, tags: ['공예', '조용함'] }));
    expect(fromSeedReview(tagged[0])).toEqual(base[0]);
    expect(fromSeedReview(tagged[0])).not.toHaveProperty('tags');
    const a = getRatingSummary('e1', 'venue-a', { seed: base.map(fromSeedReview) });
    const b = getRatingSummary('e1', 'venue-a', { seed: tagged.map(fromSeedReview) });
    expect(b).toEqual(a);
    expect(b).toEqual({ level: 'seed', count: 3, averageRating: 4, medianMinutes: 60, label: '예시 기록' });
  });

  it("시설 없는 seed(venueId '')는 전시 단위로만 쓰이고 시설 fallback에 잡히지 않는다", () => {
    const seed = [5, 4, 3].map((rating) => fromSeedReview({ exhibitionId: 'e1', venueId: '', rating, visitMinutes: 40 }));
    expect(getRatingSummary('e1', null, { seed }).level).toBe('seed');
    expect(getRatingSummary('e2', null, { seed }).level).toBe('none');
    expect(getRatingSummary('e2', '', { seed }).level).toBe('none');
  });

  it('fromVisitRecord는 전시 정보 사본의 venueId를 가져온다', () => {
    const exhibition = { title: '전시', venueName: '시설', venueId: 'venue-sema', field: '전시/미술', imageUrl: null, start: null, end: null };
    expect(fromVisitRecord({ exhibitionId: 'auto-seoul-1', exhibition, rating: 5, visitMinutes: 80 })).toEqual({
      exhibitionId: 'auto-seoul-1',
      venueId: 'venue-sema',
      rating: 5,
      visitMinutes: 80,
    });
  });
});

describe('서버 사전 집계 통계(sources.stats)', () => {
  it('서버 통계에 그 전시가 있으면 exhibition 단계를 쓴다', () => {
    const stats = {
      exhibitions: new Map([['e1', { count: 4, averageRating: 4.25, medianMinutes: 65 }]]),
      venues: new Map([['v1', { count: 10, averageRating: 3.5, medianMinutes: 90 }]]),
    };
    const seed = [rec('e1', 'v1', 2, 30), rec('e1', 'v1', 2, 30), rec('e1', 'v1', 2, 30)];

    expect(getRatingSummary('e1', 'v1', { stats, seed })).toEqual({
      level: 'exhibition',
      count: 4,
      averageRating: 4.3,
      medianMinutes: 65,
      label: '이 전시 기록 4건',
    });
  });

  it('전시 통계가 없으면 시설 통계를 쓴다', () => {
    const stats = {
      exhibitions: new Map([['e2', { count: 5, averageRating: 5, medianMinutes: 40 }]]),
      venues: new Map([['v1', { count: 8, averageRating: 3.84, medianMinutes: 75 }]]),
    };
    const seed = [rec('e1', 'v1', 2, 30), rec('e1', 'v1', 2, 30), rec('e1', 'v1', 2, 30)];

    expect(getRatingSummary('e1', 'v1', { stats, seed })).toEqual({
      level: 'venue',
      count: 8,
      averageRating: 3.8,
      medianMinutes: 75,
      label: '이 시설 기록 8건',
    });
  });

  it('venueId가 없으면 시설 통계를 건너뛰고 시드 → 기록 부족 순으로 간다', () => {
    const stats = {
      exhibitions: new Map(),
      venues: new Map([['v1', { count: 8, averageRating: 4.5, medianMinutes: 60 }]]),
    };
    const seed = [rec('e1', null, 4, 50), rec('e1', null, 4, 60), rec('e1', null, 5, 70)];

    expect(getRatingSummary('e1', null, { stats, seed })).toMatchObject({
      level: 'seed',
      label: '예시 기록',
    });
    expect(getRatingSummary('e2', null, { stats, seed })).toMatchObject({
      level: 'none',
      label: '기록 부족',
    });
  });

  it('서버 통계가 비어 있으면 지금처럼 시드 → 기록 부족으로 폴백한다', () => {
    const empty = { exhibitions: new Map(), venues: new Map() };
    const seed = [rec('e1', 'v1', 4, 50), rec('e1', 'v1', 4, 60), rec('e1', 'v1', 5, 70)];

    expect(getRatingSummary('e1', 'v1', { stats: empty, seed })).toMatchObject({
      level: 'seed',
      count: 3,
      label: '예시 기록',
    });
    expect(getRatingSummary('e2', 'v1', { stats: empty, seed })).toMatchObject({
      level: 'seed',
      count: 3,
      label: '예시 기록',
    });
    expect(getRatingSummary('e2', 'v2', { stats: empty, seed })).toEqual({
      level: 'none',
      count: 0,
      averageRating: null,
      medianMinutes: null,
      label: '기록 부족',
    });
  });

  it('서버 통계의 count가 3 미만이거나 범위 밖이면 무시하고 다음 단계로 간다', () => {
    const stats = {
      exhibitions: new Map([['e1', { count: 2, averageRating: 5, medianMinutes: 60 }]]),
      venues: new Map([['v1', { count: 5, averageRating: 6, medianMinutes: 60 }]]),
    };
    const seed = [rec('e1', 'v1', 3, 40), rec('e1', 'v1', 4, 50), rec('e1', 'v1', 5, 60)];

    expect(getRatingSummary('e1', 'v1', { stats, seed })).toMatchObject({
      level: 'seed',
      label: '예시 기록',
    });
  });
});
