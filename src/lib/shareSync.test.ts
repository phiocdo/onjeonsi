import { describe, expect, it, vi } from 'vitest';

// 실제 Supabase를 부르지 않게 서버 함수를 바꿔 둔다 (대기열 테스트는 run을 주입한다)
vi.mock('./sharedRatings', () => ({
  shareRating: vi.fn(),
  deleteMyShared: vi.fn(),
  refreshStats: vi.fn(),
}));
// .env.local이 있어도 테스트에서 실제 클라이언트를 만들지 않는다
vi.mock('./supabase', () => ({ supabase: null }));

import type { VisitRecord } from '../types/records';
import { ARCHIVE_KEY, emptyArchive, loadArchive, mergeImport, parseImport, saveArchive, type ArchiveStorage } from './archive';
import { deleteMyShared, shareRating, type ShareRatingResult } from './sharedRatings';
import {
  BACKFILL_KEY,
  backfillShared,
  clearAndSync,
  createShareQueue,
  DELETE_ALL_KEY,
  planShareSync,
  replanFromRecords,
  runShareJob,
  saveAndSync,
  latestSharedRecord,
  sharedMemoOf,
  sharedRecordIdByExhibition,
  type ShareJob,
} from './shareSync';

function record(over: Partial<VisitRecord> & Pick<VisitRecord, 'id' | 'exhibitionId'>): VisitRecord {
  return {
    exhibition: {
      title: '전시',
      venueName: '시설',
      venueId: 'venue-a',
      field: '전시/미술',
      imageUrl: null,
      start: '2026-01-01',
      end: '2026-12-31',
    },
    date: '2026-11-01',
    rating: 4,
    visitMinutes: 60,
    note: '',
    shared: true,
    createdAt: '2026-11-01T10:00:00.000Z',
    ...over,
  };
}

describe('planShareSync', () => {
  it('그 전시에 남은 공유 기록이 없으면 delete', () => {
    expect(planShareSync([], 'ex-1')).toEqual({ type: 'delete', exhibitionId: 'ex-1' });
  });

  it('공유 기록이 여러 건이면 createdAt이 가장 최근인 기록의 값으로 upsert (시설 id는 기록 사본에서)', () => {
    const records = [
      record({ id: 'a', exhibitionId: 'ex-1', rating: 2, visitMinutes: 30, createdAt: '2026-11-01T10:00:00.000Z' }),
      record({
        id: 'b',
        exhibitionId: 'ex-1',
        rating: 5,
        visitMinutes: 120,
        createdAt: '2026-11-03T10:00:00.000Z',
        exhibition: { ...record({ id: 'x', exhibitionId: 'ex-1' }).exhibition, venueId: 'venue-ended' },
      }),
      record({ id: 'c', exhibitionId: 'ex-1', rating: 3, visitMinutes: 45, createdAt: '2026-11-02T10:00:00.000Z' }),
    ];
    expect(planShareSync(records, 'ex-1')).toEqual({
      type: 'upsert',
      payload: { exhibitionId: 'ex-1', venueId: 'venue-ended', stars: 5, minutes: 120, tags: [], memo: null },
    });
  });

  it('createdAt이 같으면 목록에서 앞의 기록을 쓴다', () => {
    const records = [
      record({ id: 'a', exhibitionId: 'ex-1', rating: 1 }),
      record({ id: 'b', exhibitionId: 'ex-1', rating: 5 }),
    ];
    expect(planShareSync(records, 'ex-1')).toMatchObject({ type: 'upsert', payload: { stars: 1 } });
  });

  it('공유 안 된 기록만 있으면 delete (그 값이 최신이어도 올리지 않는다)', () => {
    const records = [
      record({ id: 'a', exhibitionId: 'ex-1', shared: false, createdAt: '2026-11-05T00:00:00.000Z' }),
      record({ id: 'b', exhibitionId: 'ex-1', shared: false }),
    ];
    expect(planShareSync(records, 'ex-1')).toEqual({ type: 'delete', exhibitionId: 'ex-1' });
  });

  it('다른 전시의 공유 기록은 영향을 주지 않는다', () => {
    const records = [
      record({ id: 'a', exhibitionId: 'ex-2', rating: 5, createdAt: '2026-11-09T00:00:00.000Z' }),
      record({ id: 'b', exhibitionId: 'ex-1', rating: 3 }),
    ];
    expect(planShareSync(records, 'ex-1')).toEqual({
      type: 'upsert',
      payload: { exhibitionId: 'ex-1', venueId: 'venue-a', stars: 3, minutes: 60, tags: [], memo: null },
    });
    expect(planShareSync(records.slice(0, 1), 'ex-1')).toEqual({ type: 'delete', exhibitionId: 'ex-1' });
  });
});

