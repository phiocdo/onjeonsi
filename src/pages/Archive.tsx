import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent } from 'react'
import { OPEN } from '../components/OneExhibit'
import TagInput, { TagList } from '../components/TagInput'
import { displayVenueName, getCatalog, todayInSeoul, type CatalogEntry } from '../lib/catalog'
import { fromVisitRecord, getRatingSummary } from '../lib/ratings'
import { personalBasis, recommendPersonal, snapshotTags, type Candidate } from '../lib/recommend'
import { SEED_RECORDS } from '../lib/seed'
import { getCachedStats, subscribeStats } from '../lib/sharedRatings'
import { backfillShared, clearAndSync, saveAndSync, shareQueue } from '../lib/shareSync'
import { TAGS, tagsOf } from '../lib/tags'
import {
  ARCHIVE_KEY,
  browserStorage,
  buildExport,
  createRecord,
  emptyArchive,
  exportFileName,
  IMPORT_ERROR_MESSAGE,
  IMPORT_MAX_BYTES,
  loadArchive,
  mergeImport,
  parseImport,
  viewOf,
  type RecordStatus,
} from '../lib/archive'
import { allowedVisitRange, visitDateProblem, visitFormNotice } from '../lib/visitDate'
import type { ArchiveData, VisitRecord } from '../types/records'

const WEEK = ['일', '월', '화', '수', '목', '금', '토']
const STARS = [5, 4, 3, 2, 1]
// 카탈로그에 없는 전시 표시 문구
const STATUS_LABEL: Record<RecordStatus, string> = { listed: '', ended: ' · 종료된 전시', unlisted: ' · 목록에서 빠진 전시' }

// 날짜 점 구분 변환
function FORMAT(iso: string) {
  return iso.replaceAll('-', '.')
}

// 최근 관람 기록 날짜
function LATEST(records: VisitRecord[]) {
  return [...records].sort((a, b) => b.date.localeCompare(a.date))[0]?.date ?? todayInSeoul()
}

// 같은 관람일이면 나중에 만든 기록이 위로 오게 정렬
function NEWEST(a: VisitRecord, b: VisitRecord) {
  return b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
}

// 관람 기록 항목. 카탈로그에 전시가 없으면(끝난 전시) 기록할 때 복사해 둔 정보를 보여 준다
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
        <p className="record-venue">{venue} · {field}{STATUS_LABEL[view.status]}</p>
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

