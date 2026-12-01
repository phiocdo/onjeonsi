import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent, type CSSProperties } from 'react'
import { useSearchParams } from 'react-router-dom'
import ExhibitPicker from '../components/ExhibitPicker'
import { OPEN } from '../components/OneExhibit'
import TagInput, { TagList } from '../components/TagInput'
import { displayVenueName, getCatalog, todayInSeoul, type CatalogEntry } from '../lib/catalog'
import { fromVisitRecord, getRatingSummary } from '../lib/ratings'
import { personalBasis, recommendPersonal, snapshotTags, type Candidate } from '../lib/recommend'
import { SEED_RECORDS } from '../lib/seed'
import { getCachedStats, subscribeStats } from '../lib/sharedRatings'
import { backfillShared, clearAndSync, saveAndSync, shareQueue, sharedRecordIdByExhibition } from '../lib/shareSync'
import { TAGS, tagsOf } from '../lib/tags'
import { cleanSharedMemo, memoLength, SHARED_MEMO_MAX, SHARED_MEMO_PROBLEM_MESSAGE, sharedMemoProblem } from '../lib/memo'
import { ARCHIVE_KEY, browserStorage, buildExport, createRecord, emptyArchive, exportFileName, IMPORT_ERROR_MESSAGE, IMPORT_MAX_BYTES, loadArchive, mergeImport, parseImport, viewOf, type RecordStatus } from '../lib/archive'
import { allowedVisitRange, visitDateProblem, visitFormNotice } from '../lib/visitDate'
import type { ArchiveData, VisitRecord } from '../types/records'

const WEEK = ['일', '월', '화', '수', '목', '금', '토']
const STARS = [1, 2, 3, 4, 5]
const TIMES = Array.from({ length: 95 }, (_, i) => 10 + i * 5)
const LATEST_ONLY = '이 전시는 가장 최근 공유 기록의 메모만 공개됩니다'
const STATUS: Record<RecordStatus, string> = { listed: '', ended: ' · 종료된 전시', unlisted: ' · 목록에서 빠진 전시' }

const FIELD: CSSProperties = { display: 'flex', flex: '1 1 68px', flexDirection: 'column', gap: 7, minWidth: 0, fontSize: 12, fontWeight: 700, color: 'var(--muted)' }
const CONTROL: CSSProperties = { width: '100%', minWidth: 0, height: 44, boxSizing: 'border-box', margin: 0, padding: '0 8px', fontSize: 14, fontWeight: 600, color: 'var(--text)' }
const POSTER: CSSProperties = { position: 'relative', flex: '0 0 clamp(76px, 24%, 124px)', minWidth: 0, background: 'var(--surface-soft)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', overflow: 'hidden' }

// 날짜 점 구분 변환
function FORMAT(iso: string) {
  return iso.replaceAll('-', '.')
}

// 최근 관람 기록 날짜 조회
function LATEST(records: VisitRecord[]) {
  return [...records].sort((a, b) => b.date.localeCompare(a.date))[0]?.date ?? todayInSeoul()
}

// 최신 기록 우선 정렬
function NEWEST(a: VisitRecord, b: VisitRecord) {
  return b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
}

