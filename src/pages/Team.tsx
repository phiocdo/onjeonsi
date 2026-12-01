import './Team.css'

// 파일 원소 및 기능별 부분집합
const GROUPS = [
  { name: 'scripts/', desc: '수집 · 정제', items: ['fetch-exhibitions', 'fetch-holidays', 'fetch-kcisa-candidates', 'kcisa', 'exhibition-filter', 'exhibition-fee', 'exhibition-id', 'find-kakao-place-ids', 'kakao-place'] },
  { name: 'data/', desc: '전시 · 시설 원본', items: ['exhibitions/auto', 'exhibitions/manual', 'holidays/', 'venues/', 'venue-links', 'visitors/', 'reviews/'] },
  { name: 'engine/', desc: '운영 조건 계산', items: ['matchVenue', 'scheduleForDate', 'resolveSchedule', 'isOpen', 'judge', 'slots', 'time', 'constants', 'reasons', 'distance', 'sort', 'stats'] },
  { name: 'lib/', desc: '서비스 데이터 연결', items: ['manualExhibitions', 'catalog', 'parseHours', 'glance', 'listItems', 'detailDisplay', 'similar', 'kakaoMapLink', 'kakaoPlace', 'visitorPattern', 'archive', 'saved', 'ratings', 'recommend', 'seed', 'sharedRatings', 'shareSync', 'supabase', 'tags', 'userTags', 'visitDate'] },
  { name: 'pages/', desc: '사용자 화면', items: ['NearbyExhibitions', 'Hannune', 'Saved', 'Archive', 'Team'] },
  { name: 'components/', desc: '공통 UI', items: ['Layout', 'OneExhibit', 'SaveButton', 'SavedMenu', 'ExhibitKeywords', 'VisitorPattern', 'TagInput'] },
]

// 데이터 주요 경로
const FLOWS = [
  { label: '수집', steps: ['scripts/', 'data/', 'manualExhibitions', 'catalog'] },
  { label: '판정', steps: ['venues/ · holidays/', 'matchVenue · resolveSchedule', 'judge · slots', 'catalog'] },
  { label: '탐색', steps: ['catalog', 'glance · listItems', 'NearbyExhibitions · Hannune', 'OneExhibit'] },
  { label: '기록', steps: ['SaveButton · Archive', 'saved · archive', 'ratings · recommend', 'Saved · Archive'] },
  { label: '평가 공유', steps: ['archive', 'shareSync', 'supabase', 'sharedRatings', 'OneExhibit · Hannune'] },
  { label: '방문 참고', steps: ['visitors/', 'visitorPattern', 'VisitorPattern', 'OneExhibit'] },
]

// 디렉터리 집합
function SET({ group }: { group: typeof GROUPS[number] }) {
  return <section className="team-set"><header><strong>{group.name}</strong><small>{group.desc}</small></header><div className="team-elements">{group.items.map((item) => <span key={item}>{item}</span>)}</div></section>
}

// 데이터 및 기능 전달 경로
function FLOW({ flow }: { flow: typeof FLOWS[number] }) {
  return <div className="team-flow"><strong>{flow.label}</strong><div>{flow.steps.map((step, i) => <span className="team-step" key={step}>{i > 0 && <b aria-hidden="true">→</b>}{step}</span>)}</div></div>
}

// 저장소 전체
export default function MAIN() {
  return (
    <section className="team-diagram" aria-label="온전시 저장소 구조 및 데이터 흐름">
      <header className="team-head"><a href="https://github.com/phiocdo/onjeonsi">phiocdo / onjeonsi ↗</a><span>Repository architecture</span></header>
      <div className="team-infra">.github/workflows/ · deploy → scripts/ · validate-data → Vite · GitHub Pages</div>
      <div className="team-source">{GROUPS.slice(0, 2).map((group) => <SET key={group.name} group={group} />)}</div>
      <div className="team-arrow">↓ 수집 데이터 및 운영 조건 ↓</div>
      <section className="team-src"><header><strong>src/</strong><span>main → App → Layout</span></header><div className="team-core">{GROUPS.slice(2, 4).map((group) => <SET key={group.name} group={group} />)}</div><div className="team-arrow">↓ 판정 결과 · 전시 정보 · 개인 기록 ↓</div><div className="team-core">{GROUPS.slice(4).map((group) => <SET key={group.name} group={group} />)}</div><div className="team-support">types/ (index · records) · assets/ · 공통 스타일</div></section>
      <div className="team-flows" aria-label="주요 데이터 전달 경로">{FLOWS.map((flow) => <FLOW key={flow.label} flow={flow} />)}</div>
      <footer className="team-support">검증: validate-data · engine/lib/scripts 테스트 | 설정: package · tsconfig · vite.config · eslint.config | 문서: README</footer>
    </section>
  )
}