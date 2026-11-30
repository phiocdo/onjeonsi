/**
 * 카카오맵 「시간별 방문자 데이터」를 옮긴 참고 정보(data/visitors/kakao-visitors.json).
 * 상세 창 그래프에만 쓰고, 관람 가능 판정(engine·judge)에는 쓰지 않는다.
 *
 * 값은 그래프 막대 높이를 눈으로 읽은 근사 상대값이다(0~100, 5 단위, 장소별 최댓값 100).
 * 장소끼리는 비교할 수 없고, 0은 "한산"이 아니라 "데이터 없음"(휴관일 등)이다.
 */
import visitorsJson from '../../data/visitors/kakao-visitors.json';
import { weekdayOf } from '../engine/time';
import type { Weekday } from '../types';
import type { CatalogEntry } from './catalog';

export type { Weekday };

export interface VisitorPlace {
  id: string;
  kakaoName: string;
  /** data/venues 의 시설 id. DDP처럼 시설 파일이 없는 장소는 비어 있다 */
  venueId?: string;
  kakaoPlaceId?: string;
  /** 요일별 0~23시 24칸 */
  days: Record<Weekday, number[]>;
}

export interface VisitorPatternFile {
  source: string;
  kakaoUpdated: string;
  capturedAt: string;
  note: string;
  places: VisitorPlace[];
}

export const VISITOR_FILE = visitorsJson as VisitorPatternFile;

export const WEEKDAY_ORDER: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/** 분관에는 본관 데이터를 붙이지 않는다(카카오 장소가 다르다) */
const NEVER_LINK = new Set(['venue-insa-site-museum', 'venue-gongpyeong-site-museum']);
const DDP_NAME = /DDP|동대문디자인플라자/;
const DDP_INDOOR = /뮤지엄|디자인전시관/;

/**
 * 전시에 붙일 방문자 데이터 장소.
 * - 연결된 시설 id가 places[].venueId 와 같으면 그 장소
 * - 시설이 없고 장소명이 DDP 실내 전시관(뮤지엄·디자인전시관)이면 'ddp'. 'DDP 전면' 같은 야외는 붙이지 않는다
 * - 그 밖에는 없음
 */
export function visitorPlaceFor(entry: CatalogEntry, file: VisitorPatternFile = VISITOR_FILE): VisitorPlace | undefined {
  const venueId = entry.venue?.id;
  if (venueId) {
    if (NEVER_LINK.has(venueId)) return undefined;
    return file.places.find((p) => p.venueId === venueId);
  }
  const name = entry.exhibition.placeName ?? '';
  if (DDP_NAME.test(name) && DDP_INDOOR.test(name)) return file.places.find((p) => p.id === 'ddp');
  return undefined;
}

/** 'YYYY-MM-DD'의 요일(engine/time 의 weekdayOf 그대로) */
export { weekdayOf };

/** 0이 아닌 칸이 하나라도 있는지. 전부 0이면 그 요일은 데이터가 없다(휴관일 등) */
export function hasData(values: readonly number[]): boolean {
  return values.some((v) => v > 0);
}

/**
 * 그래프의 3단계 구분 기준선. 장소마다 한 주 최댓값 = 100인 상대값이라 다른 장소와 비교할 수 없다.
 * - 0: 데이터 없음
 * - 5 이상 normal 미만(5~35): 여유
 * - normal 이상 busy 미만(40~65): 보통
 * - busy 이상(70~100): 혼잡
 */
export const VISITOR_LEVEL_LIMITS = { normal: 40, busy: 70 } as const;

export type VisitorLevel = 'none' | 'calm' | 'normal' | 'busy';
export type VisitorBand = Exclude<VisitorLevel, 'none'>;

/** 아래(여유)부터 위(혼잡) 순서 */
export const VISITOR_BANDS: readonly VisitorBand[] = ['calm', 'normal', 'busy'];

export const VISITOR_LEVEL_LABEL: Record<VisitorBand, string> = { calm: '여유', normal: '보통', busy: '혼잡' };

/** 상대값(0~100) → 단계. 0 이하는 데이터 없음 */
export function visitorLevel(value: number): VisitorLevel {
  if (!(value > 0)) return 'none';
  if (value >= VISITOR_LEVEL_LIMITS.busy) return 'busy';
  if (value >= VISITOR_LEVEL_LIMITS.normal) return 'normal';
  return 'calm';
}

/** 가장 붐비는 시각(0~23). 같은 값이면 이른 시각. 데이터가 없으면 null */
export function peakHour(values: readonly number[]): number | null {
  let best = -1;
  let max = 0;
  values.forEach((v, hour) => {
    if (v > max) { max = v; best = hour; }
  });
  return best < 0 ? null : best;
}
