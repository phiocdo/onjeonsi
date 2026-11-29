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
import { backfillShared, clearAndSync, saveAndSync, shareQueue } from '../lib/shareSync'
import { TAGS, tagsOf } from '../lib/tags'
import { ARCHIVE_KEY, browserStorage, buildExport, createRecord, emptyArchive, exportFileName, IMPORT_ERROR_MESSAGE, IMPORT_MAX_BYTES, loadArchive, mergeImport, parseImport, viewOf, type RecordStatus } from '../lib/archive'
import { allowedVisitRange, visitDateProblem, visitFormNotice } from '../lib/visitDate'
import type { ArchiveData, VisitRecord } from '../types/records'

const WEEK = ['일', '월', '화', '수', '목', '금', '토']
const STARS = [1, 2, 3, 4, 5]
const TIMES = Array.from({ length: 95 }, (_, i) => 10 + i * 5)
const STATUS: Record<RecordStatus, string> = { listed: '', ended: ' · 종료된 전시', unlisted: ' · 목록에서 빠진 전시' }

const FIELD: CSSProperties = { display: 'flex', flex: '1 1 68px', flexDirection: 'column', gap: 7, minWidth: 0, fontSize: 12, fontWeight: 700, color: 'var(--muted)' }
const CONTROL: CSSProperties = { width: '100%', minWidth: 0, height: 44, boxSizing: 'border-box', margin: 0, padding: '0 8px', fontSize: 14, fontWeight: 600, color: 'var(--text)' }
const POSTER: CSSProperties = { position: 'relative', flex: '0 0 clamp(76px, 24%, 124px)', minWidth: 0, background: 'var(--surface-soft)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', overflow: 'hidden' }

// 날짜 점 구분 변환
function FORMAT(iso: string) {
  return iso.replaceAll('-', '.')
}

// 최근 관람 기록 날짜
function LATEST(records: VisitRecord[]) {
  return [...records].sort((a, b) => b.date.localeCompare(a.date))[0]?.date ?? todayInSeoul()
}

// 최신 기록 -> 위 정렬
function NEWEST(a: VisitRecord, b: VisitRecord) {
  return b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
}

// 관람 기록 항목
function ITEM({ entry, found, today, share, drop }: { entry: VisitRecord; found: CatalogEntry | undefined; today: string; share: (id: string) => void; drop: (id: string) => void }) {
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
          <button type="button" onClick={() => drop(entry.id)}>삭제</button>
        </div>
      </div>
    </article>
  )
}

