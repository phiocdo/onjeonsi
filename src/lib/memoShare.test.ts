/**
 * 메모 공개 끝에서 끝까지: 기록 → saveAndSync → 대기열 → runShareJob → shareRating → (가짜) Supabase upsert.
 * '사용자가 켜지 않은 메모는 서버로 가지 않는다'를 실제 보내는 행(upsert 인자)으로 확인한다.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

let mockClient: unknown = null;
vi.mock('./supabase', () => ({
  get supabase() {
    return mockClient;
  },
}));

import type { VisitRecord } from '../types/records';
import { emptyArchive, mergeImport, parseImport, buildExport, type ArchiveStorage } from './archive';
import { resetStatsCache } from './sharedRatings';
import { backfillShared, createShareQueue, runShareJob, saveAndSync } from './shareSync';

function fakeClient() {
  const upsert = vi.fn().mockResolvedValue({ error: null });
  const eq = vi.fn().mockResolvedValue({ error: null });
  const del = vi.fn().mockReturnValue({ eq });
  const client = {
    rpc: vi.fn().mockResolvedValue({ data: [], error: null }),
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: 'u-1' } } }, error: null }),
      signInAnonymously: vi.fn(),
    },
    from: vi.fn().mockReturnValue({ upsert, delete: del }),
  };
  mockClient = client;
  return { client, upsert, del, eq };
}

function memory(): ArchiveStorage {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

function record(over: Partial<VisitRecord> = {}): VisitRecord {
  return {
    id: 'r1',
    exhibitionId: 'ex-1',
    exhibition: { title: '전시', venueName: '시설', venueId: 'venue-a', field: null, imageUrl: null, start: '2026-01-01', end: '2026-12-31' },
    date: '2026-11-01',
    rating: 4,
    visitMinutes: 60,
    note: '비밀 메모',
    shared: true,
    createdAt: '2026-11-01T10:00:00.000Z',
    ...over,
  };
}

async function sentRows(records: VisitRecord[]) {
  const { upsert, del } = fakeClient();
  const queue = createShareQueue({ run: runShareJob });
  saveAndSync(memory(), { ...emptyArchive(), records }, ['ex-1'], queue);
  await queue.idle();
  return { rows: upsert.mock.calls.map(([row]) => row as Record<string, unknown>), del, queue };
}

beforeEach(() => {
  mockClient = null;
  resetStatsCache();
});

describe('메모가 서버로 가는 경로', () => {
  it('공유만 켜고 메모 공개는 안 켰으면 upsert 행의 memo는 null이고 메모 글이 어디에도 없다', async () => {
    const { rows } = await sentRows([record()]);
    expect(rows).toHaveLength(1);
    expect(rows[0].memo).toBeNull();
    expect(JSON.stringify(rows)).not.toContain('비밀 메모');
  });

  it('메모 공개를 켰으면 memo 값을 보낸다', async () => {
    const { rows } = await sentRows([record({ note: '  좋았어요  ', memoShared: true })]);
    expect(rows[0].memo).toBe('좋았어요');
  });

  it('메모 공개를 켰어도 링크·전화번호면 memo null', async () => {
    for (const note of ['https://a.kr', '010-1234-5678']) {
      const { rows } = await sentRows([record({ note, memoShared: true })]);
      expect(rows[0].memo, note).toBeNull();
    }
  });

  it('공유를 끄면 upsert 없이 delete', async () => {
    const { rows, del } = await sentRows([record({ shared: false, memoShared: false })]);
    expect(rows).toHaveLength(0);
    expect(del).toHaveBeenCalledTimes(1);
  });

  it('서버가 메모를 거부하면 대기열에 남고 memoRejected로 이유를 알린다', async () => {
    const { upsert } = fakeClient();
    upsert.mockResolvedValue({ error: { code: '23514', message: 'violates check constraint "shared_ratings_memo_check"' } });
    const queue = createShareQueue({ run: runShareJob });
    saveAndSync(memory(), { ...emptyArchive(), records: [record({ note: '서버만 막는 메모', memoShared: true })] }, ['ex-1'], queue);
    await queue.idle();
    expect(queue.getSnapshot()).toEqual({ pendingCount: 1, busy: false, memoRejected: true });
  });

  it('예전 기록 올리기는 메모 공개가 켜진 기록이어도 memo null', async () => {
    const { upsert } = fakeClient();
    const queue = createShareQueue({ run: runShareJob });
    backfillShared(memory(), [record({ note: '좋았어요', memoShared: true })], { enabled: true, queue, now: new Date(0) });
    await queue.idle();
    expect(upsert).toHaveBeenCalledTimes(1);
    expect((upsert.mock.calls[0][0] as { memo: unknown }).memo).toBeNull();
  });

  it('메모 공개가 켜진 내보내기 파일을 가져오면 공유·메모 공개가 꺼져 아무것도 보내지 않는다', async () => {
    const { upsert, del } = fakeClient();
    const file = JSON.stringify(buildExport({ ...emptyArchive(), records: [record({ note: '좋았어요', memoShared: true })] }));
    const parsed = parseImport(file, () => undefined, '2026-11-30');
    if (!parsed.ok) throw new Error(parsed.error);
    const merged = mergeImport(emptyArchive(), parsed.value);
    const queue = createShareQueue({ run: runShareJob });
    const storage = memory();
    // 화면(Archive.tsx IMPORT)처럼 전시 id 없이 저장하고, 다음에 화면을 열 때 예전 기록 올리기가 돈다
    saveAndSync(storage, merged.data, [], queue);
    backfillShared(storage, merged.data.records, { enabled: true, queue, now: new Date(0) });
    await queue.idle();
    expect(merged.data.records[0]).toMatchObject({ shared: false, memoShared: false });
    expect(upsert).not.toHaveBeenCalled();
    expect(del).not.toHaveBeenCalled();
  });
});
