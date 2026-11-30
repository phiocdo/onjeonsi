import { describe, expect, it } from 'vitest';
import type { Exhibition, Venue } from '../types';
import { getVenue, type CatalogEntry } from './catalog';
import {
  hasData,
  peakHour,
  VISITOR_FILE,
  VISITOR_LEVEL_LABEL,
  VISITOR_LEVEL_LIMITS,
  visitorLevel,
  visitorPlaceFor,
  WEEKDAY_ORDER,
  weekdayOf,
  type Weekday,
} from './visitorPattern';

const place = (id: string) => {
  const found = VISITOR_FILE.places.find((p) => p.id === id);
  if (!found) throw new Error(`장소 없음: ${id}`);
  return found;
};

const entryOf = (venue: Venue | null, placeName?: string): CatalogEntry =>
  ({
    exhibition: { id: 'test', venueId: venue?.id ?? '', title: '테스트 전시', start: '2026-11-01', end: '2026-12-31', placeName } as Exhibition,
    venue,
  }) as CatalogEntry;

describe('kakao-visitors.json 구조', () => {
  it('장소가 있고 id가 겹치지 않는다', () => {
    const ids = VISITOR_FILE.places.map((p) => p.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });

  for (const p of VISITOR_FILE.places) {
    it(`${p.id}: 7요일 × 24칸, 0~100, 5의 배수, 최댓값 100`, () => {
      expect(Object.keys(p.days).sort()).toEqual([...WEEKDAY_ORDER].sort());
      let max = 0;
      for (const wd of WEEKDAY_ORDER) {
        const values = p.days[wd];
        expect(values).toHaveLength(24);
        for (const v of values) {
          expect(Number.isInteger(v)).toBe(true);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(100);
          expect(v % 5).toBe(0);
          max = Math.max(max, v);
        }
      }
      expect(max).toBe(100);
    });
  }

  it('venueId는 data/venues 에 있는 시설이고, kakaoPlaceId는 그 시설 파일 값과 같다', () => {
    for (const p of VISITOR_FILE.places) {
      if (!p.venueId) continue;
      const venue = getVenue(p.venueId);
      expect(venue, p.venueId).toBeDefined();
      expect(p.kakaoPlaceId, p.id).toBe(venue?.kakaoPlaceId);
    }
  });

  it('DDP는 시설 파일이 없다', () => {
    expect(place('ddp').venueId).toBeUndefined();
  });
});

describe('visitorPlaceFor', () => {
  it('venue-mmca 전시 → mmca', () => {
    expect(visitorPlaceFor(entryOf(getVenue('venue-mmca')!))?.id).toBe('mmca');
  });

  it('서울역사박물관 분관(인사·공평 도시유적전시관)에는 본관 데이터를 붙이지 않는다', () => {
    expect(visitorPlaceFor(entryOf(getVenue('venue-insa-site-museum')!, '인사도시유적전시관 기획전시실'))).toBeUndefined();
    expect(visitorPlaceFor(entryOf(getVenue('venue-gongpyeong-site-museum')!, '공평도시유적전시관 기획전시실'))).toBeUndefined();
  });

  it("시설 없는 'DDP 뮤지엄 전시 1관' → ddp", () => {
    expect(visitorPlaceFor(entryOf(null, 'DDP 뮤지엄 전시 1관'))?.id).toBe('ddp');
    expect(visitorPlaceFor(entryOf(null, '동대문디자인플라자(DDP) 뮤지엄 3층 둘레길 갤러리'))?.id).toBe('ddp');
  });

  it('DDP 야외·쇼룸에는 붙이지 않는다', () => {
    expect(visitorPlaceFor(entryOf(null, 'DDP 전면, 유구전시장 앞'))).toBeUndefined();
    expect(visitorPlaceFor(entryOf(null, '동대문디자인플라자(DDP) 쇼룸 1층 (서울 중구 을지로 281)'))).toBeUndefined();
  });

  it('시설 없는 일반 갤러리 → 없음', () => {
    expect(visitorPlaceFor(entryOf(null, '갤러리 인사아트 1층'))).toBeUndefined();
    expect(visitorPlaceFor(entryOf(null))).toBeUndefined();
  });
});

describe('peakHour / hasData / weekdayOf', () => {
  const cases: Array<[string, Weekday, number]> = [
    ['mmca', 'sat', 15],
    ['sema', 'tue', 10],
    ['craft', 'tue', 10],
    ['ddp', 'wed', 10],
  ];
  for (const [id, wd, hour] of cases) {
    it(`카카오 '최고 인기' 시각: ${id} ${wd} ${hour}시`, () => {
      expect(peakHour(place(id).days[wd])).toBe(hour);
    });
  }

  it('같은 값이면 이른 시각, 전부 0이면 null', () => {
    expect(peakHour([0, 50, 50, 10])).toBe(1);
    expect(peakHour(new Array(24).fill(0))).toBeNull();
  });

  it('hasData는 0이 아닌 칸이 있을 때만 true', () => {
    expect(hasData(new Array(24).fill(0))).toBe(false);
    expect(hasData([0, 5])).toBe(true);
    expect(hasData(place('sema').days.mon)).toBe(false);
  });

  it('weekdayOf는 엔진의 요일 계산을 쓴다', () => {
    expect(weekdayOf('2026-11-30')).toBe('mon');
    expect(weekdayOf('2026-12-05')).toBe('sat');
  });
});

describe('visitorLevel', () => {
  it('기준선은 40·70', () => {
    expect(VISITOR_LEVEL_LIMITS).toEqual({ normal: 40, busy: 70 });
    expect(VISITOR_LEVEL_LABEL).toEqual({ calm: '여유', normal: '보통', busy: '혼잡' });
  });

  const bounds: Array<[number, string]> = [
    [0, 'none'],
    [5, 'calm'],
    [35, 'calm'],
    [40, 'normal'],
    [65, 'normal'],
    [70, 'busy'],
    [100, 'busy'],
  ];
  for (const [value, level] of bounds) {
    it(`${value} → ${level}`, () => {
      expect(visitorLevel(value)).toBe(level);
    });
  }

  it('실제 데이터: mmca 토 15시 = 혼잡, mmca 화 10시(35) = 여유, sema 화 10시 = 혼잡', () => {
    expect(visitorLevel(place('mmca').days.sat[15])).toBe('busy');
    expect(place('mmca').days.tue[10]).toBe(35);
    expect(visitorLevel(place('mmca').days.tue[10])).toBe('calm');
    expect(visitorLevel(place('sema').days.tue[10])).toBe('busy');
  });
});
