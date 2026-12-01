import { useEffect, useId, useRef, useState } from 'react'
import type { RatingLevel } from '../lib/ratings'
import { memosFor, type VisitorMemo } from '../lib/visitorMemos'
import './VisitorMemos.css'

// 상세 창 맨 아래(비슷한 전시 위)의 '관람 메모' 구역.
// 지금 보여 주는 메모는 모두 시연용 예시 글(data/reviews/seed.json의 memo)이다. 실제 사용자 메모는 공유하지 않는다.
// - 상세 창 별점 요약이 예시 기록(level 'seed')일 때만 보인다. 서버 통계(실제 기록)가 쓰이면 구역 전체를 숨겨
//   실제 기록 위에 예시 메모가 섞이지 않게 한다.
// - 실제 사람의 글처럼 보이지 않도록 이름·닉네임·날짜·프로필·아바타·좋아요 같은 요소는 넣지 않는다.

const FIRST = 3

type Props = {
  exhibitionId: string
  // 상세 창 별점 요약의 level (getRatingSummary)
  level: RatingLevel | undefined
}

export default function VisitorMemos({ exhibitionId, level }: Props) {
  const [open, setOpen] = useState(false)
  const listId = useId()
  const memos = level === 'seed' ? memosFor(exhibitionId) : []
  if (!memos.length) return null

  const shown = open ? memos : memos.slice(0, FIRST)
  const rest = memos.length - FIRST

  return (
    <section className="info-block visitor-memos" aria-label="예시 관람 메모">
      <h3 className="visitor-memos-title">
        관람 메모 <span className="visitor-memos-example">예시</span>
      </h3>
      <p className="visitor-memos-note">팀이 시연을 위해 작성한 예시 글이며 실제 관람객 후기가 아닙니다.</p>
      <ul id={listId} className="visitor-memos-list">
        {shown.map((memo, index) => (
          <li key={index}>
            <MemoCard memo={memo} />
          </li>
        ))}
      </ul>
      {rest > 0 && (
        <button
          type="button"
          className="visitor-memos-more"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? '메모 접기' : `메모 더 보기 (${rest}개)`}
        </button>
      )}
    </section>
  )
}

// 메모 한 장. 본문이 3줄을 넘으면 말줄임하고 '전체 보기'로 펼친다
function MemoCard({ memo }: { memo: VisitorMemo }) {
  const textRef = useRef<HTMLParagraphElement>(null)
  const [overflow, setOverflow] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const textId = useId()

  // 3줄 제한(말줄임) 상태에서 글이 잘리는지 잰다. 창 너비가 바뀌면 다시 잰다
  useEffect(() => {
    const el = textRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (!el.classList.contains('clamped')) return
      setOverflow(el.scrollHeight > el.clientHeight + 1)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <article className="visitor-memo" aria-label={`예시 메모, 별점 ${memo.rating}점`}>
      <div className="visitor-memo-meta" aria-hidden="true">
        <span className="visitor-memo-badge">예시</span>
        <span className="visitor-memo-rating">★{memo.rating}</span>
      </div>
      {/* 잘린 본문을 눌러도 펼친다 (키보드·화면 낭독기는 아래 '전체 보기' 버튼) */}
      <p
        id={textId}
        ref={textRef}
        className={`visitor-memo-text${expanded ? '' : ' clamped'}${overflow && !expanded ? ' can-expand' : ''}`}
        onClick={overflow && !expanded ? () => setExpanded(true) : undefined}
      >
        {memo.text}
      </p>
      {(overflow || expanded) && (
        <button
          type="button"
          className="visitor-memo-toggle"
          aria-expanded={expanded}
          aria-controls={textId}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? '접기' : '전체 보기'}
        </button>
      )}
    </article>
  )
}