export default function MAIN() {
  const catalog = useMemo(() => getCatalog(), [])
  const map = useMemo(() => new Map(catalog.map((c) => [c.exhibition.id, c])), [catalog])
  const today = useMemo(() => todayInSeoul(), [])
  const storage = useMemo(() => browserStorage(), [])

  const [loaded] = useState(() => loadArchive(storage, (id) => map.get(id)))
  const [archive, setArchive] = useState<ArchiveData>(loaded.data)
  const [saveFailed, setSaveFailed] = useState(loaded.saveFailed)
  const [params, setParams] = useSearchParams()
  const requested = params.get('exhibit')
  const [exhibit, setExhibit] = useState('')
  const form = useRef<HTMLDivElement>(null)
  const [date, setDate] = useState(today)
  const [rating, setRating] = useState('5')
  const [time, setTime] = useState('70')
  const [note, setNote] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [shared, setShared] = useState(false)
  const importInput = useRef<HTMLInputElement>(null)
  const stats = useSyncExternalStore(subscribeStats, getCachedStats)
  const sync = useSyncExternalStore(shareQueue.subscribe, shareQueue.getSnapshot)
  const [picked, setPicked] = useState(() => LATEST(archive.records))
  const [view, setView] = useState(() => {
    const [year, month] = LATEST(archive.records).split('-').map(Number)
    return { year, month: month - 1 }
  })

  useEffect(() => {
    // 저장소 변경 동기화
    function STORAGE(e: StorageEvent) {
      if (e.key !== ARCHIVE_KEY && e.key !== null) return
      setArchive(loadArchive(storage, (id) => map.get(id)).data)
    }
    window.addEventListener('storage', STORAGE)
    return () => window.removeEventListener('storage', STORAGE)
  }, [storage, map])

  useEffect(() => {
    backfillShared(storage, loaded.data.records)
  }, [storage, loaded])

  useEffect(() => {
    if (!requested) return
    if (map.has(requested)) {
      setExhibit(requested)
      form.current?.scrollIntoView({ block: 'start' })
    }
    setParams((prev) => { const next = new URLSearchParams(prev); next.delete('exhibit'); return next }, { replace: true })
  }, [requested, map, setParams])

  const { records, interests } = archive
  const sorted = useMemo(() => [...records].sort(NEWEST), [records])
  const dates = useMemo(() => new Set(records.map((r) => r.date)), [records])
  const daily = sorted.filter((r) => r.date === picked)
  const selection = map.get(exhibit)
  const selected = selection?.exhibition
  const period = selected ?? {}
  const range = allowedVisitRange(period, today)
  const dateNotice = exhibit ? visitFormNotice(date, period, today) : null
  const blocked = !exhibit || range.empty || dateNotice !== null || !TIMES.includes(Number(time))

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

  // 아카이브 상태 변경 및 브라우저 저장
  function UPDATE(change: (prev: ArchiveData) => ArchiveData, syncIds: readonly string[] = []) {
    const next = change(archive)
    setArchive(next)
    setSaveFailed(!saveAndSync(storage, next, syncIds))
  }

  // 관람 기록 검증 및 저장
  function SAVE() {
    const found = map.get(exhibit)
    if (!found || !TIMES.includes(Number(time))) return
    if (visitDateProblem(date, found.exhibition, today)) return

    const entry = createRecord({ entry: found, date, rating: Number(rating), visitMinutes: Number(time), note, shared, tags })
    if (!entry) return
    UPDATE((prev) => ({ ...prev, records: [entry, ...prev.records] }), entry.shared ? [entry.exhibitionId] : [])
    setPicked(entry.date)
    const [year, month] = entry.date.split('-').map(Number)
    setView({ year, month: month - 1 })
    setNote('')
    setTags([])
  }

  // 기록 공유 상태
  function SHARE(id: string) {
    const target = records.find((r) => r.id === id)
    if (!target) return
    UPDATE((prev) => ({ ...prev, records: prev.records.map((r) => (r.id === id ? { ...r, shared: !r.shared } : r)) }), [target.exhibitionId])
  }

  // 관람 기록 삭제
  function DROP(id: string) {
    if (!window.confirm('이 기록을 삭제하시겠습니까? 되돌릴 수 없습니다.')) return
    const target = records.find((r) => r.id === id)
    UPDATE((prev) => ({ ...prev, records: prev.records.filter((r) => r.id !== id) }), target?.shared ? [target.exhibitionId] : [])
  }

  // 관심 주제 토글
  function TOGGLE(tag: string) {
    UPDATE((prev) => ({ ...prev, interests: prev.interests.includes(tag) ? prev.interests.filter((c) => c !== tag) : [...prev.interests, tag] }))
  }

  // 아카이브 JSON 파일 다운로드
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

  // JSON 파일 -> 지금 아카이브 병합
  async function IMPORT(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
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
      invalid ? `형식이 잘못됐거나 관람일이 오늘 이후인 기록 ${invalid}개는 가져오지 않습니다.` : '',
    ].filter(Boolean)
    if (!preview.added && !preview.interestsAdded) {
      window.alert(['새로 가져올 기록이 없습니다.', ...skipped].join('\n'))
      return
    }
    const adding = [preview.added ? `기록 ${preview.added}개` : '', preview.interestsAdded ? `관심 주제 ${preview.interestsAdded}개` : ''].filter(Boolean).join('와 ')
    const message = [`${adding}를 가져옵니다.`, ...skipped]
    if (preview.added) message.push('가져온 기록은 익명 공유가 꺼진 상태로 들어갑니다. 공유하려면 기록마다 다시 켜십시오.')
    if (!window.confirm(message.join('\n'))) return
    const current = loadArchive(storage, (id) => map.get(id)).data
    const merged = mergeImport(current, parsed.value)
    if (!saveAndSync(storage, merged.data, [])) {
      setArchive(current)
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

  // 아카이브 전체 삭제
  function WIPE() {
    if (!window.confirm(`기록 ${records.length}개와 관심 주제를 모두 삭제합니다. 익명 공유한 별점·관람 시간·태그도 서버에서 삭제합니다. 되돌릴 수 없습니다.\n먼저 내보내기로 백업해 두십시오.`)) return
    if (!clearAndSync(storage)) {
      window.alert('브라우저 저장소에서 삭제하지 못했습니다. 잠시 후 다시 시도하십시오.')
      return
    }
    setSaveFailed(false)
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
                <textarea id="archive-note" style={{ flex: 1, minWidth: 0, width: 0, minHeight: 160, height: 160, boxSizing: 'border-box', margin: 0, padding: 14, lineHeight: 1.7, resize: 'vertical' }} placeholder="기억에 남는 작품이나 감상을 적어보세요." value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
            </div>
            <TagInput value={tags} onChange={setTags} />
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderTop: '1px solid var(--line)', paddingTop: 16 }}>
              <label className="check-row" style={{ flex: '1 1 220px', alignItems: 'center', margin: 0, gap: 9 }}><input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} style={{ width: 16, height: 16, margin: 0, padding: 0 }} /><span style={{ display: 'grid', gap: 3 }}><strong style={{ color: 'var(--text)', fontWeight: 600 }}>별점·관람 시간·태그 익명 공유</strong><span style={{ fontSize: 11 }}>메모와 날짜는 공유하지 않습니다.</span></span></label>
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
              {daily.length ? daily.map((entry) => <ITEM key={entry.id} entry={entry} found={map.get(entry.exhibitionId)} today={today} share={SHARE} drop={DROP} />) : <p className="empty-result">이 날 남긴 기록이 없어요.</p>}
            </div>
          </div>

          <div className="panel">
            <div className="list-heading">
              <h2>전체 기록</h2>
              <span>{records.length}개</span>
            </div>
            <div className="archive-tools">
              <button type="button" onClick={EXPORT} disabled={!records.length && !interests.length}>내보내기(JSON)</button>
              <button type="button" onClick={() => importInput.current?.click()}>가져오기(JSON)</button>
              <input ref={importInput} type="file" accept="application/json,.json" hidden onChange={IMPORT} />
              <button type="button" onClick={WIPE} disabled={!records.length && !interests.length}>아카이브 전체 삭제</button>
              <span>내보낸 파일에는 메모도 포함됩니다.</span>
            </div>
            {sorted.length ? (
              <div className="record-list">
                {sorted.map((entry) => <ITEM key={entry.id} entry={entry} found={map.get(entry.exhibitionId)} today={today} share={SHARE} drop={DROP} />)}
              </div>
            ) : (
              <p className="empty-result">아직 기록이 없습니다. 위에서 첫 기록을 남기십시오.</p>
            )}
          </div>
        </div>

        <aside className="archive-side" style={{ position: 'static', order: 0 }}>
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