import { useState } from 'react'
import type { CatalogEntry } from '../lib/catalog'
import {
  hasData,
  peakHour,
  VISITOR_BANDS,
  VISITOR_FILE,
  VISITOR_LEVEL_LABEL,
  VISITOR_LEVEL_LIMITS,
  visitorLevel,
  visitorPlaceFor,
  WEEKDAY_ORDER,
  weekdayOf,
  type VisitorBand,
  type Weekday,
} from '../lib/visitorPattern'
import './VisitorPattern.css'

type Props = {
  entry: CatalogEntry
  /** 상세 창이 판정한 날짜 'YYYY-MM-DD'. 처음 보여 줄 요일이 된다 */
  date: string
}

const DAY: Record<Weekday, string> = { mon: '월', tue: '화', wed: '수', thu: '목', fri: '금', sat: '토', sun: '일' }
const FIRST = 8
const LAST = 22
const HOURS = Array.from({ length: LAST - FIRST + 1 }, (_, i) => FIRST + i)

// 그래프 좌표 (viewBox 단위, 화면 폭에 맞춰 비율대로 줄어든다)
const W = 300
const H = 130
const PAD_TOP = 16
const PAD_BOTTOM = 18
// 세로축 단계 라벨(두 글자, 9px) 자리. 막대 폭을 덜 뺏도록 라벨이 겨우 들어가는 만큼만
const PAD_LEFT = 20
const PLOT = H - PAD_TOP - PAD_BOTTOM
const SLOT = (W - PAD_LEFT) / HOURS.length
const GAP = 2
const BASE = PAD_TOP + PLOT

/** 상대값(0~100) → 세로 좌표 */
const yOf = (v: number) => BASE - (v / 100) * PLOT

// 단계 띠: 여유 0~40, 보통 40~70, 혼잡 70~100 (기준선은 VISITOR_LEVEL_LIMITS 만 쓴다)
const BAND_RANGE: Record<VisitorBand, [number, number]> = {
  calm: [0, VISITOR_LEVEL_LIMITS.normal],
  normal: [VISITOR_LEVEL_LIMITS.normal, VISITOR_LEVEL_LIMITS.busy],
  busy: [VISITOR_LEVEL_LIMITS.busy, 100],
}
const LIMIT_LINES = [VISITOR_LEVEL_LIMITS.normal, VISITOR_LEVEL_LIMITS.busy]

// 위쪽 모서리만 둥근 막대
function barPath(x: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h)
  const y = BASE - h
  return `M${x},${BASE}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${BASE}Z`
}

function VisitorPattern({ entry, date }: Props) {
  const base = `${entry.exhibition.id}|${date}`
  const [chosen, setChosen] = useState<{ base: string; day: Weekday } | null>(null)
  const place = visitorPlaceFor(entry)
  if (!place) return null

  // 다른 전시·날짜로 바뀌면 그 날짜의 요일로 돌아간다
  const day = chosen && chosen.base === base ? chosen.day : weekdayOf(date)
  const values = place.days[day]
  const peak = peakHour(values)
  const peakLevel = peak === null ? 'none' : visitorLevel(values[peak] ?? 0)
  const summary =
    peak === null || peakLevel === 'none'
      ? null
      : `${DAY[day]}요일 가장 붐비는 시간 ${peak}시 · ${VISITOR_LEVEL_LABEL[peakLevel]}`

  return (
    <section className="info-block visitor-pattern" aria-label="시간별 방문자(참고용)">
      <h3>시간별 방문자 <span className="visitor-note">참고용</span></h3>

      <div className="visitor-tabs" role="tablist" aria-label="요일">
        {WEEKDAY_ORDER.map((d) => (
          <button
            key={d}
            type="button"
            role="tab"
            aria-selected={d === day}
            className={d === day ? 'visitor-tab active' : 'visitor-tab'}
            onClick={() => setChosen({ base, day: d })}
          >
            {DAY[d]}
          </button>
        ))}
      </div>

      {!hasData(values) || peak === null || summary === null ? (
        <p className="visitor-empty">이 요일은 방문자 데이터가 없습니다(휴관일일 수 있어요)</p>
      ) : (
        <>
          <p className="visitor-summary">{summary}</p>
          <svg className="visitor-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary}>
            {/* 단계 띠(아주 옅게)와 세로축 라벨 */}
            {VISITOR_BANDS.map((band) => {
              const [lo, hi] = BAND_RANGE[band]
              return (
                <g key={band}>
                  <rect className={`visitor-band ${band}`} x={PAD_LEFT} y={yOf(hi)} width={W - PAD_LEFT} height={yOf(lo) - yOf(hi)} />
                  <text className="visitor-band-label" x={PAD_LEFT - 3} y={(yOf(lo) + yOf(hi)) / 2} textAnchor="end" dominantBaseline="middle">
                    {VISITOR_LEVEL_LABEL[band]}
                  </text>
                </g>
              )
            })}
            {LIMIT_LINES.map((limit) => (
              <line key={limit} className="visitor-limit" x1={PAD_LEFT} x2={W} y1={yOf(limit)} y2={yOf(limit)} />
            ))}
            <line className="visitor-axis" x1={PAD_LEFT} x2={W} y1={BASE} y2={BASE} />
            {HOURS.map((h, i) => {
              const v = values[h] ?? 0
              const level = visitorLevel(v)
              const label = level === 'none' ? `${h}시 데이터 없음` : `${h}시 · ${VISITOR_LEVEL_LABEL[level]}`
              const x = PAD_LEFT + i * SLOT + GAP / 2
              const w = SLOT - GAP
              return (
                <g key={h}>
                  {/* 막대가 낮아도 시각 칸 전체에서 단계를 볼 수 있게 투명한 영역을 깐다 */}
                  <rect className="visitor-hit" x={PAD_LEFT + i * SLOT} y={PAD_TOP} width={SLOT} height={PLOT}>
                    <title>{label}</title>
                  </rect>
                  {level !== 'none' && (
                    <path className={`visitor-bar ${level}`} d={barPath(x, w, (v / 100) * PLOT)}>
                      <title>{label}</title>
                    </path>
                  )}
                  {h === peak && (
                    <text className="visitor-peak-label" x={x + w / 2} y={yOf(v) - 4} textAnchor="middle">최고</text>
                  )}
                  {h % 2 === 0 && (
                    <text className="visitor-tick" x={x + w / 2} y={H - 4} textAnchor="middle">{h}</text>
                  )}
                </g>
              )
            })}
          </svg>
          <ul className="visitor-legend" aria-label="단계 범례">
            {VISITOR_BANDS.map((band) => (
              <li key={band}>
                <span className={`visitor-chip ${band}`} aria-hidden="true" />
                {VISITOR_LEVEL_LABEL[band]}
              </li>
            ))}
          </ul>
        </>
      )}

      <p className="visitor-source">
        출처: 카카오맵 「시간별 방문자 데이터」({VISITOR_FILE.kakaoUpdated} 업데이트)를 옮긴 근사값 · {place.kakaoName} 기준 · 장소 안에서의 상대 비교용 참고 정보이며 관람 가능 판정에는 쓰지 않습니다. 여유·보통·혼잡은 이 장소에서 한 주 중 가장 붐비는 시간을 기준으로 나눈 상대 구분이라 다른 장소와 비교할 수 없어요.
      </p>
    </section>
  )
}

export default VisitorPattern