// 관람 기록 항목 표시
// uploadedId: 그 전시에서 서버에 실제로 올라가는 기록 id (shareSync sharedRecordIdByExhibition). 이 기록이 아니면 메모 공개 버튼 비활성
function ITEM({ entry, found, today, uploadedId, share, shareMemo, drop }: { entry: VisitRecord; found: CatalogEntry | undefined; today: string; uploadedId: string | undefined; share: (id: string) => void; shareMemo: (id: string) => void; drop: (id: string) => void }) {
  const memoTarget = uploadedId === entry.id
  const memoOn = memoTarget && entry.shared && entry.memoShared === true
  // 공유 중이지만 같은 전시의 더 최근 공유 기록이 서버에 올라가는 경우
  const notLatest = entry.shared && uploadedId !== undefined && !memoTarget
  const memoTitle = !entry.shared
    ? '익명 공유를 켠 기록만 메모를 공개할 수 있습니다.'
    : notLatest
      ? LATEST_ONLY
      : !memoTarget
        ? '관람일이 전시 기간 밖이라 공유되지 않는 기록입니다.'
        : undefined
  const view = viewOf(entry, found, today)
  const venue = view.venueName || '장소 미상'
  const field = view.field || '전시'

  return (
    <article className="record">
      {view.imageUrl && <img src={view.imageUrl} alt={view.title} loading="lazy" decoding="async" />}
      <div className="record-body">
        <div className="record-top">
          <strong>{view.title}</strong>
          <span>{FORMAT(entry.date)}</span>
        </div>
        <p className="record-venue">{venue} · {field}{STATUS[view.status]}</p>
        <p className="record-meta">{'★'.repeat(entry.rating)}{'☆'.repeat(5 - entry.rating)} · 실제 {entry.visitMinutes}분</p>
        {entry.note && <p className="record-note">{entry.note}</p>}
        <TagList tags={entry.tags} />
        <div className="record-actions">
          {view.status === 'listed' && <button type="button" onClick={() => OPEN(entry.exhibitionId)}>상세 보기</button>}
          <button type="button" onClick={() => share(entry.id)}>{entry.shared ? '익명 공유 중' : '비공개'}</button>
          <button type="button" aria-pressed={memoOn} disabled={!memoTarget || !entry.shared || (!memoOn && entry.note.trim() === '')} title={memoTitle} onClick={() => shareMemo(entry.id)}>{memoOn ? '메모 공개 중' : '메모 비공개'}</button>
          <button type="button" onClick={() => drop(entry.id)}>삭제</button>
        </div>
        {notLatest && <p className="record-memo-hint">{LATEST_ONLY}</p>}
      </div>
    </article>
  )
}

