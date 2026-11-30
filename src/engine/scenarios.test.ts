/**
 * 기능명세서 F-05 판정 시나리오.
 * 인수 기준: "테스트 케이스 20건이 모두 통과한다: 평일 정상 운영, 휴관 요일, 공휴일과 겹친 휴관 요일,
 * 고정 휴관일, 임시 휴관, 입장 마감 정각·1분 뒤, 폐관 정각·1분 초과, 머물 시간 경계, 운영 시간 없음,
 * 입장 마감 없음. 어긴 조건이 있으면 정보가 비어 있어도 불가가 나온다."
 *
 * 실제 data 파일은 읽지 않는다. 데이터가 바뀌어도 흔들리지 않도록 시설·전시·공휴일을 여기 고정한다.
 * 각 시나리오는 조건 하나만 어기도록 시설·시각을 골라 사유가 정확히 하나 나오게 한다
 * (S19 여러 조건 동시 위반은 예외).
 *
 * 달력 (2026-11): 14 토(2째 주), 16 월, 17 화, 18 수, 19 목, 20 금, 21 토(3째 주), 23 월, 24 화, 27 금, 28 토
 * 달력 (2026-12): 25 금(성탄절)
 * 달력 (2027-01): 1 금(신정)
 * 달력 (2027-02): 7 일(설날 당일), 8 월(설 연휴)
 * 몇째 주는 1~7일이 1째 주, 8~14일이 2째 주인 방식이다(weekOfMonth).
 */
import { describe, it, expect } from 'vitest';
import type { DaySchedule, Exhibition, JudgeInput, ParsedOperatingHours, Venue } from '../types';
import { judge, type ResolvedVenue } from './judge';
import { judgeResolved, resolveSchedule } from './resolveSchedule';
import { REASONS } from './reasons';
import { parseHours } from '../lib/parseHours';

const OPEN_10_18 = { open: '10:00', close: '18:00' };

/**
 * 기준 시설: 화~일 10:00~18:00, 월 휴관(공휴일이면 다음 날 휴관),
 * 입장 마감 17:00, 고정 휴관 1/1, 임시 휴관 2026-12-01, 관람 60분.
 * 월요일 공휴일에는 문을 열므로 hours.mon도 있다.
 */
const BASE_VENUE: Venue = {
  id: 'scenario-venue',
  name: '시나리오 미술관',
  aliases: [],
  gu: '종로구',
  type: '미술관',
  lat: 37.58,
  lng: 126.98,
  representative: false,
  hours: {
    mon: OPEN_10_18,
    tue: OPEN_10_18,
    wed: OPEN_10_18,
    thu: OPEN_10_18,
    fri: OPEN_10_18,
    sat: OPEN_10_18,
    sun: OPEN_10_18,
  },
  closed: { weekday: 'mon', ifHoliday: 'nextDay', dates: ['01-01', '2026-12-01'] },
  lastEntry: '17:00',
  visitMinutes: 60,
  source: 'scenario-test',
  verified: '2026-11-17',
};

const BASE_EXHIBITION: Exhibition = {
  id: 'scenario-exhibition',
  venueId: 'scenario-venue',
  title: '시나리오 전시',
  start: '2026-11-01',
  end: '2027-01-31',
};

/** 테스트용 가상 공휴일. 실제 공휴일이 아니다(월요일 공휴일 처리를 보려고 넣었다). */
const HOLIDAYS = ['2026-11-23'];

/** 기준 시설에서 일부만 바꾼 시설. */
function venueWith(overrides: Partial<Venue>): Venue {
  return { ...BASE_VENUE, ...overrides };
}

interface Case {
  venue?: Venue;
  exhibition?: Exhibition;
  date: string;
  stayStart: string;
  stayEnd: string;
  holidays?: string[];
}

function input(c: Case): JudgeInput {
  return {
    venue: c.venue ?? BASE_VENUE,
    exhibition: c.exhibition ?? BASE_EXHIBITION,
    date: c.date,
    stayStart: c.stayStart,
    stayEnd: c.stayEnd,
    holidays: c.holidays ?? HOLIDAYS,
  };
}

function run(c: Case) {
  return judge(input(c));
}

const WED = '2026-11-18';

