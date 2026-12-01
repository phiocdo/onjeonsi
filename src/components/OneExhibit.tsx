import { useNavigate } from 'react-router-dom'
import { useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { displayLocation, displayVenueName, getCatalog, getHolidays, judgeEntry, todayInSeoul, type CatalogEntry, type CatalogQuery } from '../lib/catalog'
import { detailQuery, entryLastEntryLabel, reasonLines, similarWithJudge, type DetailCondition } from '../lib/detailDisplay'
import { kakaoMapLink, useKakaoPlaceLink } from '../lib/kakaoMapLink'
import { getRatingSummary } from '../lib/ratings'
import { SEED_RECORDS } from '../lib/seed'
import { getCachedStats, subscribeStats } from '../lib/sharedRatings'
import { sharedTags, tagsOf } from '../lib/tags'
import type { JudgeResult, Venue, Weekday } from '../types'
import ExhibitKeywords from './ExhibitKeywords'
import SaveButton from './SaveButton'
import VisitorPattern from './VisitorPattern'
import VisitorMemos from './VisitorMemos'
import './OneExhibit.css'

export type Status = '가능' | '불가' | '확인 필요'
type Pick = { id: string; judge?: JudgeResult; cond?: DetailCondition }
type Listener = (pick: Pick | null) => void
type Props = { id: string; title: string; venue: string; status: Status; judge?: JudgeResult; cond?: DetailCondition; poster?: string; lines?: string[] }
type Similar = { id: string; title: string; venue: string; poster?: string; tags: string; judge: JudgeResult; status: Status }
type Detail = {
  title: string; venue: string; eyebrow: string; poster?: string; period: string; hours: string; closed: string; lastEntry: string
  entry: string; reservation: string; duration: string; status: Status; reasons: string[]; source: string; checked: string
  fee: string; paid: boolean; official?: string; portal?: string; mapUrl: string; hasCoord: boolean
}

const EMPTY = '정보 없음'
const ORDER: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
const DAY: Record<Weekday, string> = { mon: '월', tue: '화', wed: '수', thu: '목', fri: '금', sat: '토', sun: '일' }
const STATUS: Record<JudgeResult['result'], Status> = { possible: '가능', impossible: '불가', unknown: '확인 필요' }
const TAG: Record<Status, string> = { 가능: 'possible', 불가: 'impossible', '확인 필요': 'unknown' }
const TONE: Record<Status, CSSProperties> = { 가능: { backgroundColor: 'PaleGreen', color: '#111111' }, 불가: { backgroundColor: 'Crimson', color: '#ffffff' }, '확인 필요': { backgroundColor: 'LemonChiffon', color: '#111111' } }
const LISTENERS = new Set<Listener>()
const BAR: CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }
const LINK: CSSProperties = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', backgroundColor: '#111111', color: '#ffffff', borderRadius: 8, padding: '8px 12px', fontWeight: 700, textDecoration: 'none' }
let CURRENT: Pick | null = null
const HISTORY: Pick[] = []

// 상세 창 열기
export function OPEN(id: string, judge?: JudgeResult, cond?: DetailCondition) {
  HISTORY.length = 0
  CURRENT = { id, judge, cond }
  LISTENERS.forEach((fn) => fn(CURRENT))
}

// 유사 전시 이동
function NEXT(id: string, judge: JudgeResult, cond: DetailCondition) {
  if (CURRENT) HISTORY.push(CURRENT)
  CURRENT = { id, judge, cond }
  LISTENERS.forEach((fn) => fn(CURRENT))
}

// 이전 전시 이동
function BACK() {
  const prev = HISTORY.pop()
  if (!prev) return
  CURRENT = prev
  LISTENERS.forEach((fn) => fn(CURRENT))
}

// 상세 창 닫기
export function CLOSE() {
  HISTORY.length = 0
  CURRENT = null
  LISTENERS.forEach((fn) => fn(CURRENT))
}