// 아카이브 화면 및 공유 기록 충원
export default function Archive() {
  const catalog = useMemo(() => getCatalog(), [])
  const map = useMemo(() => new Map(catalog.map((c) => [c.exhibition.id, c])), [catalog])
  const today = useMemo(() => todayInSeoul(), [])
  const storage = useMemo(() => browserStorage(), [])

  const [loaded] = useState(() => loadArchive(storage, (id) => map.get(id)))
  const [archive, setArchive] = useState<ArchiveData>(loaded.data)
  const [saveFailed, setSaveFailed] = useState(loaded.saveFailed)
  const [params, setParams] = useSearchParams()
  const requested = params.get('exhibit')
  const [exhibit, setExhibit] = useState(() => requested && map.has(requested) ? requested : '')
  const [previousRequested, setPreviousRequested] = useState(requested)
  // ?exhibit= 가 바뀔 때마다 전시를 고른다 (effect 안 setState 대신 렌더 중 갱신, 같은 id를 다시 눌러도 반응)
  if (requested !== previousRequested) {
    setPreviousRequested(requested)
    if (requested && map.has(requested)) setExhibit(requested)
  }
  const form = useRef<HTMLDivElement>(null)
  const [date, setDate] = useState(today)
  const [rating, setRating] = useState('5')
  const [time, setTime] = useState('70')
  const [note, setNote] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [shared, setShared] = useState(false)
  // 메모 익명 공개 동의. 공유 동의가 꺼져 있거나 메모가 비었으면 체크박스가 비활성이고 꺼진 것으로 본다
  const [memoShared, setMemoShared] = useState(false)
  const importInput = useRef<HTMLInputElement>(null)
  // 저장하지 못해 화면에만 있는 변경이 있는지. UPDATE가 저장에 실패하면 켜지고, 저장에 성공하거나 화면을
  // 저장소 내용으로 바꾸면(다른 탭 변경·전체 삭제) 꺼진다. 꺼져 있으면 화면과 저장소가 같다 — 가져오기가 이 전제를 쓴다.
  // 가져오기가 파일을 읽는(await) 동안 바뀐 값도 보도록 state가 아니라 ref다
  const unsavedOnScreen = useRef(false)
  const stats = useSyncExternalStore(subscribeStats, getCachedStats)
  const sync = useSyncExternalStore(shareQueue.subscribe, shareQueue.getSnapshot)
  const [picked, setPicked] = useState(() => LATEST(archive.records))
  const [view, setView] = useState(() => {
    const [year, month] = LATEST(archive.records).split('-').map(Number)
    return { year, month: month - 1 }
  })

  // 다른 탭에서 아카이브를 바꾸면 다시 읽는다. 오래된 상태로 저장해 다른 탭의 변경을 덮어쓰지 않게 한다
  useEffect(() => {
    // 다른 탭 저장소 동기화 및 미저장 상태 초기화
    function onStorage(e: StorageEvent) {
      if (e.key !== ARCHIVE_KEY && e.key !== null) return
      setArchive(loadArchive(storage, (id) => map.get(id)).data)
      unsavedOnScreen.current = false
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [storage, map])

  // 서버 연동 전부터 공유 중이던 기록은 서버에 없으므로 처음 열 때 한 번 올린다 (브라우저에 표시를 남겨 다시 하지 않음)
  useEffect(() => {
    backfillShared(storage, loaded.data.records)
  }, [storage, loaded])

  useEffect(() => {
    if (!requested) return
    if (map.has(requested)) {
      form.current?.scrollIntoView({ block: 'start' })
    }
    setParams((prev) => { const next = new URLSearchParams(prev); next.delete('exhibit'); return next }, { replace: true })
  }, [requested, map, setParams])

  const { records, interests } = archive
  const sorted = useMemo(() => [...records].sort(NEWEST), [records])
  // 전시마다 서버에 올라가는 기록 id. planShareSync와 같은 규칙(latestSharedRecord)이라 화면과 서버가 같은 기록을 가리킨다
  const uploaded = useMemo(() => sharedRecordIdByExhibition(records, today), [records, today])
  const dates = useMemo(() => new Set(records.map((r) => r.date)), [records])
  const daily = sorted.filter((r) => r.date === picked)
  const selection = map.get(exhibit)
  const selected = selection?.exhibition
  const period = selected ?? {}
  const range = allowedVisitRange(period, today)
  const dateNotice = exhibit ? visitFormNotice(date, period, today) : null
  const noteEmpty = note.trim() === ''
  const memoOn = shared && memoShared && !noteEmpty
  const memoChars = memoLength(cleanSharedMemo(note))
  // 메모 공개를 켰는데 공개할 수 없는 메모면 이유를 보여 주고 저장을 막는다 (켜 둔 채 저장하면 공개되는 줄 알 수 있다)
  const memoProblem = memoOn ? sharedMemoProblem(note) : null
  const blocked = !exhibit || range.empty || dateNotice !== null || !TIMES.includes(Number(time)) || memoProblem !== null

  const myRecords = useMemo(() => records.map((r) => {
    const found = map.get(r.exhibitionId)
    return { ...fromVisitRecord(r), tags: found ? tagsOf(found) : snapshotTags(r.exhibition) }
  }), [records, map])
  const { tags: basis, fromLiked } = personalBasis(myRecords, interests)
  const picks = useMemo(() => {
    const candidates: Candidate[] = catalog.filter((c) => c.exhibition.end >= today).map((c) => ({ id: c.exhibition.id, venueId: c.venue?.id ?? null, tags: tagsOf(c), distanceM: null, result: 'possible' }))
    const ratingOf = (c: Candidate) => getRatingSummary(c.id, c.venueId, { stats, seed: SEED_RECORDS })
    const { items } = recommendPersonal(candidates, { myRecords, interests, seenIds: records.map((r) => r.exhibitionId), ratingOf, popularVenueIds: [], limit: 4 })
    return items.flatMap((item) => {
      const entry = map.get(item.id)
      return entry ? [{ entry, reason: item.reason, topics: tagsOf(entry).slice(0, 2) }] : []
    })
  }, [catalog, today, records, myRecords, map, interests, stats])

  const first = new Date(view.year, view.month, 1).getDay()
  const last = new Date(view.year, view.month + 1, 0).getDate()
  const cells: (number | null)[] = [...Array<null>(first).fill(null), ...Array.from({ length: last }, (_, i) => i + 1)]

  // 년/월 기준 일자 문자열 변환
  function ISO(day: number) {
    return `${view.year}-${String(view.month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  }

  // 달력 월 이동
  function SHIFT(delta: number) {
    const next = new Date(view.year, view.month + delta, 1)
    setView({ year: next.getFullYear(), month: next.getMonth() })
  }

  // 아카이브 상태 변경 + 브라우저 저장. 저장에 성공했을 때만 syncIds 전시의 익명 공유를 서버에 맞춘다
  // (공유 중인 최신 기록 upsert, 없으면 delete. 저장에 실패했는데 보내면 새로고침 때 기록은 사라지고 서버 행만 남는다)
  function UPDATE(change: (prev: ArchiveData) => ArchiveData, syncIds: readonly string[] = []) {
    const next = change(archive)
    setArchive(next)
    const saved = saveAndSync(storage, next, syncIds)
    setSaveFailed(!saved)
    unsavedOnScreen.current = !saved
  }

  // 관람 기록 검증 및 저장
  function SAVE() {
    const found = map.get(exhibit)
    if (!found || !TIMES.includes(Number(time))) return
    if (visitDateProblem(date, found.exhibition, today)) return
    if (memoOn && sharedMemoProblem(note) !== null) return

    const entry = createRecord({ entry: found, date, rating: Number(rating), visitMinutes: Number(time), note, shared, memoShared: memoOn, tags })
    if (!entry) return
    UPDATE((prev) => ({ ...prev, records: [entry, ...prev.records] }), entry.shared ? [entry.exhibitionId] : [])
    setPicked(entry.date)
    const [year, month] = entry.date.split('-').map(Number)
    setView({ year, month: month - 1 })
    setNote('')
    setTags([])
    setMemoShared(false)
  }

  // 기록 공유 상태 전환 및 서버 반영. 공유를 끄면 메모 공개도 같이 끈다(서버 행은 삭제되어 메모도 사라진다).
  // 다시 켜도 메모 공개는 꺼진 채로 둔다 — 메모는 따로 다시 동의해야 공개된다
  function SHARE(id: string) {
    const target = records.find((r) => r.id === id)
    if (!target) return
    UPDATE((prev) => ({ ...prev, records: prev.records.map((r) => (r.id === id ? { ...r, shared: !r.shared, memoShared: false } : r)) }), [target.exhibitionId])
  }

  // 기록의 메모 공개 전환. 공유 중인 기록만. 켤 때는 확인을 받고, 공개할 수 없는 메모면 이유를 알리고 켜지 않는다.
  // 끄면 서버 행은 남기고 memo만 null로 다시 올린다
  function SHARE_MEMO(id: string) {
    const target = records.find((r) => r.id === id)
    // 서버에 올라가는 기록(그 전시의 최신 공유 기록)에서만 바꾼다
    if (!target || !target.shared || uploaded.get(target.exhibitionId) !== id) return
    const turningOn = target.memoShared !== true
    if (turningOn) {
      const problem = sharedMemoProblem(target.note)
      if (problem) {
        window.alert(SHARED_MEMO_PROBLEM_MESSAGE[problem])
        return
      }
      if (!window.confirm('이 메모가 다른 관람자에게 익명으로 보입니다. 공개할까요?')) return
    }
    UPDATE((prev) => ({ ...prev, records: prev.records.map((r) => (r.id === id ? { ...r, memoShared: turningOn && r.shared } : r)) }), [target.exhibitionId])
  }

  // 관람 기록 삭제 및 공유 동기화
  function DROP(id: string) {
    if (!window.confirm('이 기록을 삭제하시겠습니까? 되돌릴 수 없습니다.')) return
    const target = records.find((r) => r.id === id)
    UPDATE((prev) => ({ ...prev, records: prev.records.filter((r) => r.id !== id) }), target?.shared ? [target.exhibitionId] : [])
  }

  // 관심 주제 토글
  function TOGGLE(tag: string) {
    UPDATE((prev) => ({ ...prev, interests: prev.interests.includes(tag) ? prev.interests.filter((c) => c !== tag) : [...prev.interests, tag] }))
  }

  // JSON 다운로드 및 객체 URL 해제 1초 지연
  function EXPORT() {
    const now = new Date()
    const blob = new Blob([JSON.stringify(buildExport(archive, now), null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = exportFileName(now)
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  // 미저장 변경 유실 방지 -> 가져오기 차단
  // 가져오기는 저장소에서 다시 읽어 합치므로, 화면에만 있던 변경이 저장 결과에서 빠져 사라진다.
  function importBlocked(): boolean {
    if (!unsavedOnScreen.current) return false
    window.alert('브라우저에 저장하지 못한 변경이 있어 지금은 가져올 수 없습니다. 먼저 내보내기로 백업한 뒤 페이지를 새로고침하고 다시 가져오십시오. 백업 파일을 가져오면 저장하지 못한 새 기록은 돌아오지만(익명 공유는 꺼짐), 지우거나 바꾼 내용은 다시 해야 합니다.')
    return true
  }

  // JSON 병합 및 중복 유지·공유 해제·파일 입력 초기화·저장소 재조회·저장 실패 보호
  async function IMPORT(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || importBlocked()) return
    if (file.size > IMPORT_MAX_BYTES) {
      window.alert(IMPORT_ERROR_MESSAGE['too-large'])
      return
    }
    let text: string
    try {
      text = await file.text()
    } catch {
      window.alert('파일을 읽지 못했습니다. 다시 시도하십시오.')
      return
    }
    const parsed = parseImport(text, (id) => map.get(id))
    if (!parsed.ok) {
      window.alert(IMPORT_ERROR_MESSAGE[parsed.error])
      return
    }
    const { invalid } = parsed.value
    const preview = mergeImport(loadArchive(storage, (id) => map.get(id)).data, parsed.value)
    const skipped = [
      preview.duplicates ? `이미 있는 기록 ${preview.duplicates}개는 건너뜁니다.` : '',
      invalid ? `형식이 잘못됐거나, 관람일이 내일 이후이거나, 파일 안에서 겹친 기록 ${invalid}개는 가져오지 않습니다.` : '',
    ].filter(Boolean)
    if (!preview.added && !preview.interestsAdded) {
      window.alert(['새로 가져올 기록이 없습니다.', ...skipped].join('\n'))
      return
    }
    const adding = [preview.added ? `기록 ${preview.added}개` : '', preview.interestsAdded ? `관심 주제 ${preview.interestsAdded}개` : ''].filter(Boolean).join('와 ')
    const message = [`${adding}를 가져옵니다.`, ...skipped]
    if (preview.added) message.push('가져온 기록은 익명 공유와 메모 공개가 꺼진 상태로 들어갑니다. 공유하려면 기록마다 다시 켜십시오.')
    if (!window.confirm(message.join('\n'))) return
    // 파일을 읽는 동안 저장에 실패한 변경이 생겼을 수 있어 합치기 직전에 한 번 더 본다
    if (importBlocked()) return
    const current = loadArchive(storage, (id) => map.get(id)).data
    const merged = mergeImport(current, parsed.value)
    if (!saveAndSync(storage, merged.data, [])) {
      // 저장하지 못했으면 화면도 저장소도 그대로 둔다. 가져온 기록이 화면에만 보였다가 새로고침 때 사라지지 않게 한다
      window.alert('가져온 기록을 브라우저에 저장하지 못했습니다. 저장 공간이 부족할 수 있습니다. 아무것도 바뀌지 않았습니다.')
      return
    }
    setArchive(merged.data)
    setSaveFailed(false)
    if (merged.added) {
      const latest = LATEST(merged.data.records.slice(current.records.length))
      setPicked(latest)
      const [year, month] = latest.split('-').map(Number)
      setView({ year, month: month - 1 })
    }
  }

  // 아카이브 전체 삭제 및 서버 동기화
  function WIPE() {
    if (!window.confirm(`기록 ${records.length}개와 관심 주제를 모두 삭제합니다. 익명 공유한 별점·관람 시간·태그와 공개한 메모도 서버에서 삭제합니다. 되돌릴 수 없습니다.\n먼저 내보내기로 백업해 두십시오.`)) return
    // 저장소에서 지우지 못했으면 화면도 그대로 두고 서버도 부르지 않는다 (화면만 비우면 새로고침 때 기록이 되살아나 헷갈린다)
    // 지웠으면 서버의 내 공유 행 전부 삭제. 앞서 대기 중이던 전시별 작업은 버리고, 실패하면 '전체 삭제'로 다시 시도를 기다린다
    if (!clearAndSync(storage)) {
      window.alert('브라우저 저장소에서 삭제하지 못했습니다. 잠시 후 다시 시도하십시오.')
      return
    }
    setSaveFailed(false)
    unsavedOnScreen.current = false
    setArchive(emptyArchive())
    setPicked(today)
    const [year, month] = today.split('-').map(Number)
    setView({ year, month: month - 1 })
  }

  return (
    <section className="archive-page">
      <h1>아카이브</h1>

      <div className="archive-layout">
        <div className="archive-main">
          {saveFailed && <p className="archive-warning">브라우저에 저장하지 못했습니다. 새로고침하면 바뀐 내용이 사라질 수 있으니 내보내기로 백업해 두십시오.</p>}
          {sync.pendingCount > 0 && (
            <p className="archive-warning" role="alert">
              공유 변경을 서버에 반영하지 못했습니다 ({sync.pendingCount}건).{' '}
              {sync.memoRejected && '메모에 링크나 전화번호가 있어 공개할 수 없어요. 그 기록의 메모 공개를 끈 뒤 다시 시도하십시오. '}
              <button type="button" className="text-button" disabled={sync.busy} onClick={() => shareQueue.retryAll()}>다시 시도</button>
            </p>
          )}

          <div className="panel" ref={form} style={{ display: 'grid', gap: 18, minWidth: 0, padding: 'clamp(16px, 3vw, 28px)', scrollMarginTop: 'calc(var(--topbar-height) + 24px)' }}>
            <h2 style={{ margin: 0 }}>기록</h2>
            <div style={{ display: 'grid', gap: 7, minWidth: 0 }}>
              <ExhibitPicker catalog={catalog} value={exhibit} date={date} today={today} onChange={setExhibit} />
              {selection && <span style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5 }}>{displayVenueName(selection) || '장소 미상'} · {FORMAT(selection.exhibition.start)} ~ {FORMAT(selection.exhibition.end)}</span>}
            </div>
            <div style={{ display: 'grid', gap: 10 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                <label style={{ ...FIELD, flex: '1.5 1 122px' }}>관람일<input type="date" value={date} min={range.min} max={range.max} disabled={range.empty} onChange={(e) => setDate(e.target.value)} style={CONTROL} /></label>
                <label style={FIELD}>별점<select value={rating} onChange={(e) => setRating(e.target.value)} style={CONTROL}>{STARS.map((n) => <option key={n} value={n}>{n}점</option>)}</select></label>
                <label style={{ ...FIELD, flexBasis: 78 }}>관람 시간<select value={time} onChange={(e) => setTime(e.target.value)} style={CONTROL}>{TIMES.map((n) => <option key={n} value={n}>{n}분</option>)}</select></label>
              </div>
              {dateNotice && <p className="archive-warning" role="status">{dateNotice}</p>}
            </div>
            <div style={{ display: 'grid', gap: 7 }}>
              <label htmlFor="archive-note" style={{ fontSize: 12, color: 'var(--muted)' }}>관람 메모 (선택)</label>
              <div style={{ display: 'flex', alignItems: 'stretch', gap: 12, minWidth: 0 }}>
                {selected && <div style={POSTER}>{selected.imageUrl ? <img src={selected.imageUrl} alt={`${selected.title} 포스터`} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }} /> : <span className="poster-empty" style={{ position: 'absolute', inset: 0 }}>포스터 없음</span>}</div>}
                <textarea id="archive-note" style={{ flex: 1, minWidth: 0, width: 0, minHeight: 160, height: 160, boxSizing: 'border-box', margin: 0, padding: 14, lineHeight: 1.7, resize: 'vertical' }} placeholder="기억에 남는 작품이나 감상을 적어보세요." value={note} onChange={(e) => setNote(e.target.value)} aria-describedby="archive-note-count" />
              </div>
              <p id="archive-note-count" className={memoChars > SHARED_MEMO_MAX ? 'memo-counter over' : 'memo-counter'} aria-live="polite">{memoChars}/{SHARED_MEMO_MAX}자{memoChars > SHARED_MEMO_MAX ? ' · 공개할 메모는 300자까지' : ''}</p>
              {memoProblem && <p className="archive-warning" role="alert">{SHARED_MEMO_PROBLEM_MESSAGE[memoProblem]} 메모를 고치거나 메모 공개 동의를 끄십시오.</p>}
            </div>
            <TagInput value={tags} onChange={setTags} />
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderTop: '1px solid var(--line)', paddingTop: 16 }}>
              <div className="archive-consents">
                <label className="check-row" style={{ flex: '1 1 220px', alignItems: 'center', margin: 0, gap: 9 }}><input type="checkbox" checked={shared} onChange={(e) => { setShared(e.target.checked); if (!e.target.checked) setMemoShared(false) }} style={{ width: 16, height: 16, margin: 0, padding: 0 }} /><span style={{ display: 'grid', gap: 3 }}><strong style={{ color: 'var(--text)', fontWeight: 600 }}>별점·실제 관람 시간·태그를 익명으로 공유하는 데 동의합니다.</strong><span style={{ fontSize: 11 }}>메모는 아래에서 따로 동의할 때만 공개됩니다. 날짜는 공유하지 않습니다.</span></span></label>
                <label className={!shared || noteEmpty ? 'check-row memo-consent disabled' : 'check-row memo-consent'}>
                  <input type="checkbox" checked={memoOn} disabled={!shared || noteEmpty} onChange={(e) => setMemoShared(e.target.checked)} />
                  <span className="memo-consent-text">
                    <strong>메모를 익명으로 공개하는 데 동의합니다.</strong>
                    <span>다른 관람자가 전시 상세에서 볼 수 있어요. 이름·연락처 등 개인정보는 쓰지 마세요.</span>
                  </span>
                </label>
              </div>
              <button type="button" className="primary-button" style={{ minHeight: 44, padding: '0 24px', flex: '0 0 auto', marginLeft: 'auto', opacity: blocked ? 0.45 : 1 }} onClick={SAVE} disabled={blocked}>기록 저장</button>
            </div>
          </div>

          <div className="panel">
            <div className="calendar-head">
              <button type="button" onClick={() => SHIFT(-1)} aria-label="이전 달">‹</button>
              <h2>{view.year}년 {view.month + 1}월</h2>
              <button type="button" onClick={() => SHIFT(1)} aria-label="다음 달">›</button>
            </div>

            <div className="calendar-grid">
              {WEEK.map((day) => <span className="calendar-weekday" key={day}>{day}</span>)}
              {cells.map((day, idx) => day === null ? <span key={`blank-${idx}`} /> : (
                <button key={day} type="button" className={`calendar-day ${ISO(day) === picked ? 'selected' : ''} ${ISO(day) === today ? 'today' : ''}`} onClick={() => setPicked(ISO(day))}>
                  {day}
                  {dates.has(ISO(day)) && <i className="calendar-dot" />}
                </button>
              ))}
            </div>

            <div className="diary">
              <h3>{FORMAT(picked)} 일기</h3>
              {daily.length ? daily.map((entry) => <ITEM key={entry.id} entry={entry} found={map.get(entry.exhibitionId)} today={today} uploadedId={uploaded.get(entry.exhibitionId)} share={SHARE} shareMemo={SHARE_MEMO} drop={DROP} />) : <p className="empty-result">이 날 남긴 기록이 없어요.</p>}
            </div>
          </div>

          <div className="panel">
            <div className="list-heading">
              <h2>전체 기록</h2>
              <span>{records.length}개</span>
            </div>
            <div className="archive-tools">
              <button type="button" onClick={EXPORT} disabled={!records.length && !interests.length}>내보내기(JSON)</button>
              <button type="button" onClick={() => { if (!importBlocked()) importInput.current?.click() }}>가져오기(JSON)</button>
              <input ref={importInput} type="file" accept="application/json,.json" hidden onChange={IMPORT} />
              <button type="button" onClick={WIPE} disabled={!records.length && !interests.length}>아카이브 전체 삭제</button>
              <span>내보낸 파일에는 메모도 포함됩니다.</span>
            </div>
            {sorted.length ? (
              <div className="record-list">
                {sorted.map((entry) => <ITEM key={entry.id} entry={entry} found={map.get(entry.exhibitionId)} today={today} uploadedId={uploaded.get(entry.exhibitionId)} share={SHARE} shareMemo={SHARE_MEMO} drop={DROP} />)}
              </div>
            ) : (
              <p className="empty-result">아직 기록이 없습니다. 위에서 첫 기록을 남기십시오.</p>
            )}
          </div>
        </div>

        <aside className="archive-side">
          <div className="panel recommend">
            <h2>맞춤 추천</h2>

            {fromLiked ? (
              <p className="recommend-basis">높게 평가한(★4 이상) 전시의 주제: {basis.join(', ')}</p>
            ) : (
              <>
                <p className="recommend-basis">{records.length ? '★4 이상 기록의 주제가 아직 없습니다. 관심 주제를 선택하십시오.' : '기록이 없습니다. 관심 주제를 먼저 선택하십시오.'}</p>
                <div className="chips">
                  {TAGS.map((tag) => (
                    <button key={tag} type="button" className={interests.includes(tag) ? 'chip chosen' : 'chip'} onClick={() => TOGGLE(tag)}>{tag}</button>
                  ))}
                </div>
              </>
            )}

            <div className="recommend-list">
              {picks.map(({ entry, reason, topics }) => (
                <button type="button" className="recommend-item" key={entry.exhibition.id} onClick={() => OPEN(entry.exhibition.id)}>
                  {entry.exhibition.imageUrl && <img src={entry.exhibition.imageUrl} alt={entry.exhibition.title} loading="lazy" decoding="async" />}
                  <span>
                    <strong>{entry.exhibition.title}</strong>
                    <em>{displayVenueName(entry) || '장소 미상'}</em>
                    {topics.length > 0 && <em>{topics.join(', ')}</em>}
                    <em className="recommend-reason">{reason}</em>
                  </span>
                </button>
              ))}
              {!picks.length && basis.length > 0 && <p className="empty-result">추천할 새 전시가 없습니다.</p>}
            </div>
          </div>
        </aside>
      </div>
    </section>
  )
}