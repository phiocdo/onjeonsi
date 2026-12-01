import { useMemo, useRef, useState } from 'react'
import { displayVenueName, type CatalogEntry } from '../lib/catalog'
import { visitDateProblem } from '../lib/visitDate'
import './OneExhibit.css'
import './ExhibitPicker.css'

type Props = { catalog: CatalogEntry[]; value: string; date: string; today: string; onChange: (id: string) => void }

// 검색 문자열 정규화
function NORMAL(value: string) {
  return value.toLocaleLowerCase().replace(/\s+/g, '')
}

export default function MAIN({ catalog, value, date, today, onChange }: Props) {
  const [query, setQuery] = useState('')
  const [all, setAll] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const selected = catalog.find((c) => c.exhibition.id === value)
  const results = useMemo(() => catalog.filter((c) => (all || !visitDateProblem(date, c.exhibition, today)) && NORMAL(`${c.exhibition.title} ${displayVenueName(c)}`).includes(NORMAL(query))), [catalog, all, date, today, query])

  // 전시 선택 창 열기
  function OPEN() {
    setQuery('')
    setAll(false)
    dialog.current?.showModal()
  }

  // 전시 선택 및 창 닫기
  function PICK(id: string) {
    onChange(id)
    dialog.current?.close()
  }

  return (
    <div style={{ minWidth: 0 }}>
      <button type="button" className="picker-trigger" onClick={OPEN} title={selected?.exhibition.title}>
        <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{selected?.exhibition.title ?? '전시 찾아보기'}</span><span style={{ flexShrink: 0 }}>{selected ? '변경' : '검색'} ›</span>
      </button>
      <dialog ref={dialog} className="one-window picker-window" aria-label="전시 선택" onClick={(e) => { if (e.target === e.currentTarget) dialog.current?.close() }}>
        <div className="one-bar" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}><span className="one-bar-title">전시 선택</span><button type="button" className="one-close" aria-label="닫기" onClick={() => dialog.current?.close()}>✕</button></div>
        <div className="picker-tools">
          <input className="picker-search" autoFocus type="search" aria-label="전시 검색" placeholder="전시명 또는 장소 검색" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="picker-filter"><span className="one-source" aria-live="polite">{results.length}개 · {all ? '전체 전시' : `${date} 관람일 기준`}</span><label style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />전체 전시 보기</label></div>
        </div>
        <div className="one-body picker-body">
          <div className="picker-grid">
            {results.map((c) => <button key={c.exhibition.id} type="button" className="one-card picker-card" aria-pressed={c.exhibition.id === value} onClick={() => PICK(c.exhibition.id)}>
              <div className="one-poster" style={{ width: '100%' }}>{c.exhibition.imageUrl ? <img src={c.exhibition.imageUrl} alt="" loading="lazy" decoding="async" /> : <div className="poster-empty" style={{ height: '100%', display: 'grid', placeItems: 'center' }}>포스터 없음</div>}{c.exhibition.id === value && <span className="picker-selected">✓ 선택됨</span>}</div>
              <strong>{c.exhibition.title}</strong><span className="one-sub">{displayVenueName(c) || '장소 미상'}</span><span className="one-source">{c.exhibition.start} ~ {c.exhibition.end}</span>
            </button>)}
          </div>
          {!results.length && <p className="empty-result" style={{ textAlign: 'center', padding: '32px 0' }}>검색 결과가 없습니다. 날짜 또는 검색 조건을 변경하십시오.</p>}
        </div>
      </dialog>
    </div>
  )
}