describe('planShareSync 태그', () => {
  it('공유하면 그 최신 공유 기록의 태그를 정리해서 넣는다', () => {
    const records = [
      record({ id: 'old', exhibitionId: 'ex-1', tags: ['예전'], createdAt: '2026-11-01T10:00:00.000Z' }),
      record({ id: 'new', exhibitionId: 'ex-1', tags: ['#조용함', '조용함', 'Date'], createdAt: '2026-11-02T10:00:00.000Z' }),
    ];
    expect(planShareSync(records, 'ex-1')).toMatchObject({ type: 'upsert', payload: { tags: ['조용함', 'date'] } });
  });

  it('비공개 기록의 태그는 더 최신이어도 나가지 않는다', () => {
    const records = [
      record({ id: 'pub', exhibitionId: 'ex-1', tags: ['공개 태그'], createdAt: '2026-11-01T10:00:00.000Z' }),
      record({ id: 'priv', exhibitionId: 'ex-1', shared: false, tags: ['비공개 태그'], createdAt: '2026-11-05T10:00:00.000Z' }),
    ];
    const plan = planShareSync(records, 'ex-1');
    expect(plan).toMatchObject({ type: 'upsert', payload: { tags: ['공개 태그'] } });
    expect(JSON.stringify(plan)).not.toContain('비공개 태그');
    // 비공개 기록만 남으면 delete라 태그가 나갈 길이 없다
    expect(planShareSync(records.slice(1), 'ex-1')).toEqual({ type: 'delete', exhibitionId: 'ex-1' });
  });

  it('태그가 없는 기록은 빈 배열 (서버의 예전 태그를 지운다)', () => {
    expect(planShareSync([record({ id: 'a', exhibitionId: 'ex-1' })], 'ex-1')).toMatchObject({ payload: { tags: [], memo: null } });
  });

  it('메모 공개에 동의하지 않은 기록의 메모와 날짜는 payload에 없다 (memo는 null)', () => {
    const plan = planShareSync([record({ id: 'a', exhibitionId: 'ex-1', note: '비밀 메모', date: '2026-11-03', tags: ['조용함'] })], 'ex-1');
    if (plan.type !== 'upsert') throw new Error('upsert여야 함');
    expect(Object.keys(plan.payload).sort()).toEqual(['exhibitionId', 'memo', 'minutes', 'stars', 'tags', 'venueId']);
    expect(plan.payload.memo).toBeNull();
    expect(JSON.stringify(plan)).not.toContain('비밀 메모');
    expect(JSON.stringify(plan)).not.toContain('2026-11-03');
  });

  it('예전 기록 올리기와 다시 시도 재계산도 같은 태그를 보낸다', () => {
    const records = [record({ id: 'a', exhibitionId: 'ex-1', tags: ['조용함'] }), record({ id: 'b', exhibitionId: 'ex-2', shared: false, tags: ['비공개'] })];
    const submit = vi.fn<(job: ShareJob) => void>();
    const map = new Map<string, string>();
    backfillShared({ getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) }, records, { enabled: true, queue: { submit }, now: new Date(0) });
    expect(submit.mock.calls.map(([job]) => job)).toEqual([{ type: 'upsert', payload: expect.objectContaining({ exhibitionId: 'ex-1', tags: ['조용함'] }) }]);
    expect(replanFromRecords(records, ['ex-1', 'ex-2'])).toEqual([
      { type: 'upsert', payload: expect.objectContaining({ exhibitionId: 'ex-1', tags: ['조용함'] }) },
      { type: 'delete', exhibitionId: 'ex-2' },
    ]);
  });
});

describe('아카이브 가져오기는 서버에 보내지 않는다', () => {
  // 화면(Archive.tsx IMPORT)과 같은 순서: parseImport → mergeImport → saveAndSync(전시 id 없이).
  // 다음에 화면을 열 때 도는 예전 기록 올리기(backfillShared)도 가져온 기록을 올리지 않아야 한다
  it('파일에서 공유가 켜져 있던 기록도 공유가 꺼진 채 저장되고, 서버 작업이 하나도 생기지 않는다', () => {
    const file = JSON.stringify({ version: 2, records: [record({ id: 'a', exhibitionId: 'ex-1', shared: true, tags: ['조용함'] })], interests: [] });
    const parsed = parseImport(file, () => undefined, '2026-11-30');
    if (!parsed.ok) throw new Error(`가져오기 실패: ${parsed.error}`);
    const merged = mergeImport(emptyArchive(), parsed.value);
    expect(merged.added).toBe(1);

    const submit = vi.fn<(job: ShareJob) => void>();
    const mem = new Map<string, string>();
    const storage: ArchiveStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) };
    expect(saveAndSync(storage, merged.data, [], { submit })).toBe(true);
    const saved = loadArchive(storage, () => undefined).data.records;
    expect(backfillShared(storage, saved, { enabled: true, queue: { submit }, now: new Date(0) })).toBe(0);

    expect(saved.map((r) => r.shared)).toEqual([false]);
    expect(submit).not.toHaveBeenCalled();
  });
});

describe('planShareSync 전시 기간 밖 기록', () => {
  // 발견 경위: 12/21에 시작하는 전시에 11/23 관람 기록이 공유됐다
  const notStarted = { ...record({ id: 'x', exhibitionId: 'ex-1' }).exhibition, start: '2026-12-21', end: '2026-12-29' };
  const before = record({ id: 'before', exhibitionId: 'ex-1', date: '2026-11-23', exhibition: notStarted, rating: 1, createdAt: '2026-11-23T10:00:00.000Z' });

  it('기간 밖 공유 기록만 있으면 upsert 없이 delete (기록은 그대로 둔다)', () => {
    const records = [before];
    expect(planShareSync(records, 'ex-1', '2026-11-23')).toEqual({ type: 'delete', exhibitionId: 'ex-1' });
    expect(records[0]).toBe(before);
    expect(before.shared).toBe(true);
  });

  it('종료일 뒤 기록도 빠진다', () => {
    const ended = { ...notStarted, start: '2026-10-01', end: '2026-11-10' };
    expect(planShareSync([record({ id: 'a', exhibitionId: 'ex-1', date: '2026-11-11', exhibition: ended })], 'ex-1', '2026-11-23')).toEqual({ type: 'delete', exhibitionId: 'ex-1' });
  });

  it('같은 전시에 기간 안 기록이 있으면 (더 오래됐어도) 그 기록 기준으로 upsert', () => {
    const inside = record({ id: 'in', exhibitionId: 'ex-1', date: '2026-12-22', exhibition: notStarted, rating: 5, createdAt: '2026-11-01T10:00:00.000Z' });
    expect(planShareSync([before, inside], 'ex-1', '2026-12-30')).toEqual({
      type: 'upsert',
      payload: { exhibitionId: 'ex-1', venueId: 'venue-a', stars: 5, minutes: 60, tags: [], memo: null },
    });
  });

  it('공유에서는 FUTURE를 보지 않는다 (기간 안이면 오늘 이후 날짜도 나간다)', () => {
    expect(planShareSync([record({ id: 'a', exhibitionId: 'ex-1', date: '2026-11-24' })], 'ex-1', '2026-11-23')).toMatchObject({ type: 'upsert' });
  });

  it('기간 정보가 없는 기록은 기간 검사를 하지 않는다', () => {
    const unknown = { ...notStarted, start: null, end: null };
    expect(planShareSync([record({ id: 'a', exhibitionId: 'ex-1', date: '2020-01-01', exhibition: unknown })], 'ex-1', '2026-11-23')).toMatchObject({ type: 'upsert' });
  });

  it('저장·예전 기록 올리기·다시 시도 재계산 모두 같은 경로로 빠진다', () => {
    const records = [before];
    const submit = vi.fn<(job: ShareJob) => void>();
    const mem = new Map<string, string>();
    const storage: ArchiveStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) };
    expect(saveAndSync(storage, { ...emptyArchive(), records }, ['ex-1'], { submit })).toBe(true);
    backfillShared(storage, records, { enabled: true, queue: { submit }, now: new Date(0) });
    const deleteOnly = { type: 'delete', exhibitionId: 'ex-1' };
    expect(submit.mock.calls.map(([job]) => job)).toEqual([deleteOnly, deleteOnly]);
    expect(replanFromRecords(records, ['ex-1'])).toEqual([deleteOnly]);
    expect(replanFromRecords(records, [DELETE_ALL_KEY])).toEqual([{ type: 'deleteAll' }, deleteOnly]);
  });
});