export default function Archive() {
  const catalog = useMemo(() => getCatalog(), [])
  const map = useMemo(() => new Map(catalog.map((c) => [c.exhibition.id, c])), [catalog])
  const today = useMemo(() => todayInSeoul(), [])
  const storage = useMemo(() => browserStorage(), [])

  // 처음 읽을 때 예전 형식(v1)이면 v2로 옮겨 저장한다
  const [loaded] = useState(() => loadArchive(storage, (id) => map.get(id)))
  const [archive, setArchive] = useState<ArchiveData>(loaded.data)
  const [saveFailed, setSaveFailed] = useState(loaded.saveFailed)
  const [exhibit, setExhibit] = useState(() => catalog[0]?.exhibition.id ?? '')
  const [date, setDate] = useState(today)
  const [rating, setRating] = useState('5')
  const [time, setTime] = useState('70')
  const [note, setNote] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [shared, setShared] = useState(false)
  // 가져오기 버튼이 여는 파일 선택 창
  const importInput = useRef<HTMLInputElement>(null)
  // 저장하지 못해 화면에만 있는 변경이 있는지. UPDATE가 저장에 실패하면 켜지고, 저장에 성공하거나 화면을
  // 저장소 내용으로 바꾸면(다른 탭 변경·전체 삭제) 꺼진다. 꺼져 있으면 화면과 저장소가 같다 — 가져오기가 이 전제를 쓴다.
  // 처음 읽을 때 v1을 옮겨 저장하지 못한 경우(saveFailed)는 화면이 저장소를 다시 읽은 결과와 같으므로 켜지 않는다.
  // 가져오기가 파일을 읽는(await) 동안 바뀐 값도 보도록 state가 아니라 ref다
  const unsavedOnScreen = useRef(false)
  const stats = useSyncExternalStore(subscribeStats, getCachedStats)
  // 서버에 반영하지 못한 공유 변경 (메모리에만 있음, src/lib/shareSync.ts 참고)
  const sync = useSyncExternalStore(shareQueue.subscribe, shareQueue.getSnapshot)
  const [picked, setPicked] = useState(() => LATEST(archive.records))
  const [view, setView] = useState(() => {
    const [year, month] = LATEST(archive.records).split('-').map(Number)
    return { year, month: month - 1 }
  })

  // 다른 탭에서 아카이브를 바꾸면 다시 읽는다. 오래된 상태로 저장해 다른 탭의 변경을 덮어쓰지 않게 한다
  // (key가 null이면 다른 탭에서 localStorage.clear()를 부른 것)
  useEffect(() => {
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

  const { records, interests } = archive
  const sorted = useMemo(() => [...records].sort(NEWEST), [records])
  const dates = useMemo(() => new Set(records.map((r) => r.date)), [records])
  const daily = sorted.filter((r) => r.date === picked)
  // 고른 전시의 기간·오늘 기준 관람일 범위와 문제 문구 (src/lib/visitDate.ts)
  const period = map.get(exhibit)?.exhibition ?? {}
  const range = allowedVisitRange(period, today)
  const dateNotice = visitFormNotice(date, period, today)

  // 맞춤 추천은 주제 태그 기준 (src/lib/recommend.ts). 기록의 태그는 카탈로그에 있으면 그 전시로, 빠졌으면 기록할 때의 사본으로 구한다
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
    if (!found) return
    // 화면에서 버튼을 막아도 한 번 더 검사한다 (전시 기간 밖·오늘 이후 날짜는 저장하지 않음)
    if (visitDateProblem(date, found.exhibition, today)) return

    // 별점·관람 시간(10~480분 정수, 소수는 반올림)·날짜 검증은 createRecord가 한다
    const entry = createRecord({ entry: found, date, rating: Number(rating), visitMinutes: Number(time), note, shared, tags })
    if (!entry) return
    // 공유에 동의한 기록만 서버에 보낸다 (값은 createRecord가 검증·반올림한 entry 기준)
    UPDATE((prev) => ({ ...prev, records: [entry, ...prev.records] }), entry.shared ? [entry.exhibitionId] : [])
    setPicked(entry.date)
    const [year, month] = entry.date.split('-').map(Number)
    setView({ year, month: month - 1 })
    setNote('')
    setTags([])
  }

  // 기록 공유 상태 (켜기·끄기 모두 서버에 반영)
  function SHARE(id: string) {
    const target = records.find((r) => r.id === id)
    if (!target) return
    UPDATE((prev) => ({ ...prev, records: prev.records.map((r) => (r.id === id ? { ...r, shared: !r.shared } : r)) }), [target.exhibitionId])
  }

  // 관람 기록 삭제 (확인 후). 공유 중이던 기록이면 서버도 맞춘다
  function DROP(id: string) {
    if (!window.confirm('이 기록을 삭제하시겠습니까? 되돌릴 수 없습니다.')) return
    const target = records.find((r) => r.id === id)
    UPDATE((prev) => ({ ...prev, records: prev.records.filter((r) => r.id !== id) }), target?.shared ? [target.exhibitionId] : [])
  }

  // 관심 주제 토글 (TAGS 이름으로 저장. 예전에 저장한 분야 이름은 건드리지 않는다)
  function TOGGLE(tag: string) {
    UPDATE((prev) => ({ ...prev, interests: prev.interests.includes(tag) ? prev.interests.filter((c) => c !== tag) : [...prev.interests, tag] }))
  }

  // 아카이브 JSON 파일로 내려받기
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
    // 바로 해제하면 일부 브라우저(특히 모바일)에서 내려받기가 시작되기 전에 취소되어 1초 늦춘다
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  // 저장하지 못한 변경이 화면에만 있으면 가져오지 않는다.
  // 가져오기는 저장소에서 다시 읽어 합치므로, 화면에만 있던 변경이 저장 결과에서 빠져 사라진다.
  // 내보내기 파일에는 화면 기록이 들어가므로, 백업 → 새로고침 → 그 파일을 가져오면 새 기록은 되살릴 수 있다
  // (합치기는 지우지 않고 같은 기록은 저장소 것을 남기므로, 지우거나 바꾼 내용은 되살아나지 않는다)
  function importBlocked(): boolean {
    if (!unsavedOnScreen.current) return false
    window.alert('브라우저에 저장하지 못한 변경이 있어 지금은 가져올 수 없습니다. 먼저 내보내기로 백업한 뒤 페이지를 새로고침하고 다시 가져오십시오. 백업 파일을 가져오면 저장하지 못한 새 기록은 돌아오지만(익명 공유는 꺼짐), 지우거나 바꾼 내용은 다시 해야 합니다.')
    return true
  }

  // 내보낸 JSON 파일을 지금 아카이브에 합친다 (확인 후, src/lib/archive.ts parseImport·mergeImport)
  // 같은 기록(id)은 지금 것을 남기고, 가져온 기록은 익명 공유가 꺼진 채로 들어가므로 서버에 보내지 않는다
  // 파일을 읽고 확인 창을 띄우는 동안 다른 탭이 아카이브를 바꿀 수 있어, 합치기 전에 저장소에서 다시 읽는다
  async function IMPORT(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    // 같은 파일을 다시 골라도 change가 나도록 비운다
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
    if (preview.added) message.push('가져온 기록은 익명 공유가 꺼진 상태로 들어갑니다. 공유하려면 기록마다 다시 켜십시오.')
    if (!window.confirm(message.join('\n'))) return
    // 파일을 읽는 동안 저장에 실패한 변경이 생겼을 수 있어 합치기 직전에 한 번 더 본다
    if (importBlocked()) return
    // 확인 창이 떠 있는 동안 바뀐 것까지 반영해 합친다. 공유가 꺼진 기록만 더하므로 서버에 보낼 전시는 없다
    const current = loadArchive(storage, (id) => map.get(id)).data
    const merged = mergeImport(current, parsed.value)
    if (!saveAndSync(storage, merged.data, [])) {
      // 저장하지 못했으면 화면도 저장소도 그대로 둔다. 가져온 기록이 화면에만 보였다가 새로고침 때 사라지지 않게 한다
      window.alert('가져온 기록을 브라우저에 저장하지 못했습니다. 저장 공간이 부족할 수 있습니다. 아무것도 바뀌지 않았습니다.')
      return
    }
    setArchive(merged.data)
    setSaveFailed(false)
    // 기록을 더했으면 달력을 더한 기록 중 가장 최근 관람일로 옮긴다 (새 기록은 지금 기록 뒤에 붙는다)
    if (merged.added) {
      const latest = LATEST(merged.data.records.slice(current.records.length))
      setPicked(latest)
      const [year, month] = latest.split('-').map(Number)
      setView({ year, month: month - 1 })
    }
  }

  // 아카이브 전체 삭제 (확인 후)
  function WIPE() {
    if (!window.confirm(`기록 ${records.length}개와 관심 주제를 모두 삭제합니다. 익명 공유한 별점·관람 시간·태그도 서버에서 삭제합니다. 되돌릴 수 없습니다.\n먼저 내보내기로 백업해 두십시오.`)) return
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
          {/* 공유·철회·전체 삭제가 서버에 반영되지 않으면 조용히 넘어가지 않고 알린다 (전체 삭제 버튼은 아래쪽에 있어서, 안내가 보이도록 맨 위에 둔다) */}
          {sync.pendingCount > 0 && (
            <p className="archive-warning" role="alert">
              공유 변경을 서버에 반영하지 못했습니다 ({sync.pendingCount}건).{' '}
              <button type="button" className="text-button" disabled={sync.busy} onClick={() => shareQueue.retryAll()}>다시 시도</button>
            </p>
          )}

          <div className="panel">
            <h2>기록</h2>
            <div className="record-inputs">
              <label>
                전시
                <select value={exhibit} onChange={(e) => setExhibit(e.target.value)}>
                  {catalog.map((c) => <option key={c.exhibition.id} value={c.exhibition.id}>{c.exhibition.title} · {displayVenueName(c) || '장소 미상'}</option>)}
                </select>
              </label>
              <label>
                관람일
                <input type="date" value={date} min={range.min} max={range.max} onChange={(e) => setDate(e.target.value)} />
              </label>
              <label>
                별점
                <select value={rating} onChange={(e) => setRating(e.target.value)}>
                  {STARS.map((n) => <option key={n} value={n}>{'★'.repeat(n)}</option>)}
                </select>
              </label>
              <label>
                실제 관람 시간(분)
                <input type="number" min="10" max="480" value={time} onChange={(e) => setTime(e.target.value)} />
              </label>
            </div>
            <textarea placeholder="오늘의 관람 메모" value={note} onChange={(e) => setNote(e.target.value)} />
            <TagInput value={tags} onChange={setTags} />
            <label className="check-row">
              <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
              <span>별점·실제 관람 시간·태그를 익명으로 공유하는 데 동의합니다. 메모와 날짜는 공유하지 않습니다.</span>
            </label>
            {dateNotice && <p className="archive-warning" role="status">{dateNotice}</p>}
            <button type="button" className="primary-button" onClick={SAVE} disabled={dateNotice !== null}>기록 저장</button>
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
              <button type="button" onClick={() => { if (!importBlocked()) importInput.current?.click() }}>가져오기(JSON)</button>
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
