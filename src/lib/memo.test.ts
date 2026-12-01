import { describe, expect, it } from 'vitest';
import {
  cleanSharedMemo,
  MEMO_LINK_RE,
  MEMO_PHONE_RE,
  memoLength,
  normalizeSharedMemo,
  SHARED_MEMO_MAX,
  sharedMemoProblem,
} from './memo';

describe('normalizeSharedMemo', () => {
  it('앞뒤 공백을 지운다', () => {
    expect(normalizeSharedMemo('  조용하고 좋았어요 \n ')).toBe('조용하고 좋았어요');
  });

  it('가운데 연속 공백과 줄바꿈은 그대로 둔다', () => {
    expect(normalizeSharedMemo('첫 줄   공백\n\n둘째 줄')).toBe('첫 줄   공백\n\n둘째 줄');
    // 빈 줄 3줄까지는 그대로
    expect(normalizeSharedMemo('가\n\n\n\n나')).toBe('가\n\n\n\n나');
  });

  it('빈 줄이 3줄을 넘으면 3줄로 줄인다 (공백만 있는 줄도 빈 줄)', () => {
    expect(normalizeSharedMemo('가\n\n\n\n\n\n\n나')).toBe('가\n\n\n\n나');
    expect(normalizeSharedMemo('가\n \n\t\n  \n \n나')).toBe('가\n\n\n\n나');
  });

  it('\\r\\n은 \\n으로 맞춘다', () => {
    expect(normalizeSharedMemo('가\r\n나\r다')).toBe('가\n나\n다');
  });

  it('비었거나 공백만 있으면 null, 문자열이 아니면 null', () => {
    expect(normalizeSharedMemo('')).toBeNull();
    expect(normalizeSharedMemo('  \n\t ')).toBeNull();
    expect(normalizeSharedMemo(undefined)).toBeNull();
    expect(normalizeSharedMemo(null)).toBeNull();
    expect(normalizeSharedMemo(123)).toBeNull();
  });

  it('1~300자 (코드 포인트 기준, 앞뒤 공백은 빼고 센다)', () => {
    expect(normalizeSharedMemo('가')).toBe('가');
    expect(normalizeSharedMemo('가'.repeat(SHARED_MEMO_MAX))).toBe('가'.repeat(300));
    expect(normalizeSharedMemo(`  ${'가'.repeat(300)}  `)).toBe('가'.repeat(300));
    expect(normalizeSharedMemo('가'.repeat(301))).toBeNull();
    // 이모지(서로게이트 쌍)는 한 글자
    expect(memoLength('🎨'.repeat(300))).toBe(300);
    expect(normalizeSharedMemo('🎨'.repeat(300))).not.toBeNull();
  });

  it('링크(http:// · https:// · www.)가 있으면 null (대소문자 무시)', () => {
    for (const bad of ['자세히는 http://a.kr', 'https://example.com 참고', 'www.naver.com', 'WWW.EXAMPLE.COM', 'HTTPS://X.Y']) {
      expect(normalizeSharedMemo(bad), bad).toBeNull();
      expect(sharedMemoProblem(bad)).toBe('link');
    }
  });

  it('전화번호 형태(0으로 시작 2~3자리 - 3~4자리 - 4자리, 구분자 - 공백 . 없음)면 null', () => {
    for (const bad of ['010-1234-5678', '010 1234 5678', '010.1234.5678', '01012345678', '02-123-4567', '031-1234-5678', '연락 주세요 010-123-4567 감사']) {
      expect(normalizeSharedMemo(bad), bad).toBeNull();
      expect(sharedMemoProblem(bad)).toBe('phone');
    }
  });

  it('전화번호가 아닌 숫자는 받는다', () => {
    for (const ok of ['2026년 11월 30일 관람', '작품 12점, 3층까지', '입장료 15000원', '1234-5678', '10-1234-5678']) {
      expect(normalizeSharedMemo(ok), ok).toBe(ok);
    }
  });

  it('이유: empty · too-long · link · phone, 통과하면 null', () => {
    expect(sharedMemoProblem('')).toBe('empty');
    expect(sharedMemoProblem('가'.repeat(301))).toBe('too-long');
    expect(sharedMemoProblem('좋았어요')).toBeNull();
  });

  it('정규식 상수는 서버 SQL 검사와 같은 규칙', () => {
    expect(MEMO_LINK_RE.test('http://')).toBe(true);
    expect(MEMO_LINK_RE.test('https://')).toBe(true);
    expect(MEMO_LINK_RE.test('www.')).toBe(true);
    expect(MEMO_LINK_RE.test('www')).toBe(false);
    expect(MEMO_PHONE_RE.test('0212345678')).toBe(true);
    expect(MEMO_PHONE_RE.test('010-1234-567')).toBe(false);
  });

  it('cleanSharedMemo는 검사 없이 정리만 한다 (글자 수 표시용)', () => {
    expect(cleanSharedMemo('  www.a.com  ')).toBe('www.a.com');
    expect(cleanSharedMemo(undefined)).toBe('');
  });
});