// 서울 현재 날짜/시각 조회
function NOW() {
  const now = new Date()
  return { date: todayInSeoul(now), time: now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit' }) }
}

// 요일별 운영 시간 문자열 변환
function HOURS(venue: Venue | null, fallback?: string): string {
  if (!venue?.hours) return fallback || EMPTY
  const list = ORDER.filter((d) => venue.hours?.[d]).map((d) => `${DAY[d]} ${venue.hours![d]!.open}~${venue.hours![d]!.close}`)
  return list.length ? list.join(' · ') : fallback || EMPTY
}

// 휴관 규칙 문자열 변환
function CLOSED(venue: Venue | null): string {
  const c = venue?.closed
  if (!c) return EMPTY
  const parts: string[] = []
  if (c.weekday) parts.push(`매주 ${DAY[c.weekday]}요일`)
  if (c.ifHoliday === 'nextDay') parts.push('공휴일 다음 날')
  if (c.dates?.length) parts.push(c.dates.join(', '))
  return parts.length ? parts.join(' · ') : EMPTY
}

// 날짜 문자열 월/일 및 요일 표기
function DAYNAME(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const wd = ORDER[(new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7]
  return `${m}/${d}(${DAY[wd]})`
}

// 관람료 문구
function FEE(free?: boolean, fee?: string): string {
  if (free === true) return '무료'
  if (free === false) return fee ? `유료 · ${fee}` : '유료'
  return '요금 정보 없음 (공식 페이지 확인)'
}

// 전시 상세 정보
function DETAIL(entry: CatalogEntry, passed: JudgeResult | undefined, query: CatalogQuery, today: string): Detail {
  const { exhibition: ex, venue } = entry
  const placeName = displayVenueName(entry) || EMPTY
  const loc = displayLocation(entry)
  const pos = loc && loc.lat !== 0 && loc.lng !== 0 ? loc : null
  const { date } = query
  const holidays = getHolidays()
  const judge = passed ?? judgeEntry(entry, query, holidays)

  return {
    title: ex.title, venue: placeName, eyebrow: venue ? `${venue.name} · ${venue.gu} · ${venue.type}` : placeName, poster: ex.imageUrl || undefined,
    period: `${ex.start} ~ ${ex.end}`, hours: HOURS(venue, ex.hoursText), closed: CLOSED(venue),
    lastEntry: entryLastEntryLabel(entry, date, holidays, date === today ? '오늘' : DAYNAME(date)),
    entry: venue?.entry ?? EMPTY, reservation: venue?.reservation ?? EMPTY, duration: venue?.visitMinutes ? `${venue.visitMinutes}분` : EMPTY,
    fee: FEE(ex.isFree, ex.fee), paid: ex.isFree === false, status: STATUS[judge.result], reasons: reasonLines(judge),
    source: venue ? `${venue.source} · 서울 열린데이터광장` : '서울 열린데이터광장',
    checked: venue?.verified ?? EMPTY, official: ex.link && ex.link.startsWith('http') ? ex.link : undefined,
    portal: ex.detailUrl && ex.detailUrl.startsWith('http') ? ex.detailUrl : undefined,
    mapUrl: kakaoMapLink(entry),
    hasCoord: pos !== null
  }
}

// 유사 전시 카드 목록
function SIMILAR(id: string | undefined, query: CatalogQuery | null): Similar[] {
  if (!id || !query) return []
  const catalog = getCatalog()
  const target = catalog.find((item) => item.exhibition.id === id)
  if (!target) return []
  const mine = tagsOf(target)
  return similarWithJudge(target, catalog, query, getHolidays()).map(({ entry, judge }) => {
    const common = sharedTags(mine, tagsOf(entry)).slice(0, 2)
    return {
      id: entry.exhibition.id, title: entry.exhibition.title, venue: displayVenueName(entry) || EMPTY,
      poster: entry.exhibition.imageUrl || undefined, tags: common.length ? common.join(' · ') : '같은 장소',
      judge, status: STATUS[judge.result]
    }
  })
}

// 전시 상세 창
export function WINDOW() {
  const navigate = useNavigate()
  const [pick, setPick] = useState<Pick | null>(CURRENT)
  const stats = useSyncExternalStore(subscribeStats, getCachedStats)
  const basis = useMemo(() => {
    if (!pick) return null
    const now = NOW()
    return { today: now.date, query: detailQuery(pick.cond, now) }
  }, [pick])
  const similar = useMemo(() => SIMILAR(pick?.id, basis?.query ?? null), [pick, basis])
  const found = pick ? getCatalog().find((item) => item.exhibition.id === pick.id) : undefined
  const placeLink = useKakaoPlaceLink(found)

  useEffect(() => {
    LISTENERS.add(setPick)
    return () => { LISTENERS.delete(setPick) }
  }, [])

  useEffect(() => {
    if (!pick) return
    const prev = document.body.style.overflow
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') CLOSE() }
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', key)
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', key) }
  }, [pick])

  // 아카이브 기록 화면 이동
  function RECORD() {
    if (!pick) return
    navigate(`/archive?${new URLSearchParams({ exhibit: pick.id })}`)
    CLOSE()
  }

  if (!pick || !basis) return null
  const { query, today } = basis
  const detail = found ? DETAIL(found, pick.judge, query, today) : null
  const rating = found ? getRatingSummary(found.exhibition.id, found.venue?.id ?? null, { stats, seed: SEED_RECORDS }) : null

  return (
    <div className="one-backdrop" role="dialog" aria-modal="true" onClick={CLOSE}>
      <div key={pick.id} className="one-window" onClick={(e) => e.stopPropagation()}>
        <div className="one-bar" style={BAR}>
          {HISTORY.length > 0 && <button type="button" className="one-close" aria-label="이전 전시" onClick={BACK}>←</button>}
          <span className="one-bar-title" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{detail ? detail.title : '전시 상세'}</span>
          {found && <SaveButton entry={found} className="push" />}
          {found && <button type="button" className="save-button" style={{ flexShrink: 0 }} aria-label="관람 기록 남기기" title="관람 기록 남기기" onClick={RECORD}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20H4V4h16v8M8 8h8M8 12h4M15 19l5-5 2 2-5 5-3 1z" /></svg></button>}
          <button type="button" className="one-close" aria-label="닫기" onClick={CLOSE}>✕</button>
        </div>

        <div className="one-body">
          {!detail ? (
            <p className="empty-result">전시를 찾을 수 없어요.</p>
          ) : (
            <div className="one-layout">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
                <div className="one-poster-box">
                  {detail.poster ? <img src={detail.poster} alt={detail.title} decoding="async" /> : <div className="poster-empty">포스터 없음</div>}
                </div>
                <div className="link-row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                  {detail.official && <a href={detail.official} target="_blank" rel="noreferrer" style={detail.paid ? LINK : undefined}>{detail.paid ? '(공식 홈페이지) 요금·예매 확인 ↗' : '👀 관람 안내 ↗'}</a>}
                  {detail.portal && <a href={detail.portal} target="_blank" rel="noreferrer">🌐 서울문화포털 ↗</a>}
                  <a href={placeLink ?? detail.mapUrl} target="_blank" rel="noreferrer">📍 카카오맵 ↗</a>
                </div>
              </div>

              <div className="one-content">
                <div className="one-head" style={BAR}>
                  <div>
                    <p className="eyebrow">{detail.eyebrow}</p>
                    <h2>{detail.title}</h2>
                    <ExhibitKeywords id={pick.id} />
                    {!detail.hasCoord && <p className="subtle">좌표 정보가 등록되지 않은 전시입니다.</p>}
                  </div>
                </div>

                <div className="one-sections">
                  <div className="info-block">
                    <h3>방문 판정</h3>
                    <strong className={`result-text ${TAG[detail.status]}`} style={TONE[detail.status]}>{detail.status}</strong>
                    <p>{detail.reasons.map((line, index) => <span key={index} className="one-reason">{line}</span>)}</p>
                    <div className="source-info">
                      <span>출처: {detail.source}</span>
                      <span>확인일: {detail.checked}</span>
                    </div>
                  </div>

                  <div className="info-block">
                    <h3>관람 안내</h3>
                    <dl>
                      <dt>전시 기간</dt><dd>{detail.period}</dd>
                      <dt>요일별 운영</dt><dd>{detail.hours}</dd>
                      <dt>휴관</dt><dd>{detail.closed}</dd>
                      <dt>입장 마감</dt><dd>{detail.lastEntry}</dd>
                      <dt>입장 방식</dt><dd>{detail.entry}</dd>
                      <dt>예약 여부</dt><dd>{detail.reservation}</dd>
                      <dt>관람료</dt><dd style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{detail.fee}</dd>
                      <dt>예상 관람 시간</dt><dd>{detail.duration}</dd>
                    </dl>
                  </div>

                  <div className="info-block" style={{ gridColumn: '1 / -1' }}>
                    <h3>다른 관람자의 기록</h3>
                    <div className="visitor-stats" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                      <div>
                        <strong>{rating && rating.level !== 'none' && rating.averageRating !== null ? `★ ${rating.averageRating.toFixed(1)}` : (rating?.label ?? '기록 부족')}</strong>
                        <span>{rating && rating.level !== 'none' ? rating.label : '평균 별점'}</span>
                      </div>
                      <div>
                        <strong>{rating && rating.level !== 'none' && rating.medianMinutes !== null ? `${rating.medianMinutes}분` : detail.duration}</strong>
                        <span>{rating && rating.level !== 'none' && rating.medianMinutes !== null ? '실제 관람 시간' : '예상 관람 시간'}</span>
                      </div>
                    </div>
                  </div>
                  {found && <VisitorPattern entry={found} date={query.date} />}
                </div>
              </div>
            </div>
          )}
          {detail && found && <VisitorMemos key={pick.id} exhibitionId={found.exhibition.id} level={rating?.level} />}

          {detail && similar.length > 0 && (
            <section className="info-block one-similar" aria-label="비슷한 전시">
              <h3>비슷한 전시</h3>
              <div className="one-similar-list">
                {similar.map((item) => (
                  <button key={item.id} type="button" className="one-card" onClick={() => NEXT(item.id, item.judge, query)}>
                    {item.poster && (
                      <div className="one-poster">
                        <img src={item.poster} alt={item.title} loading="lazy" decoding="async" />
                        <span className={`status-tag ${TAG[item.status]}`} style={TONE[item.status]}>{item.status}</span>
                      </div>
                    )}
                    {!item.poster && <span className={`tag ${TAG[item.status]} one-similar-status`} style={TONE[item.status]}>{item.status}</span>}
                    <strong>{item.title}</strong>
                    <span className="one-sub">{item.venue}</span>
                    <span className="one-source">{item.tags}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

function MAIN({ id, title, venue, status, judge, cond, poster, lines = [] }: Props) {
  return (
    <button type="button" className="one-card" onClick={() => OPEN(id, judge, cond)}>
      <div className="one-poster">
        {poster ? <img src={poster} alt={title} loading="lazy" decoding="async" /> : <div className="poster-empty">포스터 없음</div>}
        <span className={`status-tag ${TAG[status]}`} style={TONE[status]}>{status}</span>
      </div>
      <strong>{title}</strong>
      <span className="one-sub">{venue}</span>
      <ExhibitKeywords id={id} />
      {lines.filter(Boolean).map((line, index) => (
        <span key={index} className={index === 0 ? 'one-meta' : 'one-source'}>{line}</span>
      ))}
    </button>
  )
}

export default MAIN