const upsert =(exhibitionId: string, stars = 4): ShareJob => ({
  type: 'upsert',
  payload: { exhibitionId, venueId: null, stars, minutes: 60 },
});
const ok: ShareRatingResult = { ok: true };
const fail: ShareRatingResult = { ok: false, reason: 'offline' };

describe('createShareQueue', () => {
  it('실패하면 대기 작업으로 남고, 다시 시도해 성공하면 지우고 onSuccess를 부른다', async () => {
    const run = vi.fn<(job: ShareJob) => Promise<ShareRatingResult>>().mockResolvedValueOnce(fail).mockResolvedValue(ok);
    const onSuccess = vi.fn();
    const q = createShareQueue({ run, onSuccess });

    q.submit({ type: 'delete', exhibitionId: 'ex-1' });
    await q.idle();
    expect(q.getSnapshot()).toEqual({ pendingCount: 1, busy: false, memoRejected: false });
    expect(onSuccess).not.toHaveBeenCalled();

    q.retryAll();
    await q.idle();
    expect(run).toHaveBeenCalledTimes(2);
    expect(q.getSnapshot().pendingCount).toBe(0);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('같은 전시에 새 작업이 오면 대기 작업을 덮어쓴다', async () => {
    const run = vi.fn<(job: ShareJob) => Promise<ShareRatingResult>>().mockResolvedValue(fail);
    const q = createShareQueue({ run });

    q.submit(upsert('ex-1'));
    await q.idle();
    q.submit({ type: 'delete', exhibitionId: 'ex-1' });
    q.submit(upsert('ex-2'));
    await q.idle();
    expect(q.getSnapshot().pendingCount).toBe(2);

    run.mockClear();
    run.mockResolvedValue(ok);
    q.retryAll();
    await q.idle();
    expect(run.mock.calls.map(([job]) => job)).toEqual([{ type: 'delete', exhibitionId: 'ex-1' }, upsert('ex-2')]);
  });

  it('아직 보내지 않은 작업은 더 새 작업이 오면 건너뛴다', async () => {
    let release!: () => void;
    const run = vi.fn<(job: ShareJob) => Promise<ShareRatingResult>>().mockImplementationOnce(
      () => new Promise((resolve) => { release = () => resolve(ok); }),
    ).mockResolvedValue(ok);
    const q = createShareQueue({ run });

    q.submit(upsert('ex-0'));
    q.submit(upsert('ex-1', 2));
    q.submit({ type: 'delete', exhibitionId: 'ex-1' });
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    expect(q.getSnapshot().busy).toBe(true);
    release();
    await q.idle();
    expect(run.mock.calls.map(([job]) => job)).toEqual([upsert('ex-0'), { type: 'delete', exhibitionId: 'ex-1' }]);
  });

  it("'disabled'(환경변수 없음)면 대기 작업을 만들지 않는다", async () => {
    const run = vi.fn<(job: ShareJob) => Promise<ShareRatingResult>>().mockResolvedValue({ ok: false, reason: 'disabled' });
    const q = createShareQueue({ run });
    q.submit(upsert('ex-1'));
    q.submit({ type: 'deleteAll' });
    await q.idle();
    expect(q.getSnapshot().pendingCount).toBe(0);
  });

  it('전체 삭제는 앞선 대기 작업을 버리고, 실패하면 전체 삭제 하나만 남는다', async () => {
    const run = vi.fn<(job: ShareJob) => Promise<ShareRatingResult>>().mockResolvedValue(fail);
    const q = createShareQueue({ run });
    q.submit(upsert('ex-1'));
    await q.idle();
    q.submit({ type: 'deleteAll' });
    await q.idle();
    expect(q.getSnapshot().pendingCount).toBe(1);

    run.mockClear();
    run.mockResolvedValue(ok);
    q.retryAll();
    await q.idle();
    expect(run.mock.calls.map(([job]) => job)).toEqual([{ type: 'deleteAll' }]);
  });

  it('전체 삭제가 대기 중일 때 새로 공유한 기록은 전체 삭제를 다시 시도해 성공한 뒤 다시 올린다', async () => {
    const run = vi.fn<(job: ShareJob) => Promise<ShareRatingResult>>()
      .mockResolvedValueOnce(fail) // 전체 삭제 실패
      .mockResolvedValue(ok);
    const q = createShareQueue({ run });
    q.submit({ type: 'deleteAll' });
    await q.idle();
    q.submit(upsert('ex-9', 5));
    await q.idle();
    expect(q.getSnapshot().pendingCount).toBe(1);

    run.mockClear();
    q.retryAll();
    await q.idle();
    expect(run.mock.calls.map(([job]) => job)).toEqual([{ type: 'deleteAll' }, upsert('ex-9', 5)]);
    expect(q.getSnapshot().pendingCount).toBe(0);
  });

  it('run이 예외를 던져도 대기 작업으로 남는다', async () => {
    const run = vi.fn<(job: ShareJob) => Promise<ShareRatingResult>>().mockRejectedValue(new Error('boom'));
    const q = createShareQueue({ run });
    q.submit({ type: 'delete', exhibitionId: 'ex-1' });
    await q.idle();
    expect(q.getSnapshot()).toEqual({ pendingCount: 1, busy: false, memoRejected: false });
  });
});

describe('runShareJob', () => {
  it("삭제의 'no_session'(공유한 적 없는 브라우저)은 성공으로 본다", async () => {
    vi.mocked(deleteMyShared).mockResolvedValue({ ok: false, reason: 'no_session' });
    expect(await runShareJob({ type: 'delete', exhibitionId: 'ex-1' })).toEqual({ ok: true });
    expect(await runShareJob({ type: 'deleteAll' })).toEqual({ ok: true });
    expect(vi.mocked(deleteMyShared).mock.calls).toEqual([['ex-1'], [undefined]]);
  });

  it('삭제의 다른 실패와 disabled는 그대로 돌려준다', async () => {
    vi.mocked(deleteMyShared).mockResolvedValueOnce({ ok: false, reason: 'delete_failed' }).mockResolvedValueOnce({ ok: false, reason: 'disabled' });
    expect(await runShareJob({ type: 'delete', exhibitionId: 'ex-1' })).toEqual({ ok: false, reason: 'delete_failed' });
    expect(await runShareJob({ type: 'deleteAll' })).toEqual({ ok: false, reason: 'disabled' });
  });

  it('upsert는 shareRating 결과를 그대로 돌려준다', async () => {
    vi.mocked(shareRating).mockResolvedValue({ ok: false, reason: 'no_session' });
    expect(await runShareJob(upsert('ex-1'))).toEqual({ ok: false, reason: 'no_session' });
    expect(shareRating).toHaveBeenCalledWith({ exhibitionId: 'ex-1', venueId: null, stars: 4, minutes: 60 });
  });

  it('전체 삭제 키 이름', () => {
    expect(DELETE_ALL_KEY).toBe('전체 삭제');
  });
});

// ─── 저장소와 함께 쓰는 흐름 ────────────────────────────────

/** 메모리 저장소. fail* 옵션으로 저장소 오류를 흉내 낸다 */
function memoryStorage(opts: { failSet?: boolean; failRemove?: boolean; failGet?: boolean } = {}) {
  const map = new Map<string, string>();
  const storage: ArchiveStorage = {
    getItem: (k) => {
      if (opts.failGet) throw new Error('blocked');
      return map.get(k) ?? null;
    },
    setItem: (k, v) => {
      if (opts.failSet) throw new Error('quota');
      map.set(k, v);
    },
    removeItem: (k) => {
      if (opts.failRemove) throw new Error('blocked');
      map.delete(k);
    },
  };
  return { storage, map };
}

const withRecords = (records: VisitRecord[]) => ({ ...emptyArchive(), records });
const fakeQueue = () => ({ submit: vi.fn<(job: ShareJob) => void>() });

describe('saveAndSync / clearAndSync', () => {
  it('저장에 실패하면 서버 작업을 보내지 않고 false', () => {
    const { storage } = memoryStorage({ failSet: true });
    const queue = fakeQueue();
    expect(saveAndSync(storage, withRecords([record({ id: 'r1', exhibitionId: 'ex-1' })]), ['ex-1'], queue)).toBe(false);
    expect(queue.submit).not.toHaveBeenCalled();
  });

  it('저장에 성공하면 전시마다(중복 없이) planShareSync 결과를 보낸다', () => {
    const { storage } = memoryStorage();
    const queue = fakeQueue();
    const next = withRecords([record({ id: 'r1', exhibitionId: 'ex-1', rating: 5 })]);
    expect(saveAndSync(storage, next, ['ex-1', 'ex-2', 'ex-1'], queue)).toBe(true);
    expect(queue.submit.mock.calls.map(([job]) => job)).toEqual([planShareSync(next.records, 'ex-1'), { type: 'delete', exhibitionId: 'ex-2' }]);
  });

  it('전시 id가 없으면(관심 분야 변경 등) 저장만 한다', () => {
    const { storage, map } = memoryStorage();
    const queue = fakeQueue();
    expect(saveAndSync(storage, { ...emptyArchive(), interests: ['전시/미술'] }, [], queue)).toBe(true);
    expect(map.has(ARCHIVE_KEY)).toBe(true);
    expect(queue.submit).not.toHaveBeenCalled();
  });

  it('전체 삭제: 저장소에서 지우지 못하면 서버를 부르지 않고 false, 지웠으면 deleteAll', () => {
    const queue = fakeQueue();
    expect(clearAndSync(memoryStorage({ failRemove: true }).storage, queue)).toBe(false);
    expect(queue.submit).not.toHaveBeenCalled();

    const { storage, map } = memoryStorage();
    saveArchive(storage, withRecords([record({ id: 'r1', exhibitionId: 'ex-1' })]));
    map.set(BACKFILL_KEY, '2026-11-23T00:00:00.000Z');
    expect(clearAndSync(storage, queue)).toBe(true);
    expect(queue.submit.mock.calls).toEqual([[{ type: 'deleteAll' }]]);
    expect(map.has(ARCHIVE_KEY)).toBe(false);
    // 예전 공유 기록 올리기 표시는 전체 삭제에서도 남긴다
    expect(map.get(BACKFILL_KEY)).toBe('2026-11-23T00:00:00.000Z');
  });
});

describe('backfillShared', () => {
  const now = new Date('2026-11-23T01:02:03.000Z');
  const records = [
    record({ id: 'r1', exhibitionId: 'ex-1', rating: 3, createdAt: '2026-11-01T10:00:00.000Z' }),
    record({ id: 'r2', exhibitionId: 'ex-1', rating: 5, createdAt: '2026-11-02T10:00:00.000Z' }),
    record({ id: 'r3', exhibitionId: 'ex-2', shared: false }),
    record({ id: 'r4', exhibitionId: 'ex-3', rating: 2 }),
  ];

  it('처음 열 때 공유 기록이 있는 전시마다 upsert를 한 번 보내고 실행 시각을 남긴다. 두 번째에는 보내지 않는다', () => {
    const { storage, map } = memoryStorage();
    const queue = fakeQueue();
    expect(backfillShared(storage, records, { enabled: true, queue, now })).toBe(2);
    expect(queue.submit.mock.calls.map(([job]) => job)).toEqual([planShareSync(records, 'ex-1'), planShareSync(records, 'ex-3')]);
    expect(queue.submit.mock.calls.every(([job]) => job.type === 'upsert')).toBe(true);
    expect(map.get(BACKFILL_KEY)).toBe(now.toISOString());

    queue.submit.mockClear();
    expect(backfillShared(storage, records, { enabled: true, queue, now })).toBe(0);
    expect(queue.submit).not.toHaveBeenCalled();
  });

  it('클라이언트가 없으면 하지 않고 표시도 남기지 않는다 (기본값은 supabase 모듈 기준)', () => {
    const { storage, map } = memoryStorage();
    const queue = fakeQueue();
    expect(backfillShared(storage, records, { enabled: false, queue, now })).toBe(0);
    expect(backfillShared(storage, records, { queue, now })).toBe(0);
    expect(queue.submit).not.toHaveBeenCalled();
    expect(map.has(BACKFILL_KEY)).toBe(false);
  });

  it('공유 기록이 없으면 아무것도 보내지 않아 익명 로그인도 하지 않는다', async () => {
    vi.mocked(shareRating).mockClear();
    const { storage, map } = memoryStorage();
    const q = createShareQueue({ run: runShareJob });
    expect(backfillShared(storage, [record({ id: 'r1', exhibitionId: 'ex-1', shared: false })], { enabled: true, queue: q, now })).toBe(0);
    await q.idle();
    expect(shareRating).not.toHaveBeenCalled();
    expect(map.get(BACKFILL_KEY)).toBe(now.toISOString());
  });

  it('표시를 읽거나 남길 수 없으면 하지 않는다 (열 때마다 다시 올리지 않게)', () => {
    const queue = fakeQueue();
    expect(backfillShared(memoryStorage({ failSet: true }).storage, records, { enabled: true, queue, now })).toBe(0);
    expect(backfillShared(memoryStorage({ failGet: true }).storage, records, { enabled: true, queue, now })).toBe(0);
    expect(queue.submit).not.toHaveBeenCalled();
  });

  it('실패한 항목은 대기열에 남아 다시 시도를 기다린다', async () => {
    const run = vi.fn<(job: ShareJob) => Promise<ShareRatingResult>>().mockResolvedValueOnce(fail).mockResolvedValue(ok);
    const q = createShareQueue({ run });
    backfillShared(memoryStorage().storage, records, { enabled: true, queue: q, now });
    await q.idle();
    expect(q.getSnapshot().pendingCount).toBe(1);
  });
});

describe('replanFromRecords', () => {
  it('전시 키는 지금 기록으로 다시 계산한다', () => {
    const records = [record({ id: 'r1', exhibitionId: 'ex-1', rating: 2 })];
    expect(replanFromRecords(records, ['ex-1', 'ex-2'])).toEqual([planShareSync(records, 'ex-1'), { type: 'delete', exhibitionId: 'ex-2' }]);
  });

  it('전체 삭제: 기록이 비어 있으면 전체 삭제만, 새 공유 기록이 있으면 전체 삭제 뒤 전시별로 다시 올린다', () => {
    expect(replanFromRecords([], [DELETE_ALL_KEY])).toEqual([{ type: 'deleteAll' }]);
    const records = [record({ id: 'r1', exhibitionId: 'ex-9', rating: 5 }), record({ id: 'r2', exhibitionId: 'ex-8', shared: false })];
    expect(replanFromRecords(records, [DELETE_ALL_KEY, 'ex-9'])).toEqual([{ type: 'deleteAll' }, planShareSync(records, 'ex-9')]);
  });
});

describe('다시 시도 시 저장소의 지금 기록으로 다시 계산', () => {
  // 화면의 shareQueue와 같은 방식: 다시 시도할 때 저장소를 다시 읽는다
  function queueOn(storage: ArchiveStorage, run: (job: ShareJob) => Promise<ShareRatingResult>) {
    return createShareQueue({ run, replan: (keys) => replanFromRecords(loadArchive(storage, () => undefined).data.records, keys) });
  }

  it('다른 탭에서 공유를 철회한 전시는 예전 upsert 대신 delete를 보낸다', async () => {
    const { storage } = memoryStorage();
    const shared = withRecords([record({ id: 'r1', exhibitionId: 'ex-1', rating: 4 })]);
    const run = vi.fn<(job: ShareJob) => Promise<ShareRatingResult>>().mockResolvedValueOnce(fail).mockResolvedValue(ok);
    const q = queueOn(storage, run);
    expect(saveAndSync(storage, shared, ['ex-1'], q)).toBe(true);
    await q.idle();
    expect(q.getSnapshot().pendingCount).toBe(1);

    // 다른 탭: 같은 기록을 비공개로 바꿔 저장
    saveArchive(storage, withRecords([{ ...shared.records[0], shared: false }]));

    run.mockClear();
    q.retryAll();
    await q.idle();
    expect(run.mock.calls.map(([job]) => job)).toEqual([{ type: 'delete', exhibitionId: 'ex-1' }]);
    expect(q.getSnapshot().pendingCount).toBe(0);
  });

  it('다른 탭에서 별점을 바꿨으면 새 값으로 올린다', async () => {
    const { storage } = memoryStorage();
    const run = vi.fn<(job: ShareJob) => Promise<ShareRatingResult>>().mockResolvedValueOnce(fail).mockResolvedValue(ok);
    const q = queueOn(storage, run);
    saveAndSync(storage, withRecords([record({ id: 'r1', exhibitionId: 'ex-1', rating: 4 })]), ['ex-1'], q);
    await q.idle();
    saveArchive(storage, withRecords([record({ id: 'r1', exhibitionId: 'ex-1', rating: 1 })]));

    run.mockClear();
    q.retryAll();
    await q.idle();
    expect(run.mock.calls.map(([job]) => job)).toEqual([
      { type: 'upsert', payload: { exhibitionId: 'ex-1', venueId: 'venue-a', stars: 1, minutes: 60, tags: [], memo: null } },
    ]);
  });

  it('전체 삭제 대기 중: 저장소가 비어 있으면 전체 삭제만 다시 보낸다', async () => {
    const { storage } = memoryStorage();
    saveArchive(storage, withRecords([record({ id: 'r1', exhibitionId: 'ex-1' })]));
    const run = vi.fn<(job: ShareJob) => Promise<ShareRatingResult>>().mockResolvedValueOnce(fail).mockResolvedValue(ok);
    const q = queueOn(storage, run);
    expect(clearAndSync(storage, q)).toBe(true);
    await q.idle();
    expect(q.getSnapshot().pendingCount).toBe(1);

    run.mockClear();
    q.retryAll();
    await q.idle();
    expect(run.mock.calls.map(([job]) => job)).toEqual([{ type: 'deleteAll' }]);
    expect(q.getSnapshot().pendingCount).toBe(0);
  });

  it('전체 삭제 대기 중 다른 탭에서 새 기록이 생기면 전시별로 다시 계산해 보낸다 (공유 기록은 전체 삭제 뒤 upsert)', async () => {
    const { storage } = memoryStorage();
    saveArchive(storage, withRecords([record({ id: 'r1', exhibitionId: 'ex-1' })]));
    const run = vi.fn<(job: ShareJob) => Promise<ShareRatingResult>>().mockResolvedValueOnce(fail).mockResolvedValue(ok);
    const q = queueOn(storage, run);
    clearAndSync(storage, q);
    await q.idle();

    // 다른 탭: 전체 삭제 뒤 새 기록 두 개 (하나만 공유)
    saveArchive(storage, withRecords([
      record({ id: 'n1', exhibitionId: 'ex-7', rating: 5 }),
      record({ id: 'n2', exhibitionId: 'ex-8', shared: false }),
    ]));

    run.mockClear();
    q.retryAll();
    await q.idle();
    expect(run.mock.calls.map(([job]) => job)).toEqual([
      { type: 'deleteAll' },
      { type: 'upsert', payload: { exhibitionId: 'ex-7', venueId: 'venue-a', stars: 5, minutes: 60, tags: [], memo: null } },
    ]);
    expect(q.getSnapshot().pendingCount).toBe(0);
  });

  it('여러 대기 작업이 있으면 전체 삭제를 먼저, 나머지 전시도 지금 기록으로 보낸다', async () => {
    const { storage } = memoryStorage();
    const run = vi.fn<(job: ShareJob) => Promise<ShareRatingResult>>().mockResolvedValue(fail);
    const q = queueOn(storage, run);
    clearAndSync(storage, q);
    await q.idle();
    // 전체 삭제가 실패한 뒤 이 탭에서 새로 공유 (이것도 실패)
    saveAndSync(storage, withRecords([record({ id: 'n1', exhibitionId: 'ex-5', rating: 3 })]), ['ex-5'], q);
    await q.idle();
    expect(q.getSnapshot().pendingCount).toBe(2);

    run.mockClear();
    run.mockResolvedValue(ok);
    q.retryAll();
    await q.idle();
    expect(run.mock.calls.map(([job]) => job)).toEqual([
      { type: 'deleteAll' },
      { type: 'upsert', payload: { exhibitionId: 'ex-5', venueId: 'venue-a', stars: 3, minutes: 60, tags: [], memo: null } },
    ]);
    expect(q.getSnapshot().pendingCount).toBe(0);
  });
});

// ─── 메모 공개 ────────────────────────────────────────────

describe('planShareSync 메모', () => {
  const memoOf = (records: VisitRecord[], id = 'ex-1') => {
    const plan = planShareSync(records, id);
    if (plan.type !== 'upsert') throw new Error('upsert여야 함');
    return plan.payload.memo;
  };

  it('memoShared가 없거나 false면 memo null (메모가 있어도)', () => {
    expect(memoOf([record({ id: 'a', exhibitionId: 'ex-1', note: '좋았어요' })])).toBeNull();
    expect(memoOf([record({ id: 'a', exhibitionId: 'ex-1', note: '좋았어요', memoShared: false })])).toBeNull();
  });

  it('memoShared true + 정상 메모면 정리한 메모', () => {
    expect(memoOf([record({ id: 'a', exhibitionId: 'ex-1', note: '  조용해서 좋았어요  ', memoShared: true })])).toBe('조용해서 좋았어요');
  });

  it('memoShared true여도 링크·전화번호·300자 초과·빈 메모면 null', () => {
    for (const note of ['www.example.com', 'http://a.kr 참고', '010-1234-5678', '가'.repeat(301), '']) {
      expect(memoOf([record({ id: 'a', exhibitionId: 'ex-1', note, memoShared: true })]), note).toBeNull();
    }
  });

  it('memoShared true여도 공유(shared)가 꺼진 기록이면 upsert 자체가 없다 (delete)', () => {
    expect(planShareSync([record({ id: 'a', exhibitionId: 'ex-1', note: '메모', shared: false, memoShared: true })], 'ex-1')).toEqual({ type: 'delete', exhibitionId: 'ex-1' });
  });

  it('공유 중인 최신 기록의 메모 공개만 본다 (더 오래된 기록의 공개 메모는 섞지 않는다)', () => {
    const records = [
      record({ id: 'old', exhibitionId: 'ex-1', note: '예전 공개 메모', memoShared: true, createdAt: '2026-11-01T10:00:00.000Z' }),
      record({ id: 'new', exhibitionId: 'ex-1', note: '새 비공개 메모', memoShared: false, createdAt: '2026-11-02T10:00:00.000Z' }),
    ];
    expect(memoOf(records)).toBeNull();
    expect(JSON.stringify(planShareSync(records, 'ex-1'))).not.toContain('메모');
  });

  it('비공개 기록의 메모는 더 최신이어도 나가지 않는다', () => {
    const records = [
      record({ id: 'pub', exhibitionId: 'ex-1', note: '공개 메모', memoShared: true, createdAt: '2026-11-01T10:00:00.000Z' }),
      record({ id: 'priv', exhibitionId: 'ex-1', note: '비밀', shared: false, createdAt: '2026-11-05T10:00:00.000Z' }),
    ];
    expect(memoOf(records)).toBe('공개 메모');
  });

  it('sharedMemoOf: 공유·메모 공개 둘 다 true이고 검사를 통과할 때만 값', () => {
    expect(sharedMemoOf(record({ id: 'a', exhibitionId: 'ex-1', note: '메모', memoShared: true }))).toBe('메모');
    expect(sharedMemoOf(record({ id: 'a', exhibitionId: 'ex-1', note: '메모', memoShared: true, shared: false }))).toBeNull();
    expect(sharedMemoOf(record({ id: 'a', exhibitionId: 'ex-1', note: '메모' }))).toBeNull();
  });
});

describe('메모 공개 켜고 끄기 (saveAndSync)', () => {
  const on = record({ id: 'a', exhibitionId: 'ex-1', note: '좋았어요', memoShared: true });

  it('메모 공개만 끄면 행을 지우지 않고 memo null로 upsert', () => {
    const { storage } = memoryStorage();
    const queue = fakeQueue();
    saveAndSync(storage, withRecords([{ ...on, memoShared: false }]), ['ex-1'], queue);
    expect(queue.submit.mock.calls.map(([job]) => job)).toEqual([
      { type: 'upsert', payload: { exhibitionId: 'ex-1', venueId: 'venue-a', stars: 4, minutes: 60, tags: [], memo: null } },
    ]);
  });

  it('메모 공개를 켜면 memo 값으로 upsert', () => {
    const { storage } = memoryStorage();
    const queue = fakeQueue();
    saveAndSync(storage, withRecords([on]), ['ex-1'], queue);
    expect(queue.submit.mock.calls[0][0]).toMatchObject({ type: 'upsert', payload: { memo: '좋았어요' } });
  });

  it('공유를 끄면 delete (메모도 같이 사라진다)', () => {
    const { storage } = memoryStorage();
    const queue = fakeQueue();
    saveAndSync(storage, withRecords([{ ...on, shared: false, memoShared: false }]), ['ex-1'], queue);
    expect(queue.submit.mock.calls.map(([job]) => job)).toEqual([{ type: 'delete', exhibitionId: 'ex-1' }]);
  });

  it('기록을 지우면 delete', () => {
    const { storage } = memoryStorage();
    const queue = fakeQueue();
    saveAndSync(storage, withRecords([]), ['ex-1'], queue);
    expect(queue.submit.mock.calls.map(([job]) => job)).toEqual([{ type: 'delete', exhibitionId: 'ex-1' }]);
  });

  it('저장에 실패하면 메모를 포함해 아무것도 보내지 않는다', () => {
    const { storage } = memoryStorage({ failSet: true });
    const queue = fakeQueue();
    expect(saveAndSync(storage, withRecords([on]), ['ex-1'], queue)).toBe(false);
    expect(queue.submit).not.toHaveBeenCalled();
  });
});

describe('latestSharedRecord / sharedRecordIdByExhibition (메모 공개 버튼이 가리키는 기록)', () => {
  const TODAY = '2026-11-30';
  const records = [
    record({ id: 'old', exhibitionId: 'ex-1', note: '예전 메모', memoShared: true, createdAt: '2026-11-01T10:00:00.000Z' }),
    record({ id: 'new', exhibitionId: 'ex-1', note: '새 메모', createdAt: '2026-11-03T10:00:00.000Z' }),
    record({ id: 'priv', exhibitionId: 'ex-1', shared: false, createdAt: '2026-11-09T10:00:00.000Z' }),
    record({ id: 'only', exhibitionId: 'ex-2', note: '메모', memoShared: true }),
    // 관람일이 전시 기간 밖인 공유 기록만 있는 전시
    record({ id: 'out', exhibitionId: 'ex-3', date: '2025-12-01' }),
    record({ id: 'none', exhibitionId: 'ex-4', shared: false }),
  ];

  it('전시마다 서버에 올라가는 기록 id (공유 중·기간 안·최신, 비공개·기간 밖은 빠짐)', () => {
    expect([...sharedRecordIdByExhibition(records, TODAY)]).toEqual([
      ['ex-1', 'new'],
      ['ex-2', 'only'],
    ]);
  });

  it('createdAt이 같으면 목록에서 앞의 기록 (planShareSync와 같다)', () => {
    const tie = [
      record({ id: 'first', exhibitionId: 'ex-1', rating: 2 }),
      record({ id: 'second', exhibitionId: 'ex-1', rating: 5 }),
    ];
    expect(latestSharedRecord(tie, 'ex-1', TODAY)?.id).toBe('first');
    expect(sharedRecordIdByExhibition(tie, TODAY).get('ex-1')).toBe('first');
  });

  it('화면이 가리키는 기록과 planShareSync가 올리는 값이 같은 기록이다', () => {
    const ids = sharedRecordIdByExhibition(records, TODAY);
    for (const exhibitionId of ['ex-1', 'ex-2', 'ex-3', 'ex-4']) {
      const plan = planShareSync(records, exhibitionId, TODAY);
      const uploadedId = ids.get(exhibitionId);
      if (uploadedId === undefined) {
        expect(plan).toEqual({ type: 'delete', exhibitionId });
        continue;
      }
      const uploaded = records.find((r) => r.id === uploadedId)!;
      if (plan.type !== 'upsert') throw new Error('upsert여야 함');
      expect(plan.payload).toMatchObject({ stars: uploaded.rating, minutes: uploaded.visitMinutes, memo: sharedMemoOf(uploaded) });
    }
  });

  it('최신이 아닌 기록의 메모 공개(true)는 서버로 가지 않고, 최신 기록의 메모 공개만 반영된다', () => {
    // 'old'는 memoShared true지만 최신 공유 기록 'new'(memoShared 없음)가 올라가므로 memo null
    const plan = planShareSync(records, 'ex-1', TODAY);
    if (plan.type !== 'upsert') throw new Error('upsert여야 함');
    expect(plan.payload.memo).toBeNull();

    // 최신 기록에서 메모 공개를 켜면 그 메모가 나간다
    const turnedOn = records.map((r) => (r.id === 'new' ? { ...r, memoShared: true } : r));
    const next = planShareSync(turnedOn, 'ex-1', TODAY);
    if (next.type !== 'upsert') throw new Error('upsert여야 함');
    expect(next.payload.memo).toBe('새 메모');
    expect(sharedRecordIdByExhibition(turnedOn, TODAY).get('ex-1')).toBe('new');
  });

  it('최신 공유 기록을 지우면 다음 공유 기록이 서버에 올라가는 기록이 된다', () => {
    const rest = records.filter((r) => r.id !== 'new');
    expect(sharedRecordIdByExhibition(rest, TODAY).get('ex-1')).toBe('old');
    const plan = planShareSync(rest, 'ex-1', TODAY);
    if (plan.type !== 'upsert') throw new Error('upsert여야 함');
    expect(plan.payload.memo).toBe('예전 메모');
  });
});

describe('backfillShared 메모', () => {
  it('memoShared true인 기록이어도 예전 기록 올리기는 memo를 항상 null로 보낸다 (소급 공개 금지)', () => {
    const records = [
      record({ id: 'a', exhibitionId: 'ex-1', note: '공개 동의한 메모', memoShared: true }),
      record({ id: 'b', exhibitionId: 'ex-2', note: '동의 안 한 메모' }),
    ];
    const { storage } = memoryStorage();
    const queue = fakeQueue();
    expect(backfillShared(storage, records, { enabled: true, queue, now: new Date(0) })).toBe(2);
    const jobs = queue.submit.mock.calls.map(([job]) => job);
    expect(jobs).toHaveLength(2);
    for (const job of jobs) {
      if (job.type !== 'upsert') throw new Error('upsert여야 함');
      expect(job.payload.memo).toBeNull();
    }
    expect(JSON.stringify(jobs)).not.toContain('메모');
  });
});

describe('대기열: 서버가 메모를 거부', () => {
  it("'memo_rejected' 실패는 memoRejected로 알리고, 다시 시도해 성공하면 꺼진다", async () => {
    const run = vi
      .fn<(job: ShareJob) => Promise<ShareRatingResult>>()
      .mockResolvedValueOnce({ ok: false, reason: 'memo_rejected' })
      .mockResolvedValue(ok);
    const q = createShareQueue({ run });
    q.submit({ type: 'upsert', payload: { exhibitionId: 'ex-1', stars: 4, minutes: 60, memo: '메모' } });
    await q.idle();
    expect(q.getSnapshot()).toEqual({ pendingCount: 1, busy: false, memoRejected: true });

    q.retryAll();
    await q.idle();
    expect(q.getSnapshot()).toEqual({ pendingCount: 0, busy: false, memoRejected: false });
  });

  it('다른 이유의 실패는 memoRejected가 아니다', async () => {
    const q = createShareQueue({ run: async () => fail });
    q.submit({ type: 'delete', exhibitionId: 'ex-1' });
    await q.idle();
    expect(q.getSnapshot()).toEqual({ pendingCount: 1, busy: false, memoRejected: false });
  });

  it('같은 전시에 메모 공개를 끈 새 작업이 오면 memoRejected가 풀린다', async () => {
    const run = vi
      .fn<(job: ShareJob) => Promise<ShareRatingResult>>()
      .mockResolvedValueOnce({ ok: false, reason: 'memo_rejected' })
      .mockResolvedValue(ok);
    const q = createShareQueue({ run });
    q.submit({ type: 'upsert', payload: { exhibitionId: 'ex-1', stars: 4, minutes: 60, memo: '메모' } });
    await q.idle();
    expect(q.getSnapshot().memoRejected).toBe(true);
    q.submit({ type: 'upsert', payload: { exhibitionId: 'ex-1', stars: 4, minutes: 60, memo: null } });
    await q.idle();
    expect(q.getSnapshot()).toEqual({ pendingCount: 0, busy: false, memoRejected: false });
  });
});
