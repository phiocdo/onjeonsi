import { useMemo, useSyncExternalStore } from 'react'
import { getCatalog, type CatalogEntry } from '../lib/catalog'
import { SEED_EXAMPLE_TAGS } from '../lib/seed'
import { getCachedStats, subscribeStats } from '../lib/sharedRatings'
import { tagsOf } from '../lib/tags'
import { pickKeywords } from '../lib/userTags'

// 전시 하나의 키워드 (최대 4개). 다른 관람자들이 단 태그(서버 get_tag_stats, 2명 이상)를 먼저 '#태그'로,
// 서버 태그가 하나도 없을 때만 시연용 예시 기록(data/reviews/seed.json)의 태그를 점선 칩 '#태그'로,
// 모자라면 #71 주제 태그(제목·장소로 자동 분류)를 회색으로 채운다. 고르는 규칙은 src/lib/userTags.ts의 pickKeywords.
// 예시 태그는 실제 사용자 기록이 아니므로 "명이 단 태그" 문구를 쓰지 않고 예시 데이터라고 밝힌다.
// 서버 태그 통계가 없거나 실패하면 예시·주제 태그만 보이고, 모두 없으면 아무것도 그리지 않는다

let BY_ID: Map<string, CatalogEntry> | null = null

// 전시 id → 카탈로그 항목 (카드마다 목록을 다시 훑지 않게 한 번만 만든다)
function ENTRY(id: string): CatalogEntry | undefined {
  BY_ID ??= new Map(getCatalog().map((c) => [c.exhibition.id, c]))
  return BY_ID.get(id)
}

export default function ExhibitKeywords({ id }: { id: string }) {
  const stats = useSyncExternalStore(subscribeStats, getCachedStats)
  const topics = useMemo(() => {
    const entry = ENTRY(id)
    return entry ? tagsOf(entry) : []
  }, [id])
  const items = pickKeywords(stats.tags.get(id), topics, undefined, SEED_EXAMPLE_TAGS.get(id))
  if (!items.length) return null

  // 예시 칩은 마우스 없이도(휴대폰·발표 화면) 실제 태그와 구분되게, 앞에 "예시" 글자를 한 번 붙여 한 묶음으로 그린다.
  // pickKeywords는 사용자 태그가 있으면 예시를 넣지 않으므로 예시 칩은 늘 앞쪽에 이어서 나온다
  const examples = items.filter((k) => k.kind === 'example')
  const others = items.filter((k) => k.kind !== 'example')

  return (
    <span className="one-keywords" aria-label="키워드">
      {examples.length > 0 && (
        <span className="one-keyword-group example" role="group" aria-label="예시 태그">
          <span className="one-keyword-label" aria-hidden="true">예시</span>
          {examples.map((k) => (
            <span key={`e:${k.tag}`} className="one-keyword example" title="예시 기록의 태그 (시연용 예시 데이터)">#{k.tag}</span>
          ))}
        </span>
      )}
      {others.map((k) =>
        k.kind === 'user' ? (
          <span key={`u:${k.tag}`} className="one-keyword user" title={`${k.users}명이 단 태그`}>#{k.tag}</span>
        ) : (
          <span key={`t:${k.tag}`} className="one-keyword topic" title="전시 주제 (제목·장소로 자동 분류)">{k.tag}</span>
        ),
      )}
    </span>
  )
}