describe('F-05 판정 시나리오', () => {
  it('S01 평일 정상 운영: 수요일 13:00~16:00 → 가능', () => {
    expect(run({ date: WED, stayStart: '13:00', stayEnd: '16:00' })).toEqual({
      result: 'possible',
      reasons: [],
      entryTime: '13:00',
      endTime: '14:00',
      slackMinutes: 120,
      basis: 'venue',
    });
  });

  it('S02 개관 전 도착: 09:00 도착 → 개관 시각 10:00 입장', () => {
    expect(run({ date: WED, stayStart: '09:00', stayEnd: '12:00' })).toEqual({
      result: 'possible',
      reasons: [],
      entryTime: '10:00',
      endTime: '11:00',
      slackMinutes: 60,
      basis: 'venue',
    });
  });

  it('S03 휴관 요일: 평범한 월요일 → 불가, CLOSED_WEEKDAY', () => {
    expect(run({ date: '2026-11-16', stayStart: '13:00', stayEnd: '16:00' })).toEqual({
      result: 'impossible',
      reasons: [REASONS.CLOSED_WEEKDAY('월')],
      basis: 'venue',
    });
  });

  it('S04 공휴일과 겹친 휴관 요일: 월요일 공휴일 → 개관, 가능', () => {
    expect(run({ date: '2026-11-23', stayStart: '13:00', stayEnd: '16:00' })).toEqual({
      result: 'possible',
      reasons: [],
      entryTime: '13:00',
      endTime: '14:00',
      slackMinutes: 120,
      basis: 'venue',
    });
  });

  it('S05 공휴일과 겹친 휴관 요일의 다음 날(대체 휴관): 화요일 → 불가, CLOSED_HOLIDAY', () => {
    expect(run({ date: '2026-11-24', stayStart: '13:00', stayEnd: '16:00' })).toEqual({
      result: 'impossible',
      reasons: [REASONS.CLOSED_HOLIDAY],
      basis: 'venue',
    });
  });

  it('S06 고정 휴관일(MM-DD): 2027-01-01 → 불가, CLOSED_DATE', () => {
    // 2027-01-01은 금요일, 전시 기간 안이고 HOLIDAYS에는 없다
    expect(run({ date: '2027-01-01', stayStart: '13:00', stayEnd: '16:00' })).toEqual({
      result: 'impossible',
      reasons: [REASONS.CLOSED_DATE],
      basis: 'venue',
    });
  });

  it('S07 임시 휴관(YYYY-MM-DD): 2026-12-01 → 불가, CLOSED_DATE. 다음 해 같은 날은 막히지 않음', () => {
    expect(run({ date: '2026-12-01', stayStart: '13:00', stayEnd: '16:00' })).toEqual({
      result: 'impossible',
      reasons: [REASONS.CLOSED_DATE],
      basis: 'venue',
    });
    // 2027-12-01(수)은 기준 전시 기간 밖이라 기간만 늘린 전시로 본다
    const longer = { ...BASE_EXHIBITION, end: '2027-12-31' };
    expect(run({ exhibition: longer, date: '2027-12-01', stayStart: '13:00', stayEnd: '16:00' })).toMatchObject({
      result: 'possible',
      reasons: [],
    });
  });

  it('S08 입장 마감 정각 도착: 17:00 도착 → 가능', () => {
    // 17:00 입장 + 60분 = 18:00 폐관 정각이라 폐관 조건도 통과한다
    expect(run({ date: WED, stayStart: '17:00', stayEnd: '19:00' })).toEqual({
      result: 'possible',
      reasons: [],
      entryTime: '17:00',
      endTime: '18:00',
      slackMinutes: 0,
      basis: 'venue',
    });
  });

  it('S09 입장 마감 1분 뒤 도착: 17:01 도착 → 불가, AFTER_LAST_ENTRY 하나만', () => {
    // 폐관을 20:00으로 늦춰 폐관 조건은 걸리지 않게 한다
    const lateClose = venueWith({ hours: { ...BASE_VENUE.hours, wed: { open: '10:00', close: '20:00' } } });
    expect(run({ venue: lateClose, date: WED, stayStart: '17:01', stayEnd: '19:00' })).toEqual({
      result: 'impossible',
      reasons: [REASONS.AFTER_LAST_ENTRY('17:00')],
      basis: 'venue',
    });
  });

  it('S10 폐관 정각에 관람 종료: 관람 90분, 16:30 도착 → 18:00 종료, 가능, 여유 0', () => {
    // 입장 마감 경계와 섞이지 않게 관람 시간을 90분으로 둔다
    const long = venueWith({ visitMinutes: 90 });
    expect(run({ venue: long, date: WED, stayStart: '16:30', stayEnd: '19:00' })).toEqual({
      result: 'possible',
      reasons: [],
      entryTime: '16:30',
      endTime: '18:00',
      slackMinutes: 0,
      basis: 'venue',
    });
  });

  it('S11 폐관 1분 초과: 관람 90분, 16:31 도착 → 불가, NOT_ENOUGH_BEFORE_CLOSE 하나만', () => {
    const long = venueWith({ visitMinutes: 90 });
    expect(run({ venue: long, date: WED, stayStart: '16:31', stayEnd: '19:00' })).toEqual({
      result: 'impossible',
      reasons: [REASONS.NOT_ENOUGH_BEFORE_CLOSE],
      basis: 'venue',
    });
  });

  it('S12 머물 시간 경계: 머물 시간 끝 정각에 종료 → 가능', () => {
    expect(run({ date: WED, stayStart: '13:00', stayEnd: '14:00' })).toEqual({
      result: 'possible',
      reasons: [],
      entryTime: '13:00',
      endTime: '14:00',
      slackMinutes: 0,
      basis: 'venue',
    });
  });

  it('S13 머물 시간 경계: 1분 부족 → 불가, NOT_ENOUGH_STAY 하나만', () => {
    expect(run({ date: WED, stayStart: '13:00', stayEnd: '13:59' })).toEqual({
      result: 'impossible',
      reasons: [REASONS.NOT_ENOUGH_STAY],
      basis: 'venue',
    });
  });

  it('S14 운영 시간 없음: 휴관 요일도 아닌데 수요일 hours 없음 → 확인 필요, MISSING_HOURS', () => {
    const { wed: _wed, ...noWed } = BASE_VENUE.hours!;
    void _wed;
    expect(run({ venue: venueWith({ hours: noWed }), date: WED, stayStart: '13:00', stayEnd: '16:00' })).toEqual({
      result: 'unknown',
      reasons: [REASONS.MISSING_HOURS],
      basis: 'venue',
    });
  });

  it('S15 입장 마감 없음: 폐관 기준으로 판정 → 가능 + lastEntryAssumed', () => {
    const noLastEntry = venueWith({ lastEntry: undefined });
    expect(run({ venue: noLastEntry, date: WED, stayStart: '17:00', stayEnd: '19:00' })).toEqual({
      result: 'possible',
      reasons: [],
      entryTime: '17:00',
      endTime: '18:00',
      slackMinutes: 0,
      basis: 'venue',
      lastEntryAssumed: true,
    });
    // 폐관 기준에서 늦으면 폐관 사유 하나만, AFTER_LAST_ENTRY와 lastEntryAssumed는 없다
    expect(run({ venue: noLastEntry, date: WED, stayStart: '17:01', stayEnd: '19:00' })).toEqual({
      result: 'impossible',
      reasons: [REASONS.NOT_ENOUGH_BEFORE_CLOSE],
      basis: 'venue',
    });
  });

  it('S16 입장 마감 형식 오류: lastEntry "5pm" → 확인 필요, MISSING_LAST_ENTRY', () => {
    const badLastEntry = venueWith({ lastEntry: '5pm' });
    expect(run({ venue: badLastEntry, date: WED, stayStart: '13:00', stayEnd: '16:00' })).toEqual({
      result: 'unknown',
      reasons: [REASONS.MISSING_LAST_ENTRY],
      basis: 'venue',
    });
  });

  it('S17 어긴 조건 + 정보 없음: 기간 밖 + 운영 시간 없음 → 불가, 정보 없음 사유는 버림', () => {
    const { wed: _wed, ...noWed } = BASE_VENUE.hours!;
    void _wed;
    // 2026-10-28은 수요일, 전시 시작(11-01) 전
    expect(
      run({ venue: venueWith({ hours: noWed }), date: '2026-10-28', stayStart: '13:00', stayEnd: '16:00' }),
    ).toEqual({
      result: 'impossible',
      reasons: [REASONS.OUT_OF_PERIOD],
      basis: 'venue',
    });
    // 입장 마감 형식 오류 + 머물 시간 부족도 같은 규칙: 불가, MISSING_LAST_ENTRY는 버림
    expect(
      run({ venue: venueWith({ lastEntry: '5pm' }), date: WED, stayStart: '13:00', stayEnd: '13:59' }),
    ).toEqual({
      result: 'impossible',
      reasons: [REASONS.NOT_ENOUGH_STAY],
      basis: 'venue',
    });
  });

  it('S18 전시 기간 밖: 전시 시작 전 수요일 → 불가, OUT_OF_PERIOD', () => {
    expect(run({ date: '2026-10-28', stayStart: '13:00', stayEnd: '16:00' })).toEqual({
      result: 'impossible',
      reasons: [REASONS.OUT_OF_PERIOD],
      basis: 'venue',
    });
    // 전시 종료 뒤. 끝난 다음 날 2027-02-01은 월요일(휴관)이라 2027-02-02(화)로 본다
    expect(run({ date: '2027-02-02', stayStart: '13:00', stayEnd: '16:00' })).toEqual({
      result: 'impossible',
      reasons: [REASONS.OUT_OF_PERIOD],
      basis: 'venue',
    });
  });

  it('S19 여러 조건 동시 위반 → 불가, 사유를 모두 적음', () => {
    // 기간 밖 + 입장 마감 이후 + 폐관 전 부족 + 머물 시간 부족
    expect(run({ date: '2026-10-28', stayStart: '17:30', stayEnd: '18:00' })).toEqual({
      result: 'impossible',
      reasons: [
        REASONS.OUT_OF_PERIOD,
        REASONS.AFTER_LAST_ENTRY('17:00'),
        REASONS.NOT_ENOUGH_BEFORE_CLOSE,
        REASONS.NOT_ENOUGH_STAY,
      ],
      basis: 'venue',
    });
    // 기간 밖 + 휴관 요일 (휴관이면 시간 조건은 보지 않는다)
    expect(run({ date: '2026-10-26', stayStart: '17:30', stayEnd: '18:00' })).toEqual({
      result: 'impossible',
      reasons: [REASONS.OUT_OF_PERIOD, REASONS.CLOSED_WEEKDAY('월')],
      basis: 'venue',
    });
  });

  it('S20 잘못된 입력 → 확인 필요, INVALID_INPUT 하나만', () => {
    const invalid = { result: 'unknown', reasons: [REASONS.INVALID_INPUT], basis: 'venue' };
    // stayEnd == stayStart
    expect(run({ date: WED, stayStart: '13:00', stayEnd: '13:00' })).toEqual(invalid);
    // stayEnd < stayStart
    expect(run({ date: WED, stayStart: '15:00', stayEnd: '13:00' })).toEqual(invalid);
    // 없는 날짜
    expect(run({ date: '2026-02-30', stayStart: '13:00', stayEnd: '16:00' })).toEqual(invalid);
    // 다른 위반(기간 밖 + 휴관 요일)이 있어도 입력 오류 하나만
    expect(run({ date: '2026-10-26', stayStart: '15:00', stayEnd: '13:00' })).toEqual(invalid);
  });

  describe('추가: 점심 휴관(구간 여러 개)', () => {
    // 수요일 10:00~12:00 / 13:00~18:00, 입장 마감 17:00
    const lunch: ResolvedVenue = {
      ...BASE_VENUE,
      intervalsByDay: {
        wed: [
          { open: '10:00', close: '12:00' },
          { open: '13:00', close: '18:00' },
        ],
      },
    };

    it('S21 점심 휴관: 11:30~14:30 → 오후 구간 13:00 입장, 가능', () => {
      expect(run({ venue: lunch, date: WED, stayStart: '11:30', stayEnd: '14:30' })).toEqual({
        result: 'possible',
        reasons: [],
        entryTime: '13:00',
        endTime: '14:00',
        slackMinutes: 30,
        basis: 'venue',
      });
    });

    it('S22 점심 휴관: 11:30~12:45 → 불가, 가장 가까운 오전 구간 사유 NOT_ENOUGH_BEFORE_CLOSE 하나만', () => {
      expect(run({ venue: lunch, date: WED, stayStart: '11:30', stayEnd: '12:45' })).toEqual({
        result: 'impossible',
        reasons: [REASONS.NOT_ENOUGH_BEFORE_CLOSE],
        basis: 'venue',
      });
    });
  });

  it('S23 시설 없음(judgeResolved) → 확인 필요, MISSING_VENUE', () => {
    const { venue: _v, ...rest } = input({ date: WED, stayStart: '13:00', stayEnd: '16:00' });
    void _v;
    expect(judgeResolved(rest, resolveSchedule(null, undefined))).toEqual({
      result: 'unknown',
      reasons: [REASONS.MISSING_VENUE],
    });
    expect(judgeResolved(rest, resolveSchedule(null, undefined, { useExhibitionHours: true }))).toEqual({
      result: 'unknown',
      reasons: [REASONS.MISSING_VENUE],
    });
  });

  describe('추가: 회차 요일 (judgeResolved, useExhibitionHours: true)', () => {
    const ON = { useExhibitionHours: true };
    const THU = '2026-11-19';
    const closed: DaySchedule = { isOpen: false, intervals: [] };
    const sessionDay: DaySchedule = { isOpen: true, intervals: [{ open: '14:00', close: '15:20' }], sessions: true };
    /** 수요일만 회차. withThu면 목요일은 상시 관람 10:00~18:00 */
    const hoursOf = (withThu: boolean): ParsedOperatingHours => ({
      scheduleType: 'scheduled',
      weekdays: {
        mon: closed, tue: closed, wed: sessionDay,
        thu: withThu ? { isOpen: true, intervals: [OPEN_10_18] } : closed,
        fri: closed, sat: closed, sun: closed,
      },
      holiday: null,
      exceptions: [],
    });
    const resolvedRun = (venue: Venue | null, hours: ParsedOperatingHours, date: string, stayStart: string, stayEnd: string) => {
      const exhibition = { ...BASE_EXHIBITION, operatingHours: hours };
      return judgeResolved(
        { exhibition, date, stayStart, stayEnd, holidays: HOLIDAYS },
        resolveSchedule(venue, hours, ON),
      );
    };

    it('S24 회차 요일 + 조건 만족 → 확인 필요, SESSION_DAY 하나 / 회차 아닌 목요일은 가능', () => {
      expect(resolvedRun(BASE_VENUE, hoursOf(true), WED, '13:00', '16:00')).toEqual({
        result: 'unknown', reasons: [REASONS.SESSION_DAY], basis: 'merged',
      });
      expect(resolvedRun(BASE_VENUE, hoursOf(true), THU, '13:00', '16:00')).toMatchObject({
        result: 'possible', entryTime: '13:00', basis: 'merged',
      });
    });

    it('S25 회차 요일 + 어긴 조건 → 불가 그대로 (NOT_ENOUGH_STAY 하나) / 조건을 지키면 SESSION_DAY', () => {
      expect(resolvedRun(BASE_VENUE, hoursOf(true), WED, '13:00', '13:59')).toEqual({
        result: 'impossible', reasons: [REASONS.NOT_ENOUGH_STAY], basis: 'merged',
      });
      expect(resolvedRun(BASE_VENUE, hoursOf(true), WED, '13:00', '14:00').reasons).toEqual([REASONS.SESSION_DAY]);
    });

    it('S26 시설 없음 + 회차 요일 → SESSION_DAY / 회차 아닌 날은 MISSING_VENUE', () => {
      expect(resolvedRun(null, hoursOf(false), WED, '13:00', '16:00')).toEqual({
        result: 'unknown', reasons: [REASONS.SESSION_DAY],
      });
      expect(resolvedRun(null, hoursOf(false), THU, '13:00', '16:00')).toEqual({
        result: 'unknown', reasons: [REASONS.MISSING_VENUE],
      });
    });
  });

  describe('추가: 전시 날짜별 일정 (judgeResolved, useExhibitionHours: true)', () => {
    const ON = { useExhibitionHours: true };
    const open: DaySchedule = { isOpen: true, intervals: [OPEN_10_18] };
    const everyDay = { mon: open, tue: open, wed: open, thu: open, fri: open, sat: open, sun: open };
    const resolvedRun = (
      hours: ParsedOperatingHours,
      date: string,
      stayStart: string,
      stayEnd: string,
      opts: { exhibition?: Exhibition; holidays?: string[] } = {},
    ) => {
      const exhibition = { ...(opts.exhibition ?? BASE_EXHIBITION), operatingHours: hours };
      return judgeResolved(
        { exhibition, date, stayStart, stayEnd, holidays: opts.holidays ?? HOLIDAYS },
        resolveSchedule(BASE_VENUE, hours, ON),
      );
    };

    it('S27 격주(weeksOfMonth) 쉬는 주 → 불가, CLOSED_DATE / 운영하는 주 같은 요일은 가능', () => {
      // 토요일은 1·3째 주에만 연다. 2026-11-14는 2째 주(8~14일), 2026-11-21은 3째 주(15~21일)
      const hours: ParsedOperatingHours = {
        scheduleType: 'scheduled',
        weekdays: { ...everyDay, sat: { ...open, weeksOfMonth: [1, 3] } },
        holiday: null,
        exceptions: [],
      };
      expect(resolvedRun(hours, '2026-11-14', '13:00', '16:00')).toEqual({
        result: 'impossible', reasons: [REASONS.CLOSED_DATE], basis: 'merged',
      });
      expect(resolvedRun(hours, '2026-11-21', '13:00', '16:00')).toMatchObject({
        result: 'possible', entryTime: '13:00', basis: 'merged',
      });
    });

    it('S28 명절 당일 휴관(exceptions) → 불가, CLOSED_DATE / 다음 날 같은 시각은 가능', () => {
      // 2027-02-07(일)은 설날 당일. holidays.json의 2027 설 연휴 2027-02-06 ~ 02-09(02-09는 대체공휴일)
      const SEOLLAL_HOLIDAYS = ['2027-02-06', '2027-02-07', '2027-02-08', '2027-02-09'];
      const exhibition = { ...BASE_EXHIBITION, end: '2027-02-28' };
      // 공휴일 규칙(holiday)은 null로 두어, 막는 것이 exceptions뿐인지 본다
      const hours: ParsedOperatingHours = {
        scheduleType: 'scheduled',
        weekdays: everyDay,
        holiday: null,
        exceptions: [{ date: '2027-02-07', schedule: { isOpen: false, intervals: [] } }],
      };
      expect(resolvedRun(hours, '2027-02-07', '13:00', '16:00', { exhibition, holidays: SEOLLAL_HOLIDAYS })).toEqual({
        result: 'impossible', reasons: [REASONS.CLOSED_DATE], basis: 'merged',
      });
      // 02-08(월): 기준 시설은 월요일 휴관이지만 공휴일이라 연다(S04와 같은 규칙). 예외 날짜가 아니므로 가능
      expect(resolvedRun(hours, '2027-02-08', '13:00', '16:00', { exhibition, holidays: SEOLLAL_HOLIDAYS })).toMatchObject({
        result: 'possible', entryTime: '13:00', basis: 'merged',
      });
    });
  });

  describe('추가: 공휴일 운영시간·폐관 기준 입장 마감 (서울시립미술관 공식 규칙)', () => {
    /**
     * 공식 안내를 그대로 옮긴 시설(동절기 기준):
     * 화~목 10:00~20:00, 금 10:00~21:00, 토·일·공휴일 10:00~18:00, 입장 마감은 관람 종료 1시간 전,
     * 매주 월요일·1월 1일 휴관(월요일이 공휴일이면 개관, 대체 휴관 없음). 관람 90분.
     */
    const SEMA: Venue = {
      ...BASE_VENUE,
      id: 'scenario-sema',
      hours: {
        tue: { open: '10:00', close: '20:00' },
        wed: { open: '10:00', close: '20:00' },
        thu: { open: '10:00', close: '20:00' },
        fri: { open: '10:00', close: '21:00' },
        sat: { open: '10:00', close: '18:00' },
        sun: { open: '10:00', close: '18:00' },
      },
      closed: { weekday: 'mon', ifHoliday: 'open', dates: ['01-01'] },
      holidayAs: 'sun',
      lastEntry: undefined,
      lastEntryBeforeClose: 60,
      visitMinutes: 90,
    };
    // 2026-11-23(월)은 가상 공휴일(HOLIDAYS와 같음), 12-25·01-01은 실제 공휴일
    const SEMA_HOLIDAYS = ['2026-11-23', '2026-12-25', '2027-01-01'];
    const sema = (date: string, stayStart: string, stayEnd: string) =>
      run({ venue: SEMA, date, stayStart, stayEnd, holidays: SEMA_HOLIDAYS });

    it('S29 공휴일인 금요일(12/25) 17:59~19:59 → 불가, 일요일 시간(입장 마감 17:00)', () => {
      expect(sema('2026-12-25', '17:59', '19:59')).toEqual({
        result: 'impossible',
        reasons: [REASONS.AFTER_LAST_ENTRY('17:00'), REASONS.NOT_ENOUGH_BEFORE_CLOSE],
        basis: 'venue',
      });
    });

    it('S30 화요일(11/24) 18:01~20:01 → 가능, 입장 마감 19:00. 전날 공휴일 월요일이어도 대체 휴관 없음', () => {
      expect(sema('2026-11-24', '18:01', '20:01')).toEqual({
        result: 'possible',
        reasons: [],
        entryTime: '18:01',
        endTime: '19:31',
        slackMinutes: 29,
        basis: 'venue',
      });
    });

    it('S31 금요일(11/27) 19:00~21:00 → 가능, 입장 마감 20:00', () => {
      expect(sema('2026-11-27', '19:00', '21:00')).toEqual({
        result: 'possible',
        reasons: [],
        entryTime: '19:00',
        endTime: '20:30',
        slackMinutes: 30,
        basis: 'venue',
      });
    });

    it('S32 토요일(11/28) 17:59~19:59 → 불가, 입장 마감 17:00 + 폐관 전 부족', () => {
      expect(sema('2026-11-28', '17:59', '19:59')).toEqual({
        result: 'impossible',
        reasons: [REASONS.AFTER_LAST_ENTRY('17:00'), REASONS.NOT_ENOUGH_BEFORE_CLOSE],
        basis: 'venue',
      });
    });

    it('S33 공휴일인 월요일(11/23) → 일요일 시간으로 개관. 공휴일이 아닌 월요일은 휴관', () => {
      expect(sema('2026-11-23', '13:00', '16:00')).toEqual({
        result: 'possible',
        reasons: [],
        entryTime: '13:00',
        endTime: '14:30',
        slackMinutes: 90,
        basis: 'venue',
      });
      // 일요일 입장 마감 17:00
      expect(sema('2026-11-23', '17:01', '19:00').reasons).toContain(REASONS.AFTER_LAST_ENTRY('17:00'));
      expect(sema('2026-11-16', '13:00', '16:00')).toEqual({
        result: 'impossible',
        reasons: [REASONS.CLOSED_WEEKDAY('월')],
        basis: 'venue',
      });
    });

    it('S34 2027-01-01(금, 공휴일) → 불가, CLOSED_DATE (closed.dates가 공휴일보다 우선)', () => {
      expect(sema('2027-01-01', '13:00', '16:00')).toEqual({
        result: 'impossible',
        reasons: [REASONS.CLOSED_DATE],
        basis: 'venue',
      });
    });

    it('S35 새 필드 없는 기준 시설의 공휴일 금요일 → 금요일 시간 그대로 (회귀 방지)', () => {
      // 2026-11-20(금)을 공휴일로 둔다. 기준 시설 금 10:00~18:00, 입장 마감 17:00
      const holidayFri = run({ date: '2026-11-20', stayStart: '17:00', stayEnd: '19:00', holidays: ['2026-11-20'] });
      expect(holidayFri).toEqual({
        result: 'possible',
        reasons: [],
        entryTime: '17:00',
        endTime: '18:00',
        slackMinutes: 0,
        basis: 'venue',
      });
      expect(holidayFri).toEqual(run({ date: '2026-11-20', stayStart: '17:00', stayEnd: '19:00', holidays: [] }));
    });
  });

  describe('추가: 공휴일 미안내 (judgeResolved, useExhibitionHours: true)', () => {
    /**
     * 시설이 없어 근거가 전시 문구뿐(basis 'exhibition')인 전시. 운영시간은 해석기가 내는 모양을 손으로 적었다
     * (원문 hoursText와 해석 결과 operatingHours를 같이 둔다. 해석기 결과에 기대지 않으려고 parseHours는 부르지 않는다).
     * 공휴일: 2026-12-25(금), 2027-01-01(금). 2026-11-20(금)은 평일.
     */
    const ON = { useExhibitionHours: true };
    const PH_HOLIDAYS = ['2026-12-25', '2027-01-01'];
    const NEW_YEAR = '2027-01-01';
    const FRI = '2026-11-20';
    const open10_20: DaySchedule = { isOpen: true, intervals: [{ open: '10:00', close: '20:00' }] };
    const closedDay: DaySchedule = { isOpen: false, intervals: [] };
    const daily = (day: DaySchedule) => ({ mon: day, tue: day, wed: day, thu: day, fri: day, sat: day, sun: day });
    const hoursOf = (day: DaySchedule, holiday: DaySchedule | null = null): ParsedOperatingHours => ({
      scheduleType: 'scheduled',
      weekdays: daily(day),
      holiday,
      exceptions: [],
    });
    const exRun = (
      venue: Venue | null,
      hoursText: string,
      hours: ParsedOperatingHours,
      date: string,
      stayStart: string,
      stayEnd: string,
      holidays: string[] = PH_HOLIDAYS,
    ) => {
      const exhibition = { ...BASE_EXHIBITION, hoursText, operatingHours: hours };
      return judgeResolved(
        { exhibition, date, stayStart, stayEnd, holidays },
        resolveSchedule(venue, hours, ON),
      );
    };

    it('S36 공휴일 + 전시 근거 + 원문에 공휴일 언급 없음 → 확인 필요, HOLIDAY_UNSTATED 하나', () => {
      expect(exRun(null, '10:00~20:00', hoursOf(open10_20), NEW_YEAR, '14:00', '16:00')).toEqual({
        result: 'unknown',
        reasons: [REASONS.HOLIDAY_UNSTATED],
        basis: 'exhibition',
      });
    });

    it('S37 같은 전시 평일(11/20 금) → 가능 (입장 마감 정보 없음)', () => {
      expect(exRun(null, '10:00~20:00', hoursOf(open10_20), FRI, '14:00', '16:00')).toEqual({
        result: 'possible',
        reasons: [],
        entryTime: '14:00',
        endTime: '15:00',
        slackMinutes: 60,
        basis: 'exhibition',
        lastEntryAssumed: true,
      });
    });

    it('S38 원문 "공휴일 휴관" → 불가, CLOSED_DATE', () => {
      const hours = hoursOf(open10_20, closedDay);
      expect(exRun(null, '10:00~20:00 (공휴일 휴관)', hours, NEW_YEAR, '14:00', '16:00')).toEqual({
        result: 'impossible',
        reasons: [REASONS.CLOSED_DATE],
        basis: 'exhibition',
      });
    });

    it('S39 원문 "공휴일 정상 운영"(해석 결과 holiday: null) → 가능', () => {
      // 해석기는 개관 언급을 holiday에 담지 않는다. 원문의 '공휴일'로 언급을 확인한다
      expect(exRun(null, '10:00~20:00 (공휴일 정상 운영)', hoursOf(open10_20), NEW_YEAR, '14:00', '16:00')).toEqual({
        result: 'possible',
        reasons: [],
        entryTime: '14:00',
        endTime: '15:00',
        slackMinutes: 60,
        basis: 'exhibition',
        lastEntryAssumed: true,
      });
    });

    it('S40 시설 근거가 있는 전시(merged)의 공휴일 → 변화 없음', () => {
      // 기준 시설은 01-01이 지정 휴관일이라 12/25(금)로 본다. 공휴일이 아닐 때와 결과가 같다
      const holiday = exRun(BASE_VENUE, '10:00~20:00', hoursOf(open10_20), '2026-12-25', '14:00', '16:00');
      expect(holiday).toEqual({
        result: 'possible',
        reasons: [],
        entryTime: '14:00',
        endTime: '15:00',
        slackMinutes: 60,
        basis: 'merged',
      });
      expect(holiday).toEqual(exRun(BASE_VENUE, '10:00~20:00', hoursOf(open10_20), '2026-12-25', '14:00', '16:00', []));
    });

    it('S41 이미 불가(입장 마감 이후) → 불가 그대로, AFTER_LAST_ENTRY 하나', () => {
      const withLa: DaySchedule = { isOpen: true, intervals: [{ open: '10:00', close: '20:00', lastAdmission: '18:00' }] };
      expect(exRun(null, '10:00~20:00 (입장 마감 18:00)', hoursOf(withLa), NEW_YEAR, '18:30', '21:00')).toEqual({
        result: 'impossible',
        reasons: [REASONS.AFTER_LAST_ENTRY('18:00')],
        basis: 'exhibition',
      });
    });

    it('S42 회차 요일과 겹침 → 확인 필요, [SESSION_DAY, HOLIDAY_UNSTATED] / 평일 회차는 SESSION_DAY 하나', () => {
      // 금요일만 회차, 나머지 요일은 상시 10:00~20:00
      const session: DaySchedule = { isOpen: true, intervals: [{ open: '14:00', close: '15:20' }], sessions: true };
      const hours: ParsedOperatingHours = { ...hoursOf(open10_20), weekdays: { ...daily(open10_20), fri: session } };
      const text = '10:00~20:00 / 금 1회차 14:00~15:20';
      expect(exRun(null, text, hours, NEW_YEAR, '13:00', '17:00')).toEqual({
        result: 'unknown',
        reasons: [REASONS.SESSION_DAY, REASONS.HOLIDAY_UNSTATED],
        basis: 'exhibition',
      });
      expect(exRun(null, text, hours, FRI, '13:00', '17:00')).toEqual({
        result: 'unknown',
        reasons: [REASONS.SESSION_DAY],
        basis: 'exhibition',
      });
    });
  });

  describe('추가: 읽지 못한 회차 문구·원문이 명시한 휴관 요일 (judgeResolved, useExhibitionHours: true)', () => {
    /**
     * 운영시간은 수집 스크립트처럼 parseHours(원문, 시작 연도, 종료 연도, { 시작일, 종료일 })로 만든다.
     * 2026-11-16 월(평일), 2026-11-18 수, 2026-11-23 월(이 파일의 가상 공휴일).
     */
    const ON = { useExhibitionHours: true };
    const OFF = { useExhibitionHours: false };
    const MON = '2026-11-16';
    const HOLIDAY_MON = '2026-11-23';
    /** 월요일도 여는 시설(기준 시설에서 월 휴관만 뺐다) */
    const OPEN_MONDAY = venueWith({ closed: { dates: ['01-01', '2026-12-01'] } });
    const textRun = (
      venue: Venue | null,
      hoursText: string,
      date: string,
      stayStart: string,
      stayEnd: string,
      options = ON,
    ) => {
      const span = { start: BASE_EXHIBITION.start, end: BASE_EXHIBITION.end };
      const exhibition = { ...BASE_EXHIBITION, hoursText, operatingHours: parseHours(hoursText, 2026, 2027, span) };
      return judgeResolved(
        { exhibition, date, stayStart, stayEnd, holidays: HOLIDAYS },
        resolveSchedule(venue, exhibition.operatingHours, options),
      );
    };

    describe('문제 1: 읽지 못한 회차 문구', () => {
      const SESSIONS = '매주 화-일요일, 일일 4회차 (10:00 / 13:10 / 14:50 / 16:30부터 80분간 이용)';

      it('S43 "일일 4회차"(해석기 unknown) + 시설 연결 → 회차 사이 시각도 확인 필요, SESSION_DAY 하나', () => {
        expect(parseHours(SESSIONS, 2026, 2027).scheduleType).toBe('unknown');
        // 13:10 회차와 14:50 회차 사이. 예전에는 시설 시간(10:00~18:00)으로 가능이었다
        expect(textRun(BASE_VENUE, SESSIONS, WED, '13:30', '16:00')).toEqual({
          result: 'unknown', reasons: [REASONS.SESSION_DAY], basis: 'venue',
        });
      });

      it('S44 같은 문구: 시설 휴관 요일·어긴 조건은 불가 그대로 / 시설 없으면 SESSION_DAY', () => {
        expect(textRun(BASE_VENUE, SESSIONS, MON, '13:30', '16:00')).toEqual({
          result: 'impossible', reasons: [REASONS.CLOSED_WEEKDAY('월')], basis: 'venue',
        });
        expect(textRun(BASE_VENUE, SESSIONS, WED, '17:30', '19:00')).toMatchObject({ result: 'impossible', basis: 'venue' });
        expect(textRun(null, SESSIONS, WED, '13:30', '16:00')).toEqual({ result: 'unknown', reasons: [REASONS.SESSION_DAY] });
      });

      it('S45 플래그 off면 지금과 같다 (시설 시간으로 가능)', () => {
        expect(textRun(BASE_VENUE, SESSIONS, WED, '13:30', '16:00', OFF)).toMatchObject({ result: 'possible', basis: 'venue' });
      });

      it('S46 도슨트 회차만 말하는 문구는 영향 없음', () => {
        // 해석기가 읽는 문구: 상시 관람 10:00~18:00 그대로(merged 가능)
        expect(textRun(BASE_VENUE, '도슨트 1일 2회 운영, 10:00~18:00', WED, '13:00', '16:00')).toMatchObject({
          result: 'possible', basis: 'merged',
        });
        // 해석기가 못 읽는 문구여도 회차가 도슨트 것이면 시설 시간으로 판정(예전과 같음)
        const docentOnly = '도슨트 1일 2회 운영 (전시 시간은 홈페이지 참고)';
        expect(parseHours(docentOnly, 2026, 2027).scheduleType).toBe('unknown');
        expect(textRun(BASE_VENUE, docentOnly, WED, '13:00', '16:00')).toMatchObject({ result: 'possible', basis: 'venue' });
      });
    });

    describe('문제 2: 원문이 명시한 휴관 요일', () => {
      const MON_CLOSED = '10:00~20:00 (월요일 휴관)';

      it('S47 "월요일 휴관" 전시 문구만 → 월요일 불가 CLOSED_WEEKDAY / 화요일은 가능', () => {
        expect(textRun(null, MON_CLOSED, MON, '14:00', '16:00')).toEqual({
          result: 'impossible', reasons: [REASONS.CLOSED_WEEKDAY('월')], basis: 'exhibition',
        });
        expect(textRun(null, MON_CLOSED, '2026-11-17', '14:00', '16:00')).toMatchObject({ result: 'possible', basis: 'exhibition' });
      });

      it('S48 같은 문구 + 시설은 월요일 개관 → merged에서도 월요일 불가 (휴관은 어느 쪽이든 닫힘)', () => {
        expect(textRun(OPEN_MONDAY, MON_CLOSED, MON, '14:00', '16:00')).toEqual({
          result: 'impossible', reasons: [REASONS.CLOSED_WEEKDAY('월')], basis: 'merged',
        });
        // 시설이 이미 쉬는 날이면 시설 사유 그대로 (12/1 임시 휴관은 화요일)
        expect(textRun(OPEN_MONDAY, '10:00~20:00 (화요일 휴관)', '2026-12-01', '14:00', '16:00')).toEqual({
          result: 'impossible', reasons: [REASONS.CLOSED_DATE], basis: 'merged',
        });
      });

      it('S49 "월요일 휴관(공휴일이면 개관)" + 월요일 공휴일 → 기존 규칙 그대로(해석기 holiday 없음 → 모름)', () => {
        const text = '10:00~18:00 월요일 휴관(공휴일이면 개관)';
        expect(parseHours(text, 2026, 2027).holiday).toBeNull();
        expect(textRun(null, text, HOLIDAY_MON, '14:00', '16:00')).toEqual({
          result: 'unknown', reasons: [REASONS.MISSING_HOURS], basis: 'exhibition',
        });
        // 시설과 합치면 시설 규칙(공휴일이면 다음 날 휴관 → 월 공휴일 개관)대로 가능
        expect(textRun(BASE_VENUE, text, HOLIDAY_MON, '14:00', '16:00')).toMatchObject({ result: 'possible', basis: 'merged' });
        // 공휴일이 아닌 월요일은 원문대로 휴관
        expect(textRun(null, text, MON, '14:00', '16:00')).toEqual({
          result: 'impossible', reasons: [REASONS.CLOSED_WEEKDAY('월')], basis: 'exhibition',
        });
        // 해석기가 공휴일 휴관을 읽은 문구는 그 규칙(CLOSED_DATE)
        expect(textRun(null, '10:00~18:00 (월요일, 공휴일 휴관)', HOLIDAY_MON, '14:00', '16:00')).toEqual({
          result: 'impossible', reasons: [REASONS.CLOSED_DATE], basis: 'exhibition',
        });
      });

      it('S50 정보가 없어서 닫힌 요일("화-토 ...")은 지금처럼 확인 필요 MISSING_HOURS', () => {
        expect(textRun(null, '화-토 10:00~18:00', MON, '14:00', '16:00')).toEqual({
          result: 'unknown', reasons: [REASONS.MISSING_HOURS], basis: 'exhibition',
        });
        expect(textRun(null, '10:00~18:00, 화-토요일 운영', MON, '14:00', '16:00')).toEqual({
          result: 'unknown', reasons: [REASONS.MISSING_HOURS], basis: 'exhibition',
        });
        // 시설과 합치면 시설 시간 그대로(예전과 같음)
        expect(textRun(OPEN_MONDAY, '화-토 10:00~18:00', MON, '14:00', '16:00')).toMatchObject({ result: 'possible', basis: 'merged' });
      });

      it('S51 그날만 여는 날짜 예외가 있으면 예외가 이긴다', () => {
        const text = '10:00~18:00 월요일 휴관 / 11.16(월) 10:00~18:00 특별 개관';
        expect(textRun(null, text, MON, '14:00', '16:00')).toMatchObject({ result: 'possible', basis: 'exhibition' });
        expect(textRun(null, text, '2026-11-30', '14:00', '16:00')).toMatchObject({
          result: 'impossible', reasons: [REASONS.CLOSED_WEEKDAY('월')],
        });
      });

      it('S52 플래그 off면 지금과 같다 (시설만)', () => {
        expect(textRun(OPEN_MONDAY, MON_CLOSED, MON, '14:00', '16:00', OFF)).toMatchObject({ result: 'possible', basis: 'venue' });
      });
    });

    /**
     * 해석기가 날짜를 정하지 못한 휴관 말. 시설이 연결돼도 시설 시간으로 채우지 않는다(#92 리뷰).
     * 시설은 매일 연다(OPEN_MONDAY, 12/1·1/1 임시 휴관만). 2026-11-21·28 토, 11-23 월(가상 공휴일), 11-24 화.
     */
    describe('문제 3: 날짜를 정하지 못한 휴관 (시설 연결·미연결 모두)', () => {
      const SAT = '2026-11-21';
      const NEXT_SAT = '2026-11-28';
      const MISSING = (basis: string) => ({ result: 'unknown', reasons: [REASONS.MISSING_HOURS], basis });
      const CLOSED_DATE = (basis: string) => ({ result: 'impossible', reasons: [REASONS.CLOSED_DATE], basis });

      it('S53 "21일(토) 휴관"(달 없음) → 토요일은 시설이 있어도 확인 필요', () => {
        const text = '10:00~18:00 / 21일(토) 휴관';
        for (const date of [SAT, NEXT_SAT]) {
          expect(textRun(OPEN_MONDAY, text, date, '14:00', '16:00')).toEqual(MISSING('merged'));
          expect(textRun(null, text, date, '14:00', '16:00')).toEqual(MISSING('exhibition'));
        }
        expect(textRun(OPEN_MONDAY, text, WED, '14:00', '16:00')).toMatchObject({ result: 'possible', basis: 'merged' });
        // 플래그 off면 지금과 같다
        expect(textRun(OPEN_MONDAY, text, SAT, '14:00', '16:00', OFF)).toMatchObject({ result: 'possible', basis: 'venue' });
      });

      it('S54 "2026-11-21(토) 휴관"(연도까지) → 그날만 불가, 다른 토요일은 가능', () => {
        const text = '10:00~18:00 / 2026-11-21(토) 휴관';
        expect(textRun(OPEN_MONDAY, text, SAT, '14:00', '16:00')).toEqual(CLOSED_DATE('merged'));
        expect(textRun(null, text, SAT, '14:00', '16:00')).toEqual(CLOSED_DATE('exhibition'));
        expect(textRun(OPEN_MONDAY, text, NEXT_SAT, '14:00', '16:00')).toMatchObject({ result: 'possible', basis: 'merged' });
        expect(textRun(null, text, NEXT_SAT, '14:00', '16:00')).toMatchObject({ result: 'possible', basis: 'exhibition' });
      });

      it('S55 "11월 21일(월) 휴관"(요일이 날짜와 안 맞음) → 11/21은 불가, 월요일은 확인 필요', () => {
        const text = '10:00~18:00 / 11월 21일(월) 휴관';
        expect(textRun(OPEN_MONDAY, text, SAT, '14:00', '16:00')).toEqual(CLOSED_DATE('merged'));
        expect(textRun(OPEN_MONDAY, text, MON, '14:00', '16:00')).toEqual(MISSING('merged'));
        expect(textRun(null, text, MON, '14:00', '16:00')).toEqual(MISSING('exhibition'));
      });

      it('S56 그날만 여는 날짜 예외가 있으면 예외가 이긴다', () => {
        const text = '10:00~18:00 / 21일(토) 휴관 / 11.28(토) 10:00~18:00 특별 개관';
        expect(textRun(OPEN_MONDAY, text, NEXT_SAT, '14:00', '16:00')).toMatchObject({ result: 'possible', basis: 'merged' });
        expect(textRun(OPEN_MONDAY, text, SAT, '14:00', '16:00')).toEqual(MISSING('merged'));
      });

      it('S57 "월요일이 공휴일인 경우 화요일 휴관" → 공휴일 다음 날만 확인 필요, 다른 화요일은 가능', () => {
        const text = '10:00~18:00 매주 월요일 휴관(월요일이 공휴일인 경우 화요일 휴관)';
        const AFTER_HOLIDAY = '2026-11-24';
        expect(textRun(OPEN_MONDAY, text, AFTER_HOLIDAY, '14:00', '16:00')).toEqual(MISSING('merged'));
        expect(textRun(null, text, AFTER_HOLIDAY, '14:00', '16:00')).toEqual(MISSING('exhibition'));
        expect(textRun(OPEN_MONDAY, text, '2026-11-17', '14:00', '16:00')).toMatchObject({ result: 'possible', basis: 'merged' });
        expect(textRun(null, text, '2026-11-17', '14:00', '16:00')).toMatchObject({ result: 'possible', basis: 'exhibition' });
        // 공휴일이 아닌 월요일은 원문대로 휴관
        expect(textRun(OPEN_MONDAY, text, MON, '14:00', '16:00')).toEqual({
          result: 'impossible', reasons: [REASONS.CLOSED_WEEKDAY('월')], basis: 'merged',
        });
        // 시설 규칙이 이미 그날을 닫으면(공휴일 다음 날 휴관) 시설 사유 그대로
        expect(textRun(BASE_VENUE, text, AFTER_HOLIDAY, '14:00', '16:00')).toMatchObject({ result: 'impossible', basis: 'merged' });
      });

      it('S57-2 조건의 주어 요일(월)에 걸린 공휴일·연휴 뒤만 본다', () => {
        const text = '10:00~18:00 매주 월요일 휴관(월요일이 공휴일인 경우 화요일 휴관)';
        const exhibition = { ...BASE_EXHIBITION, hoursText: text, operatingHours: parseHours(text, 2026, 2027) };
        const run = (date: string, holidays: string[]) =>
          judgeResolved(
            { exhibition, date, stayStart: '14:00', stayEnd: '16:00', holidays },
            resolveSchedule(OPEN_MONDAY, exhibition.operatingHours, ON),
          );
        // 수요일 공휴일(가정) 다음 날 목요일은 그대로 가능
        expect(run('2026-11-26', ['2026-11-25'])).toMatchObject({ result: 'possible', basis: 'merged' });
        // 일·월·화 연휴(가정)에 월요일이 끼면 연휴 다음 날 수요일도 확인 필요
        expect(run('2026-11-25', ['2026-11-22', '2026-11-23', '2026-11-24'])).toEqual(MISSING('merged'));
      });

      it('S58 "12.1.(화)부터 휴관" → 12/1부터 시설과 관계없이 불가, 그 전은 가능', () => {
        const text = '10:00~18:00 / 12.1.(화)부터 휴관';
        for (const date of ['2026-12-02', '2026-12-08']) {
          expect(textRun(OPEN_MONDAY, text, date, '14:00', '16:00')).toEqual(CLOSED_DATE('merged'));
          expect(textRun(null, text, date, '14:00', '16:00')).toEqual(CLOSED_DATE('exhibition'));
        }
        // 화요일을 매주 닫지 않는다
        expect(textRun(OPEN_MONDAY, text, '2026-11-24', '14:00', '16:00')).toMatchObject({ result: 'possible', basis: 'merged' });
        expect(textRun(null, text, '2026-11-17', '14:00', '16:00')).toMatchObject({ result: 'possible', basis: 'exhibition' });
      });

      it('S59 "12.1.(화)부터 12.31.(목)까지 휴관" → 기간만 불가, 목요일을 매주 닫지 않는다', () => {
        const text = '10:00~18:00 / 12.1.(화)부터 12.31.(목)까지 휴관';
        expect(textRun(OPEN_MONDAY, text, '2026-12-03', '14:00', '16:00')).toEqual(CLOSED_DATE('merged'));
        expect(textRun(null, text, '2026-12-03', '14:00', '16:00')).toEqual(CLOSED_DATE('exhibition'));
        for (const date of ['2026-11-26', '2027-01-07']) {
          expect(textRun(OPEN_MONDAY, text, date, '14:00', '16:00')).toMatchObject({ result: 'possible', basis: 'merged' });
          expect(textRun(null, text, date, '14:00', '16:00')).toMatchObject({ result: 'possible', basis: 'exhibition' });
        }
      });

      it('S60 휴관 기간 뒤에 다시 여는 절이 있으면 그 날부터는 기간 휴관이 아니다', () => {
        const text = '10:00~18:00 / 12.1.(화)부터 휴관 / 12.15.(화)부터 정상 운영';
        expect(textRun(OPEN_MONDAY, text, '2026-12-08', '14:00', '16:00')).toEqual(CLOSED_DATE('merged'));
        expect(textRun(OPEN_MONDAY, text, '2026-12-16', '14:00', '16:00')).toMatchObject({ result: 'possible', basis: 'merged' });
        // 시설이 없어도 다시 연 뒤는 전시 문구대로 가능 (휴관 기간이 12/14에 끝난다)
        expect(textRun(null, text, '2026-12-16', '14:00', '16:00')).toMatchObject({ result: 'possible', basis: 'exhibition' });
      });
    });

    /**
     * 해석기가 날짜의 해를 잘못 정하던 휴관 말(#92 재리뷰). 전시 기간을 바꿔 가며 본다.
     * 운영시간은 수집 스크립트처럼 parseHours(원문, 시작 연도, 종료 연도, { start, end })로 만든다.
     */
    describe('문제 4: 휴관 날짜의 해 (시설 연결·미연결 모두)', () => {
      const MISSING = (basis: string) => ({ result: 'unknown', reasons: [REASONS.MISSING_HOURS], basis });
      const CLOSED_DATE = (basis: string) => ({ result: 'impossible', reasons: [REASONS.CLOSED_DATE], basis });
      const POSSIBLE = (basis: string) => ({ result: 'possible', basis });
      const spanRun = (venue: Venue | null, hoursText: string, start: string, end: string, date: string) => {
        const year = Number(start.slice(0, 4));
        const endYear = Number(end.slice(0, 4));
        const exhibition = {
          ...BASE_EXHIBITION,
          start,
          end,
          hoursText,
          operatingHours: parseHours(hoursText, year, endYear, { start, end }),
        };
        return judgeResolved(
          { exhibition, date, stayStart: '14:00', stayEnd: '16:00', holidays: HOLIDAYS },
          resolveSchedule(venue, exhibition.operatingHours, ON),
        );
      };
      /** 시설 연결(merged)·미연결(exhibition) 두 경우를 같이 본다 */
      const both = (hoursText: string, start: string, end: string, date: string, expected: (basis: string) => object) => {
        expect(spanRun(OPEN_MONDAY, hoursText, start, end, date)).toMatchObject(expected('merged'));
        expect(spanRun(null, hoursText, start, end, date)).toMatchObject(expected('exhibition'));
      };

      it('S61 "2026-11-21(월) 휴관"(연도까지 적었는데 요일이 안 맞음) → 11/21은 불가, 월요일은 확인 필요', () => {
        for (const text of ['10:00~18:00 / 2026-11-21(월) 휴관', '10:00~18:00 / 2026.11.21(월) 휴관']) {
          both(text, '2026-11-01', '2027-01-31', '2026-11-21', CLOSED_DATE);
          for (const date of [MON, '2026-11-30']) both(text, '2026-11-01', '2027-01-31', date, MISSING);
          // 다른 토요일은 그대로 가능
          both(text, '2026-11-01', '2027-01-31', '2026-11-28', POSSIBLE);
        }
      });

      it('S62 요일 없는 "1.5.부터 휴관" → 전시 시작보다 이르면 다음 해(2027-01-05)부터 불가', () => {
        const text = '10:00~18:00 / 1.5.부터 휴관';
        both(text, '2026-11-01', '2027-02-28', '2026-11-17', POSSIBLE);
        both(text, '2026-11-01', '2027-02-28', '2027-01-06', CLOSED_DATE);
        // 기간이 정해진 휴관도 전시 시작 전에 끝나면 다음 해로 본다
        const span = '10:00~18:00 / 1.5.부터 1.20.까지 휴관';
        both(span, '2026-03-01', '2027-02-28', '2026-11-17', POSSIBLE);
        both(span, '2026-03-01', '2027-02-28', '2027-01-06', CLOSED_DATE);
        both(span, '2026-03-01', '2027-02-28', '2027-01-21', POSSIBLE);
      });

      it('S63 상설전의 "12.1.(화)부터 휴관"(요일 맞는 해가 여럿) → 기간 휴관으로 쓰지 않고 확인 필요', () => {
        const text = '10:00~18:00 / 12.1.(화)부터 휴관';
        // 2020·2026·2037·2043·2048년 12월 1일이 모두 화요일이다
        both(text, '2020-03-01', '2049-12-31', '2026-11-17', MISSING);
        both(text, '2020-03-01', '2049-12-31', '2026-12-02', MISSING);
        // 가장 이른 후보(2020-12-01) 전은 그대로 가능
        both(text, '2020-03-01', '2049-12-31', '2020-11-17', POSSIBLE);
      });

      it('S64 요일 없는 "12.1.부터 휴관" → 전시 기간에 걸리는 해가 하나면 불가, 여럿이면 확인 필요', () => {
        const text = '10:00~18:00 / 12.1.부터 휴관';
        // 2027-12-01은 전시가 끝난 뒤라 2026년 하나뿐
        both(text, '2026-11-01', '2027-02-28', '2026-11-17', POSSIBLE);
        both(text, '2026-11-01', '2027-02-28', '2026-12-02', CLOSED_DATE);
        // 2026·2027년 둘 다 전시 기간 안
        both(text, '2026-03-01', '2027-12-31', '2026-11-17', POSSIBLE);
        both(text, '2026-03-01', '2027-12-31', '2026-12-02', MISSING);
        both(text, '2026-03-01', '2027-12-31', '2027-12-02', MISSING);
      });

      it('S65 "12.1.(화)부터 휴관, 12.15.(화) 재개관" → 12/14까지만 불가, "휴관 종료"는 휴관이 아니다', () => {
        const text = '10:00~18:00 / 12.1.(화)부터 휴관, 12.15.(화) 재개관';
        both(text, '2026-11-01', '2027-02-28', '2026-12-10', CLOSED_DATE);
        both(text, '2026-11-01', '2027-02-28', '2026-12-20', POSSIBLE);
        both('10:00~18:00 / 12.1.부터 휴관 종료, 정상 개관', '2026-11-01', '2027-02-28', '2026-12-10', POSSIBLE);
        // 휴관 요일이 바뀐다는 안내는 그날부터 모든 요일 휴관이 아니다 (12/10 목)
        both('10:00~18:00 매주 월요일 휴관 / 12.1.부터 휴관: 매주 화요일', '2026-11-01', '2027-02-28', '2026-12-10', POSSIBLE);
      });

      it('S66 "1.5.(월)부터 휴관"(요일은 2026년에만 맞음) → 11월 시작 전시에서 확실한 불가가 아니라 확인 필요', () => {
        both('10:00~18:00 / 1.5.(월)부터 휴관', '2026-11-01', '2027-02-28', '2026-11-18', MISSING);
      });

      it('S67 휴관이 아닌 절의 해: "1.5.부터 휴관 / 1.20.부터 금 21:00까지" → 1/19까지 불가, 1/20부터 연다', () => {
        const text = '10:00~18:00 / 1.5.부터 휴관 / 1.20.부터 금 21:00까지';
        both(text, '2026-11-01', '2027-02-28', '2027-01-15', CLOSED_DATE);
        both(text, '2026-11-01', '2027-02-28', '2027-01-20', POSSIBLE);
        // 쓰지 않는 해의 후보로 휴관을 자르지 않는다 (2026년 해석이면 2027-11-15도 휴관 기간)
        both('10:00~18:00 / 11.1.부터 금 21:00까지 / 12.1.부터 휴관', '2026-03-01', '2027-12-31', '2027-11-15', MISSING);
      });
    });

    describe('문제 5: 조건부 공휴일 휴관의 주어·부정 (시설 연결·미연결 모두)', () => {
      it('S68 "공휴일인 경우 정상 운영하지 않고 휴관" → 공휴일은 불가', () => {
        const text = '10:00~18:00, 공휴일인 경우 정상 운영하지 않고 휴관';
        expect(textRun(OPEN_MONDAY, text, HOLIDAY_MON, '14:00', '16:00')).toMatchObject({ result: 'impossible', basis: 'merged' });
        expect(textRun(null, text, HOLIDAY_MON, '14:00', '16:00')).toMatchObject({ result: 'impossible', basis: 'exhibition' });
      });

      it('S69 "토·일요일이 공휴일인 경우 다음 평일 휴관" → 토요일을 매주 닫지 않는다', () => {
        const text = '10:00~18:00 매주 월요일 휴관, 토·일요일이 공휴일인 경우 다음 평일 휴관';
        expect(textRun(OPEN_MONDAY, text, '2026-11-21', '14:00', '16:00')).toMatchObject({ result: 'possible', basis: 'merged' });
        expect(textRun(null, text, '2026-11-21', '14:00', '16:00')).toMatchObject({ result: 'possible', basis: 'exhibition' });
        // 매주 월요일은 그대로 휴관
        expect(textRun(OPEN_MONDAY, text, MON, '14:00', '16:00')).toEqual({
          result: 'impossible', reasons: [REASONS.CLOSED_WEEKDAY('월')], basis: 'merged',
        });
      });
    });
  });
});
