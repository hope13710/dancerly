# dancerly 디자인 시스템 정비 계획 (초안)

> 상태: **승인됨 (2027-01-01).** 결정: 입력창은 안 B, 재생 버튼 56px, 카드 hover 뜨는 효과 제거. 진행 상황은 맨 아래 "진행 기록".
> 근거: `app/tokens.css` 216줄 전부, `app/app.css` 11,567줄 정적 분석, `tools/check-tokens.js`와 기준값, `docs/05-ux-ui-design.md`, 스타일가이드 페이지 `/app/_ui`, 레퍼런스 캡처 9장.

---

## 0. 한 줄 요약

dancerly는 **토큰 설계는 이미 글로벌 수준**이다. 3계층(primitive, semantic, scale)과 관계 기반 간격(`--gap-*`, `--pad-*`)이 있고, 작은 요소를 다섯 종류(action, choice, status, reference, category)로 나누는 규칙도 있다.
문제는 **화면이 그 토큰을 거의 안 쓴다**는 점이다.

- semantic 토큰 사용은 약 30회다. 대신 옛 별칭(`--muted`, `--line`, `--accent` 등)을 약 700회, primitive(`--color-neutral-500` 등)를 534회 쓴다.
- **어두운 stage(연습·리뷰·포메이션 화면)에는 semantic 토큰 자체가 없다.** 그래서 화면마다 어두운 버튼·입력·세그먼트를 따로 만든다.

따라서 이번 작업은 "새 디자인"이 아니라 **있는 규칙을 코드에 실제로 적용하고, 어두운 화면용 역할 토큰을 채우는 일**이다. 겉모습은 대부분 그대로 두고, 접근성 미달과 불일치만 고친다.

---

## 1. 현재 상태 진단

### 1-1. 토큰 목록 (`app/tokens.css`)

| 분류 | 있는 것 | 평가 |
|---|---|---|
| Primitive 색 | neutral 0–950 (17단계), slate 6단계, violet 50–800 (11단계), green·amber·orange·red·blue 일부 | 충분하다. violet 150/250/275처럼 거의 같은 색이 여럿 있다. |
| Semantic 색 | bg, surface, surface-sunken, text, text-muted, text-on-accent, border, accent(+strong, soft), success·warning·danger(fg, bg), note 상태 3종, hover, press, 카테고리 6색, focus-ring, stage 3색 | 라이트 화면은 거의 다 갖췄다. **stage(다크)는 배경 3단계뿐이고 텍스트·보더·hover가 없다.** |
| 타이포 | 11 · 12 · 13 · 14 · 16 · 20 · 24 · 32, 굵기 4단계, 자간 3종, 행간 2종 | 좋다. 행간이 2종뿐이라 화면에서 1.3–1.6 사이 값 8종이 쓰인다. |
| 간격 | 2–80 (4px 단위, 6은 예외), 관계 토큰 `--gap-*`, `--pad-*`, `--page-gutter`, 폰 보정 | **매우 좋다.** 간격 raw px는 3개뿐이다. |
| 라운드 | xs 4 · sm 6 · md 8 · lg 12 · xl 16 · full | 좋다. raw 8곳(3, 5, 15px 등). |
| 컨트롤 높이 | sm 32 · md 40 · lg 44 · item 36 | 좋다. 아이콘 버튼은 34px로 어디에도 속하지 않는다. |
| 그림자 | shadow-1·2·3 + 별칭 `--shadow`(4번째 값) | raw box-shadow 57곳. |
| 모션 | fast 120ms · base 200ms · ease 하나 | 토큰 사용 18회, raw 0.15s/0.25s/0.12s/0.18s 약 28회, `ease`/`ease-out` 키워드 41회. |
| 레이어 | sticky 5 · bar 60 · menu 80 · dialog 100 · toast 120 · lightbox 200 | raw z-index 40, 60, 80이 남아 있다. |

**자동 검사:** `check-tokens`는 raw 값이 기준값보다 늘어나는 것만 막는다. 현재 기준값은 hex 75, rgba 161, font-size 13, radius 8, shadow 57, spacing 3, `!important` 20이다. 옛 별칭과 primitive를 직접 쓰는 것은 세지 않는다.

### 1-2. 컴포넌트 목록

| 종류 | 기본 클래스 | 변형·파생 (불일치 포함) |
|---|---|---|
| 버튼 | `.btn` (primary, ghost, ghost-border, danger, danger-outline, small, wide, icon, big, google, on) | `.icon-btn`, `.link-btn`, `.text-btn`, `.toggle-btn`에 더해 화면 전용 버튼 12종 이상: `cat-btn`, `tap-btn`, `ask-btn`, `theater-btn`, `draw-btn`, `full-btn`, `more-btn`, `note-more-btn`, `chip-btn`, `search-btn` 등 |
| 입력 | `.field input/select/textarea` (토큰 레이어에서 통일) | `composer-field`, `doc-title-input`, `palette-input`, `people-search`, `side-search`, `known-search`, `bpm-field`, `.fm-side input` (다크 전용으로 다시 정의) |
| 카드·패널 | `.card`, `.panel`, `.dialog-card` | `recap-card`, `welcome-card`, `auth-card`, `me-card`, `template-card`, `busy-card`, `fm-card`, `sk-card`, `palette-card`, `qr-full-card` 등 39개 클래스 |
| 모달 | `<dialog class="dialog">` + `.dialog-card`, 폰에서는 `.sheet` (핸들 있음) | `help-dialog`, `invite-dialog`, `install-sheet`, `notes-sheet`, `lightbox` |
| 탭 | `.tabs` (밑줄), `.seg` (세그먼트), `.seg.dark` | `project-tabs`, `take-tabs`, `pv-tabs`, `sk-tabs`, `fm-side-tabs`, `pv-seg`, `ce-seg`, `fm-view-seg`: 세그먼트 구현이 5개 |
| 토스트·배너 | `.toast` (+ 실행 취소 `.toast-action`), `.banner.ok/.warn` | `.banner`가 두 곳에서 다른 값으로 정의됨 |
| 빈 화면 | `.empty` (+ `.empty-actions`) | `notes-empty`, `sec-empty`, `side-empty`, `panel-empty`, `palette-empty`, `preview-empty`, `known-empty`, `ref-menu-empty` 등 14종 |
| 칩·배지 | choice `.chip`, `.pick-chip`, `.chip-btn` / status `.pill`, `.tag`, `.share-kind` / count `.badge` / reference `.goal-chip`, `.mention` | 파생 클래스 40개 이상: `nf-pill`, `loop-chip`, `time-chip`, `cat-chip`, `sketch-chip`, `fm-note-tag` 등 |
| 메뉴 | `.drop-menu`, `.account-menu`, `.tabs-more-menu`, `.ref-menu`, `.chip-pop`, `.mention-menu` (토큰 레이어에서 껍데기 통일) | `speed-menu`, `nf-menu` |
| 리스트 행 | `.row`, `.video-row` | `nf-row`(5번 정의), `note-list`(5번), `people-table` |
| 로딩 | skeleton 8곳, `.spinner` 2곳, `aria-busy` 2곳 | 대부분 버튼 글자를 "Saving…"처럼 바꾸는 방식이다. **정해진 로딩 규칙이 없다.** |

### 1-3. 일관성이 깨진 곳 (파일·화면 기준)

**A. 구조 문제 (가장 큼)**

1. **같은 선택자를 여러 번 정의:** 221개. 예를 들어 `.review-layout` 5회, `.nf-row` 5회, `.note-list` 5회, `.btn`·`.btn.small`·`.dialog-card`·`.dialog-actions`·`.page-head h1` 각 3회.
   - `app.css` 11037–11222줄의 "design tokens" 레이어가 앞쪽 규칙을 덮어쓰는 구조다. 실제 적용값을 알려면 두세 곳을 봐야 한다.
2. **옛 별칭 사용:** `--muted` 155회, `--line` 119회, `--accent` 115회, `--surface` 49회, `--ink` 47회 등. 색을 역할 단위로 바꿀 수 없다.
3. **다크 stage용 semantic 토큰이 없다.** `tokens.css` 머리 주석은 ".stage tokens below"라고 하지만 실제 블록이 없다. 그 결과:
   - 흰색 투명도 18종을 쓴다(0.02–0.94). `color-mix(neutral-0 N%)`도 11종이다.
   - 다크 버튼·토글을 화면마다 다시 만든다: `.controls > button`, `.guest-tools .toggle-btn`, `.seg.dark`, `.fm-side input/select`, `.fm-align-actions .btn`.
   - 이번 포메이션 작업에서 "Find it in Practice" 버튼이 다크 패널 위에 흰색으로 나온 것도 이 때문이다.

**B. 시각 불일치**

| 항목 | 현재 | 위치 |
|---|---|---|
| 비활성 투명도 | 0.35 / 0.4 / 0.45 / 0.5 / 0.55 (5종) | `.btn:disabled` 0.55로 정의된 뒤 토큰 레이어에서 0.5로 덮어씀, 그 밖에 여러 곳 |
| 아이콘 버튼 크기 | 34px (기본), 30px (피드백), 36px (인박스), 40px (People), 44px (터치) | `.icon-btn` 1589줄, 10239줄, 10800줄, 10818줄 |
| 포커스 표시 | 전역 `:focus-visible` 아웃라인 + 입력창 `box-shadow` 링 (투명도 0.18 / 0.25 / 0.35 세 가지) | `.field input:focus`, `.copy-row`, 토큰 레이어 |
| 트랜지션 | 토큰 18회, `0.15s ease` 15회, `0.25s` 7회, `0.12s`, `0.18s` | `.card`, 곳곳 |
| 카드 hover | 위로 2px 뜨고 그림자 `--shadow` (토큰에 없는 4번째 그림자) | `.card:hover` |
| 폰트 크기 | 8 / 9 / 10px 13곳 (스케일에 없음) | 알림 배지 숫자, 아바타 이니셜, 미니 라벨 |
| 굵기 | 800 5곳 (스케일에 없음) | — |
| 행간 | 1.3 / 1.35 / 1.4 / 1.45 / 1.5 / 1.55 / 1.6 | — |
| 에러 토스트 | `#7c2d12` 하드코딩 → 토큰 레이어에서 `--color-danger-strong`으로 덮어씀 | `.toast[data-kind=error]` |
| 세그먼트 컨트롤 | 5가지 구현 | Practice, Review, Formations, Pages, Sketch |
| 빈 화면 | `.empty` 외 13가지 변형 | 패널·사이드·메뉴 안 빈 상태마다 제각각 |

**C. 접근성 미달 (실제 측정값)**

| 조합 | 대비 | 기준 | 판정 |
|---|---|---|---|
| warning 글자 on warning 배경 (`.pill.warn`) | 3.59 | 4.5 | **미달** |
| accent 글자 on accent-soft | 4.46 | 4.5 | **근소 미달** (chip "on"은 accent-strong을 써서 통과) |
| neutral-400 (힌트·placeholder) on 흰색 | 3.11 | 4.5 | **미달** |
| 카테고리 노랑 on 흰색 / 청록 on 흰색 | 1.97 / 2.55 | 3 (점·아이콘) | 글자로 쓰면 **미달** |
| 보더 neutral-100 on 흰색 | 1.25 | 3 (입력창 경계가 유일한 단서일 때) | **미달**: 입력창 테두리 |
| stage: neutral-500 on stage-bg | 3.71 | 4.5 | **미달** |
| stage: accent 포커스 링 on stage-bg | 3.48 | 3 | 통과하지만 어두운 연습실에서는 약함 |
| muted on bg / 흰색 on accent / danger / success | 4.67 / 5.15 / 4.8 / 4.2 | — | success 배지만 근소 미달 |

- **터치 영역:** 폰(`pointer: coarse`)에서 `.icon-btn`은 44px로 보정된다. `.btn.small`(32), `.nf-pill`(32), `cat-btn`(32), 노트 액션 `.mini`(32)는 44px 미만이다.

**D. 잘하고 있어서 건드리지 않을 것**

- 간격 체계와 관계 토큰(raw 간격 3개뿐), 폰에서 여백을 줄이는 규칙
- 작은 요소 다섯 종류 규칙, 메뉴·다이얼로그 껍데기 통일, 폰 바텀시트 + 핸들
- 페이지 제목 위계 4단계, 폰에서 읽는 글 16px, 입력창 16px(iOS 확대 방지)
- 키보드 포커스 전역 규칙, `prefers-reduced-motion`
- 토스트 실행 취소, 스타일가이드 페이지 `/app/_ui`, `check-tokens` 래칫 방식

---

## 2. 레퍼런스 분석

### 2-1. 캡처별로 잘 된 점

**① Linear: 다크 인박스 (원근 캡처)**
- 위계를 색이 아니라 **텍스트 밝기 3단계**로 나눈다(제목 / 메타 "nan mentioned you" / 날짜).
- 상태는 행 오른쪽 끝의 **작은 아이콘 하나**로만 보여준다. 색 면적이 작다.
- 선택한 행은 배경을 한 단계만 밝게 한다. 보더나 그림자를 쓰지 않는다.
- 읽지 않음은 제목 앞 작은 점 하나다. 라운드는 작고(6–8) 면 구분은 밝기 차이로만 한다.

**② Linear: 앱 전체 (보라 테마)**
- 3단 구조(리스트 / 본문 / 속성). 속성 패널은 **라벨–값 2열**로 정렬이 완벽하다.
- 툴바 버튼은 28px쯤으로 작고 아이콘과 글자가 같이 있다(Filter, Display, Snooze).
- 브레드크럼 + `5 / 13` 위치 표시. 목록 행은 2줄(제목 / 메타 + 시간)이고 높이가 모두 같다.
- 선택 행은 왼쪽에 accent 막대가 있다. 본문 13–14px이고 제목만 크다(Update copy).

**③ Stripe: 고객 상세**
- 흰 배경에 accent(파랑)는 **링크·주요 버튼·현재 탭에만** 쓴다. 전체 면적의 5% 미만이다.
- **섹션 제목 왼쪽, 텍스트 액션 오른쪽**(Create, View all, Edit) 패턴이 모든 섹션에서 똑같다.
- 섹션 구분은 상자가 아니라 **1px 가로선**이다.
- 상태 배지(Succeeded, Active, Default)는 작은 라운드에 옅은 배경과 진한 글자다.
- 표 머리글은 작은 대문자이고, 숫자 열은 정렬된다. 행마다 `⋯` 메뉴 하나, 편집 도구는 묶음 아이콘 버튼이다.

**④ 수익 화면 (모바일 핀테크)**
- 필터는 **알약형 세그먼트**: 선택은 accent로 채우고, 나머지는 회색 옅은 배경이다.
- 핵심 숫자 하나만 크게(28px 굵게) 보여주고, 변화율은 작은 초록 글자다.
- 리스트 행: 원형 아이콘 + 제목 / 날짜 + 오른쪽 금액 + 상태 체크. 여백이 넉넉하고 구분선은 행 사이에만 있다.

**⑤ Stripe: 대시보드**
- 숫자가 주인공이다. 비교값은 회색, 변화율은 작은 색 배지(+4.6% 초록, −1.9% 주황)다.
- 카드를 상자가 아니라 **세로 구분선으로 나눈 한 판**으로 보여준다.
- 보조 버튼(Pay out funds, Edit charts)은 작은 흰 바탕에 얇은 테두리다.

**⑥ Spotify: 데스크톱**
- 다크 면을 **밝기 단계로 구분**한다(배경 / 패널 / 카드 / hover).
- 밝은 accent(초록)는 재생 버튼·현재 곡·토글에만 쓴다.
- 화면 아래에 항상 재생바가 있다. 필터는 알약 칩이고, 섹션 제목 오른쪽에 "Show all"이 있다.

**⑦ Spotify: 모바일 여러 장**
- 주요 동작(재생)은 **크고 둥글고 엄지가 닿는 위치**에 있다.
- 바텀시트: 핸들, 동그란 아이콘, 제목, 한 줄 설명의 행 목록. 한 손으로 고르기 쉽다.
- 확인 메시지는 "Song hidden in this playlist" + **Undo**. 묻지 않고 실행한 뒤 되돌리게 한다.
- 큐 하단 큰 타일(Shuffle, Smart, Repeat, Timer)은 아이콘과 라벨이 한 칸이다. "Beta" 같은 상태 배지는 아주 작다.

**⑧ Sendbird: 데스크톱 + 모바일 (보라 브랜드)**
- dancerly와 같은 보라 계열이다. 선택된 대화는 **보라 옅은 배경**이다.
- 읽지 않은 수는 작은 숫자 배지, 상태는 색 글자 라벨(ACTIVE, IDLE, IN PROGRESS)이다.
- 모바일 헤더는 뒤로가기 / 제목 / 액션의 표준 44pt 구조다. 타임스탬프는 작은 회색 글씨다.

**⑨ Notion: 홈**
- 색이 거의 없는 **따뜻한 무채색**이다. 사이드바 섹션 라벨은 작은 대문자에 자간을 넓힌다(WORKSPACE).
- 본문 제목은 아주 크고 굵고, 나머지는 조용하다. hover는 옅은 회색 배경뿐이다.
- 링크는 밑줄로 구분한다.

### 2-2. 여러 레퍼런스에 공통된 규칙

1. **accent는 하나, 면적은 작게.** 주요 동작·선택·링크·진행 상태에만 쓴다. (Linear, Stripe, Spotify, Sendbird)
2. **위계는 텍스트 밝기 3단계와 크기로.** 색이나 상자로 나누지 않는다. (Linear, Stripe, Notion)
3. **면 구분은 1px 선이나 배경 밝기 한 단계.** 그림자는 떠 있는 것(메뉴·시트·토스트)에만 쓴다. (모두)
4. **선택 상태 = 옅은 accent 배경**(+ 가끔 왼쪽 막대). 테두리만 바꾸지 않는다. (Linear, Sendbird, Spotify)
5. **리스트 행 해부도가 하나**: 앞(아이콘·아바타) / 제목 + 메타 / 뒤(값·상태·⋯). 행 높이가 같다. (모두)
6. **섹션 머리 패턴**: 왼쪽 제목, 오른쪽 텍스트 액션. (Stripe, Spotify)
7. **상태 배지는 작고 옅은 배경 + 진한 글자**, 누를 수 없다. (Stripe, Sendbird, Spotify Beta)
8. **숫자·시간은 고정폭 숫자**(tabular), 오른쪽 정렬. (Stripe, 핀테크)
9. **모바일: 주요 동작은 아래쪽 엄지 영역**, 선택지는 바텀시트, 확인 대신 실행 후 Undo. (Spotify, Sendbird)
10. **모션은 거의 안 보일 만큼 짧게**(100–200ms). 화면 전체가 튀지 않는다. (모두)

---

## 3. dancerly에 맞게 취사선택

판단 기준은 **댄서가 연습실에서 폰을 쓰는 상황**이다.
- 폰은 거울 앞 바닥이나 스탠드에 있어 1–2m 거리에서 본다.
- 손에 땀이 나 있고, 한 손으로 조작한다.
- 연습실은 어둡고 거울 반사가 있다.
- 영상 위에 컨트롤이 겹친다.

데스크톱(코치가 노트를 쓰는 화면)은 Linear·Stripe 밀도를 써도 된다.

### 따를 것

| 규칙 | 이유 |
|---|---|
| accent 하나, 작은 면적 (공통 1) | 이미 violet 하나다. 지금은 hover 테두리·칩·배지·링크에 violet이 섞여 면적이 크다. 줄이면 "지금 눌러야 할 것"이 더 잘 보인다. |
| 텍스트 3단계 (text / secondary / muted) (공통 2) | 지금은 text와 muted 2단계라 중간 정보를 굵기로 억지 구분한다. 새 토큰 하나로 해결된다. |
| 선 또는 밝기 한 단계로 면 구분, 그림자는 떠 있는 것만 (공통 3) | 카드 hover에서 뜨는 효과와 4번째 그림자를 없애고 한 규칙으로 묶는다. |
| 리스트 행 해부도 하나 (공통 5) | `row`, `video-row`, `nf-row`, `note-list`, `people-table`이 같은 모양인데 다섯 번 구현되어 있다. |
| 섹션 머리 패턴 (공통 6) | `.panel-head`가 이미 비슷하다. 규칙으로 못 박는다. |
| 상태 배지 규칙 (공통 7) | 이미 있다(`.pill`). 대비만 고친다. |
| tabular 숫자 (공통 8) | 카운트(2·5), 시간(00:12.3), BPM이 흔들리지 않아야 한다. 일부만 적용되어 있다. |
| 실행 후 Undo (공통 9) | 토스트 실행 취소가 이미 있다. 삭제·제거 흐름에 일관되게 쓴다. |

### 변형해서 따를 것

| 레퍼런스 규칙 | dancerly 변형 | 이유 |
|---|---|---|
| Linear의 작은 툴바 버튼(28px)과 촘촘한 행(32px) | **마우스(`pointer: fine`)에서만.** 터치에서는 항상 44px. | 데스크톱 코치 화면은 밀도가 이득이다. 땀 난 손가락에는 손해다. |
| Spotify의 크고 둥근 재생 버튼 | 연습·리뷰의 재생 버튼만 56px 원형, 엄지 영역(하단)에 둔다. 나머지 영상 위 컨트롤은 44px. | 연습 중 가장 자주 누르는 것이 재생/정지·구간 반복이다. |
| Spotify의 밝기 단계 다크 면 | stage 면을 4단계(bg / surface / raised / overlay)로 정식 토큰화한다. 그림자 대신 위쪽 1px 밝은 선. | 어두운 화면에서 그림자는 안 보인다. |
| Linear 선택 행의 왼쪽 accent 막대 | 현재 재생 중인 구간·노트에만 쓴다. | "지금 여기"를 거리에서 알아봐야 한다. |
| 알약형 세그먼트 (핀테크) | `.seg` 하나로 통일한다. 선택은 흰 면(라이트) 또는 raised 면(다크). **accent로 채우지 않는다.** | 세그먼트 5개 구현을 하나로 줄인다. violet 채움은 주요 버튼과 겹친다. |
| Notion·Stripe 작은 대문자 라벨 | 사이드바 그룹 라벨과 표 머리글에만 쓴다. | 이미 `--tracking-label`이 있다. 남용하면 딱딱해진다. |
| Sendbird 색 글자 상태 라벨 (ACTIVE) | 쓰지 않고 기존 `.pill` 배지로 표현한다. | 다섯 종류 규칙에서 status는 배지 하나다. |

### 따르지 않을 것

| 레퍼런스 요소 | 이유 |
|---|---|
| Linear의 아주 낮은 대비 회색 글자 | 어두운 연습실에서 1–2m 거리면 안 읽힌다. stage 글자는 4.5:1 이상을 지킨다. |
| 영상 위 11–12px 작은 글자 | 같은 이유다. 영상 위 컨트롤 글자는 최소 13px, 숫자(시간·카운트)는 16px 이상. |
| Linear 사용자 테마 (보라 전체 테마) | 브랜드 톤 유지 조건이다. 다크/라이트 두 면으로 충분하다. |
| Sendbird 상단 보라 꽉 찬 헤더 | violet 면적이 너무 크다. |
| Spotify 이미지 위주 큰 카드 | 사용자 영상 썸네일이 주인공이다. 장식 이미지 카드는 맞지 않다. |
| Notion 이모지를 아이콘 체계로 쓰기 | 이미 일관된 선 아이콘 세트(`icons.js`, stroke 1.8)가 있다. |
| 원근·3D 목업 연출 | 마케팅용이지 제품 UI 규칙이 아니다. |

---

## 4. 새 디자인 시스템 초안

### 4-1. 원칙 (4개)

1. **거리에서 읽힌다.** 연습 화면의 모든 글자·버튼은 1–2m 떨어진 폰에서도 읽히고 눌려야 한다. 대비 4.5:1, 터치 44px, 영상 위 숫자 16px 이상.
2. **violet은 "지금 할 일"에만.** 주요 동작·선택·진행·링크에만 쓰고, 나머지는 무채색으로 위계를 만든다.
3. **한 컴포넌트, 두 면.** 버튼·입력·탭은 라이트 앱과 다크 stage에서 같은 코드이고, 색 토큰만 바뀐다. 화면 전용 다크 변형을 만들지 않는다.
4. **조용한 기본, 분명한 상태.** 기본 모습은 선 한 줄과 밝기 한 단계로 조용하게. hover, pressed, focus, disabled, loading, error는 모든 컴포넌트에서 같은 방식으로 분명하게.

### 4-2. 토큰

> 원칙: **새 값을 만들지 않고 기존 primitive에 역할 이름을 붙인다.** 새 primitive는 꼭 필요한 곳에만 추가한다(★ 표시).

#### 색: 역할별 semantic 토큰

| 역할 | 토큰 | 라이트 값 | stage(다크) 값 | 비고 |
|---|---|---|---|---|
| 배경 | `--color-bg` | neutral-25 | neutral-900 | 기존 |
| 면 | `--color-surface` | neutral-0 | neutral-850 | 기존 |
| 올라온 면 | `--color-surface-raised` 신규 | neutral-0 + shadow-1 | neutral-800 | stage-raised를 일반화 |
| 꺼진 면 | `--color-surface-sunken` | neutral-50 | neutral-950 | 기존 |
| 가림막 | `--color-scrim` 신규 | black 40% | black 60% | 다이얼로그·시트 뒤 |
| 글자 1 | `--color-text` | neutral-900 | neutral-0 | 기존 |
| 글자 2 | `--color-text-secondary` 신규 | neutral-600 | slate-100 | 메타, 보조 |
| 글자 3 | `--color-text-muted` | neutral-500 (4.67) | slate-300 (6.17) | 기존, 최소 4.5 |
| 힌트·placeholder | `--color-text-placeholder` 신규 | neutral-500 | slate-300 | 지금 neutral-400은 3.11로 미달 |
| 비활성 글자 | `--color-text-disabled` 신규 | neutral-300 | slate-600 | WCAG 예외, 투명도 대신 사용 |
| 선 | `--color-border` | neutral-100 | white 10% | 기존 |
| 강한 선 | `--color-border-strong` 신규 | neutral-200 (hover) / ★입력 경계 3:1 색 | white 18% | 입력창 테두리, 아래 "결정 필요" 참고 |
| hover | `--color-hover` | neutral-75 | white 6% | 기존 |
| pressed | `--color-press` | neutral-100 | white 10% | 기존 |
| 선택됨 | `--color-selected` 신규 | violet-50 | violet-400 18% | 선택 행, 켜진 칩 |
| accent | `--color-accent` | violet-500 | violet-400 | 다크는 한 단계 밝게 |
| accent hover | `--color-accent-hover` 신규 | violet-600 | violet-300 | |
| accent pressed | `--color-accent-pressed` 신규 | violet-800 | violet-500 | 지금 토큰 레이어에 하드코딩됨 |
| accent 위 글자 | `--color-text-on-accent` | neutral-0 | neutral-0 | 기존 |
| accent 옅은 배경 | `--color-accent-soft` | violet-50 | violet-400 18% | 기존 |
| accent 옅은 배경 위 글자 | `--color-accent-text` 신규 | violet-600 | violet-200 | accent-500은 4.46으로 미달 |
| 링크 | `--color-link` 신규 | violet-500 | violet-300 | |
| 포커스 | `--color-focus` 신규, `--focus-ring` | violet-500 | violet-300 | stage에서 더 밝게 |
| 성공 / 주의 / 위험 / 정보 | `--color-{success, warning, danger, info}-{fg, bg, border, text}` | fg는 아이콘·점, **text는 글자** | 각 다크 값 | warning 글자는 `--color-warning-text`(#6b4a12) 사용. 지금 fg를 글자로 써서 3.59로 미달 |
| 노트 상태 | `--color-note-*` | 기존 | 기존 | 유지 |
| 카테고리 | `--color-cat-*` | 기존 | 기존 | **점·아이콘 전용.** 글자로 쓸 때는 `--color-text` |

**stage 적용 방식:** `.stage` 또는 `[data-surface="stage"]` 안에서 위 semantic 토큰을 다크 값으로 **다시 매핑**한다. 컴포넌트는 semantic 토큰만 쓰므로 어두운 화면에서도 코드 수정 없이 맞는 색이 나온다.

**결정 필요 (입력창 테두리):** WCAG 1.4.11은 테두리가 입력창을 알아보는 유일한 단서일 때 3:1을 요구한다. 지금 neutral-100은 1.25다.
- 안 A: 입력창 테두리만 neutral-400(3.1:1)으로 진하게. 정확히 준수하지만 입력창이 눈에 띄게 진해진다.
- 안 B: 지금 색 유지 + 라벨을 항상 입력창 위에 표시 + 입력창 배경을 sunken으로 살짝 다르게. 레퍼런스(Stripe, Linear)의 실제 방식이다.
- **추천은 B.** 바로 적용하지 않고 전후 스크린샷을 보여드린 뒤 결정한다.

#### 타이포 스케일 (값은 그대로, 역할 이름만 추가)

| 역할 | 토큰 | 크기 / 굵기 / 행간 / 자간 | 쓰는 곳 |
|---|---|---|---|
| Display | `--text-display` | 32 / 700 / 1.25 / −0.03em (폰 24) | 페이지 제목 |
| Title 1 | `--text-title-1` | 24 / 700 / 1.25 / −0.02em | 다이얼로그·빈 화면 큰 제목 |
| Title 2 | `--text-title-2` | 20 / 700 / 1.25 / −0.02em | 섹션 제목 |
| Title 3 | `--text-title-3` | 16 / 700 / 1.4 / −0.02em | 카드·패널 제목 |
| Body | `--text-body` | 14 / 400 / 1.5 (폰에서 읽는 글 16) | 본문, UI |
| Small | `--text-small` | 13 / 400–600 / 1.4 | 버튼 작은 크기, 보조 |
| Meta | `--text-meta` | 12 / 500 / 1.4 | 시간, 작성자 |
| Caption | `--text-caption` | 11 / 600 / 1.4 | 배지, 작은 대문자 라벨. **최소 크기.** 8/9/10px 13곳은 11로 올리거나 아이콘으로 바꾼다 |
| Stage numeral | `--text-stage-num` | 16–20 / 700 / tabular | 영상 위 시간·카운트 |

- 행간은 3개로 정리한다: `--line-height-tight` 1.25, `--line-height-snug` 1.4(신규, 1.3–1.45를 흡수), `--line-height-body` 1.5(1.55–1.6을 흡수).
- 굵기 800(5곳)은 700으로 바꾼다. 시간·카운트·BPM·금액에는 `font-variant-numeric: tabular-nums`를 필수로 쓴다.

#### 간격
- **유지.** 4px 스케일과 관계 토큰이 이미 좋다.
- 추가는 `--gap-row`(행 안 요소 사이 12) 하나만 검토한다.
- 규칙: 화면은 `--gap-*`, `--pad-*`를 우선 쓰고, scale(`--space-*`)은 관계 토큰이 없을 때만 쓴다.

#### 라운드
- **유지**(xs 4, sm 6, md 8, lg 12, xl 16, full). raw 3/5/15px 8곳만 매핑한다.
- 용도 고정: 배지 sm · 버튼·입력·메뉴 항목 md · 카드·행·메뉴 lg · 다이얼로그·시트 xl · 칩·아바타·재생 버튼 full.

#### 그림자
| 토큰 | 용도 | 변경 |
|---|---|---|
| `--shadow-1` | 세그먼트 선택 칸, 올라온 면 | 유지 |
| `--shadow-2` | 메뉴, 팝오버 | 유지 |
| `--shadow-3` | 다이얼로그, 시트, 토스트 | 유지 |
| `--shadow` (별칭) | 카드 hover | **삭제.** 카드 hover는 테두리와 배경만 바꾼다 |
| stage | 그림자 대신 `inset 0 1px 0 white 6%` (`--edge-stage` 신규) | 다크에서 그림자는 안 보인다 |

#### 모션
| 토큰 | 값 | 용도 |
|---|---|---|
| `--duration-fast` | 120ms | hover, pressed, 색 변화 (기존) |
| `--duration-base` | 200ms | 메뉴·토스트 등장 (기존) |
| `--duration-slow` 신규 | 320ms | 바텀시트, 패널 열기 |
| `--ease` | cubic-bezier(0.2, 0, 0, 1) | 등장 (기존) |
| `--ease-exit` 신규 | cubic-bezier(0.3, 0, 1, 1) | 사라짐 (더 빠르게 끝남) |

- `0.15s ease` 등 raw 28곳은 토큰으로 바꾼다. translate는 최대 4px이고, 사라짐은 등장보다 짧게 한다.
- 영상 재생 중에는 UI 애니메이션을 최소화한다. 재생을 방해하는 움직임은 금지한다.

#### 레이어
- 유지. raw z-index 40/60/80은 토큰으로 바꾼다. 로컬 쌓임(1–6)은 그대로 둔다.

### 4-3. 핵심 컴포넌트 규칙과 상태

**공통 상태 규칙 (모든 컴포넌트)**

| 상태 | 규칙 |
|---|---|
| 기본 | semantic 토큰만 사용 |
| hover | **마우스에서만**(`@media (hover: hover)`). 배경 `--color-hover` 또는 테두리 `--color-border-strong`. 120ms |
| pressed | 배경 `--color-press`(primary는 `--color-accent-pressed`). 크기 변화나 이동 없음. 지금 `translateY(1px)`와 `scale(0.97)`은 제거 검토 |
| focus | `:focus-visible`에서만 2px 아웃라인 `--color-focus`, offset 2(입력창은 0). **모든 곳에서 한 방식.** 입력창의 box-shadow 링 3종을 없앤다 |
| disabled | 투명도 대신 `--color-text-disabled`와 `--color-surface-sunken`. 투명도를 쓰면 0.5 하나만. `cursor: not-allowed` |
| loading | 버튼: 라벨 유지 + 앞 아이콘 자리에 스피너, 너비 고정, `aria-busy="true"`, 중복 클릭 차단. 영역: 300ms 안에 끝나면 아무것도 표시하지 않고, 넘으면 skeleton |
| error | 입력창: 테두리 `--color-danger-fg` + 아래 `--color-danger-text` 한 줄(무엇이 왜 틀렸고 어떻게 고치는지). 영역: 빈 화면 형태 + 다시 시도 버튼 |

**버튼**
- 종류 4개로 고정한다: primary(accent 채움), secondary(기본 `.btn`, 면 + 선), ghost(배경 없음), danger(위험 글자, 채움은 최종 확인에만). `danger-outline`, `ghost-border`, `big`, `google`은 흡수하거나 예외로 문서화한다.
- 크기 3개: sm 32 / md 40 / lg 44.
  - **터치 기기에서는 sm도 실제 누르는 영역 44**(보이는 크기는 유지하고 `::before`로 영역 확장).
- 아이콘 버튼: 보이는 크기 32(마우스) / 44(터치), 아이콘 20. 30, 34, 36, 40px 변형을 없앤다. `aria-label`과 `title`은 필수다.
- 텍스트 버튼: `.link-btn`과 `.text-btn`을 하나로 합친다.
- 한 화면에 primary는 하나다. 다이얼로그에서는 오른쪽 끝에 둔다.
- **stage 재생 버튼**: 56px 원형 흰색, 아이콘 24. stage에서 유일한 큰 채움 버튼이다.

**입력**
- 높이 44, 글자 16, 라벨은 항상 위에 둔다(placeholder를 라벨로 쓰지 않는다). 도움말은 아래 12px muted, 에러는 아래 12px danger-text.
- 검색창 8종(`people-search`, `side-search` 등)은 `.field`와 `.search` 두 종류로 줄인다.
- stage에서도 같은 클래스를 쓰고 색만 바뀐다. `.fm-side input` 같은 재정의는 삭제한다.

**카드·패널**
- `.card`(누를 수 있음)와 `.panel`(누를 수 없음, 섹션 묶음)만 남긴다.
- 안쪽 여백은 `--pad-card`, 라운드 lg, 선 1px, 그림자 없음.
- 누를 수 있는 카드의 hover는 테두리 `--color-border-strong`이다. 뜨는 효과는 없다.
- 섹션 머리: 제목(Title 3) 왼쪽, 텍스트 액션 오른쪽.

**리스트 행**
- 해부도: [앞 24–40 아바타/아이콘] [제목 14/600 + 메타 12 secondary] [뒤: 값·배지·⋯].
- 높이: 마우스 44 / 터치 56(2줄 행), 메뉴 항목 36 / 터치 44.
- 선택 = `--color-selected` 배경, 현재 재생 중 = 왼쪽 2px accent 막대, 읽지 않음 = 제목 앞 8px accent 점.

**모달·시트**
- 데스크톱은 가운데 다이얼로그(최대 480/640), 폰은 바텀시트(핸들, 안전 영역).
- 구조: 제목(Title 2) → 설명(body muted) → 내용 → 액션(오른쪽 정렬, primary 맨 오른쪽).
- Esc와 바깥 클릭으로 닫힌다. 단, 입력 중이면 닫기 전에 확인한다. 포커스는 첫 입력으로 가고, 닫으면 연 버튼으로 돌아간다.
- 파괴적 동작: 되돌릴 수 있으면 확인 없이 실행하고 토스트 Undo. 되돌릴 수 없을 때만 확인 다이얼로그를 띄운다.

**탭·세그먼트**
- `.tabs`(페이지 이동, 밑줄 2px)와 `.seg`(같은 화면 보기 전환)만 남긴다. 세그먼트 5종을 `.seg` 하나로 줄인다.
- 선택 표시: 밑줄은 text 색, 세그먼트는 raised 면 + shadow-1. 숫자 배지는 탭 라벨 뒤에 둔다.
- 폰에서 탭이 넘치면 가로 스크롤하고, 현재 탭이 보이도록 자동 스크롤한다.

**토스트**
- 화면 아래 가운데(폰은 하단 탭 위), 한 번에 하나, 4초(동작 버튼이 있으면 6초), 마우스를 올리면 멈춘다.
- 형식: "무엇이 됐는지" + 선택 동작 하나(Undo, View). 에러는 `--color-danger-strong` 배경이고 자동으로 닫히지 않으며 닫기 버튼이 있다.
- `role="status"`(에러는 `alert`).

**빈 화면**
- 세 크기로 줄인다(현재 14종):
  - **page**: 아이콘 48, Title 1, 설명, 주요 버튼.
  - **panel**: 아이콘 24, Title 3, 설명 한 줄, 텍스트 버튼.
  - **inline**: 메뉴·리스트 안, muted 글자 한 줄.
- 문구: 왜 비었는지 + 첫 행동 하나. "No data" 같은 문구는 금지.

**칩·배지** (기존 다섯 종류 규칙 유지)
- choice: full 라운드, 켜짐 = `--color-selected` + accent-text.
- status: sm 라운드, 11–12px, 옅은 배경 + `*-text` 글자.
- count: full 라운드, 최소 18px, 11px.
- reference: sm 라운드, 앞에 아이콘.
- category: 색 점 + 중립 글자.

**영상 위 컨트롤 (stage 전용 규칙)**
- 주요 컨트롤은 화면 아래 1/3(엄지 영역)에 둔다.
- 버튼 44 이상, 재생 56. 시간·카운트는 16px 이상, tabular.
- 배경은 `--color-scrim` 그라데이션 위에 두어 밝은 영상에서도 읽히게 한다.
- 재생 3초 후 컨트롤이 흐려지지만 탭 한 번으로 돌아온다. 연습 중에는 컨트롤을 숨기지 않는 옵션을 유지한다.

### 4-4. 접근성 기준

| 항목 | 기준 |
|---|---|
| 글자 대비 | 본문·보조 글자 4.5:1 이상(라이트와 stage 모두). 18px 굵게 이상인 큰 글자는 3:1 |
| 비텍스트 대비 | 아이콘, 포커스 링, 선택 표시, 입력 경계 3:1 이상 (입력 경계는 위 "결정 필요") |
| 색만으로 전달 금지 | 상태·카테고리는 색 + 글자 또는 아이콘 |
| 터치 영역 | 터치 기기에서 44×44 이상(보이는 크기와 별개), 붙어 있는 대상 사이 8px 이상 |
| 포커스 | 모든 조작 요소에 `:focus-visible` 2px 링. 다이얼로그 포커스 가둠·복귀. 건너뛰기 링크 |
| 글자 크기 | 최소 11px. 폰에서 읽는 글 16px, 입력 16px. 200% 확대 시 가로 스크롤 없음 |
| 모션 | `prefers-reduced-motion` 존중(기존 유지). 자동 재생·깜빡임 없음 |
| 스크린리더 | 아이콘 버튼 `aria-label`, 토스트 `role=status`, 진행 중 `aria-busy`, 탭 `role=tab`·`aria-selected` |

---

## 5. 적용 진행안

### 전제: formations 작업과 충돌 피하기
- 현재 `formations-2` 브랜치에 커밋하지 않은 4단계 작업(Music 탭, 내보내기, 공유 링크, 손님 보기)이 있다. **디자인 시스템 작업은 formations-2가 main에 합쳐진 뒤 시작한다.**
- 새 브랜치 `design-system`을 main에서 만든다. 단계마다 작은 커밋을 하고, Manus 작업과 섞이지 않게 커밋 전마다 `git fetch`와 rebase를 한다.
- 포메이션 CSS(`app.css` 끝 블록)는 **2단계(stage 통일)의 마지막**에 옮긴다. 포메이션 화면 스크린샷을 따로 비교한다.

### 단계

| 단계 | 내용 | 바뀌는 화면 | 파일 | 눈에 보이는 변화 | 위험 |
|---|---|---|---|---|---|
| **0. 토대** | semantic 토큰 추가(기존 값에 이름만), stage 재매핑 블록 추가, 타이포 역할 토큰, 모션 토큰. `/app/_ui` 스타일가이드에 새 토큰·상태 표 추가. `check-tokens`에 "옛 별칭 사용 수", "primitive 직접 사용 수" 항목 추가 | 없음 (스타일가이드만) | `tokens.css`, `views/styleguide.js`, `tools/check-tokens.js`, `tools/token-baseline.json` | **0** (스크린샷 픽셀 동일해야 함) | 낮음 |
| **1. 접근성 수정** | warning·accent-soft 위 글자 대비, placeholder 색, 8/9/10px→11px, 비활성 0.5 통일, 포커스 한 방식, 터치 44(small 버튼·칩·노트 액션) | 배지 있는 모든 화면, Inbox, Notes 필터, 리뷰 노트 액션, 폼 | `app.css` | 작음: 배지 글자가 조금 진해지고 일부 작은 글자가 커짐 | 낮음: 폰 레이아웃 줄바꿈 확인 필요 |
| **2. stage 통일** | Practice, Review, Formations, 공유(손님) 화면의 다크 버튼·토글·세그먼트·입력을 공통 컴포넌트 + stage 토큰으로 교체. 흰색 투명도 18종을 토큰 5개로. 재생 버튼 56, 영상 위 숫자 16 | Practice, Review, Formations, `/app/s/:token` (Practice·take·formations 링크) | `app.css` (review·practice·formations 블록), `views/practice.js`, `review.js`, `views/formations.js` (클래스 이름만) | 중간: 다크 화면 컨트롤 크기·색 정돈 | **높음**: 가장 많이 쓰는 화면이다. 영상 위 겹침, 폰 가로, 전체화면을 꼭 확인 |
| **3. 라이트 컴포넌트 정리** | 중복 선택자 221개 정리(기본 규칙 한 곳으로), 버튼 4종·아이콘 버튼 크기 하나, 카드 hover 뜨는 효과 제거, 리스트 행 한 해부도, 빈 화면 3크기, 세그먼트 하나, 검색창 2종, 로딩 규칙 | Home, Projects, 프로젝트 탭 전체(Videos, Notes, Assignments, People, Overview, Calendar, Recaps, Pages), Inbox, Settings, 로그인 | `app.css`, 일부 `views/*.js` (클래스 통합) | 작음–중간 | 중간: 덮어쓰기 순서가 바뀌면 의도치 않은 차이가 생김. 화면별 스크린샷으로 잡는다 |
| **4. 별칭 제거** | `--muted`→`--color-text-muted` 등 기계적 치환(약 700곳), `:root` 별칭 블록 삭제, primitive 직접 사용을 semantic으로 | 없음 | `app.css` | **0** (픽셀 동일) | 낮음: 자동 치환 + 픽셀 비교 |
| **5. 나머지 raw 값** | raw hex 75, rgba 161, shadow 57, 트랜지션, z-index를 토큰으로. 기준값 잠금(`--update`) | 없음–미세 | `app.css`, `tools/token-baseline.json` | 거의 0 | 낮음 |
| **6. 문서** | `docs/05-ux-ui-design.md` 3장(토큰)·5장(컴포넌트)을 이 문서 내용으로 갱신. 이 계획서를 `docs/design-system-plan.md`로 확정 | — | `docs/` | — | 없음 |

**순서 이유:**
- 0·4·5는 겉모습이 바뀌지 않는 구조 작업이라 안전하다.
- 1은 작고 효과가 확실하다.
- 2는 위험하지만 가치가 가장 크다. 토대가 생긴 뒤에 한다.
- 3은 2에서 만든 공통 컴포넌트를 라이트에 재사용한다.

### 전후 비교 검증 방법

1. **화면 목록 고정:** 약 25개 경로를 정한다.
   - Home, Projects, 프로젝트 탭 8개, Video 리뷰, Practice, Formations, Inbox, Settings, People, 로그인, 손님 공유 화면 3종, `/app/_ui`.
   - 상태 변형: 빈 화면, 메뉴 열림, 다이얼로그 열림, 토스트, 폰 바텀시트.
2. **뷰포트 2개:** 데스크톱 1440×900, 폰 390×844(iPhone 기준, 터치 에뮬레이션). stage 화면은 폰 가로 844×390도 찍는다.
3. **데이터 고정:** 지금 쓰는 가짜 백엔드(scratchpad 테스트 하네스)와 샘플 프로젝트 데이터를 쓴다. 실제 계정에는 테스트 데이터를 만들지 않는다. 시간·애니메이션은 멈춘 상태로 찍는다.
4. **픽셀 비교:** 0·4·5단계는 전후 픽셀 차이가 0이어야 통과다(ImageMagick `compare`). 1·2·3단계는 차이가 난 영역을 빨간 박스로 표시한 전후 콜라주를 만들어 보여드린다.
5. **자동 검사 3종:**
   - 대비: 렌더된 DOM에서 글자–배경 쌍을 뽑아 4.5:1 미만을 목록화한다.
   - 터치 영역: 터치 에뮬레이션에서 44px 미만인 누를 수 있는 요소를 목록화한다.
   - 포커스: Tab으로 화면을 한 바퀴 돌며 포커스 링이 안 보이는 요소를 목록화한다.
6. **`check-tokens`:** 단계마다 숫자가 줄었는지 확인하고 기준값을 잠근다.
7. **승인:** 단계마다 전후 콜라주를 보여드리고, 승인을 받은 뒤 main에 합친다(기존 규칙).

### 남는 한계 (미리 말씀드림)
- 실제 iPhone·Android와 어두운 연습실 환경은 직접 테스트할 수 없다. 헤드리스 Chromium 스크린샷과 수치 검사로 대신한다. 2단계 뒤에 실기기로 한 번 봐 주시길 권한다.
- 입력창 테두리 대비(결정 필요 항목)는 어느 안을 택하든 전후 비교를 보고 정하시는 게 좋다.

---

## 6. 결정해 주셔야 할 것
1. 이 진행안 전체 승인 여부. 그리고 시작 시점: formations-2를 main에 합친 뒤 시작하는 것을 추천한다.
2. 입력창 테두리: 안 A(진하게) / 안 B(지금 색 + 라벨·배경 보강, 추천).
3. stage 재생 버튼 56px 원형으로 키우기: 변형해서 따를 것 중 가장 눈에 띄는 변화다.
4. 카드 hover에서 위로 뜨는 효과 없애기: 레퍼런스 공통 규칙이지만 지금 있는 동작이 바뀐다.

---

## 진행 기록
- 0단계 (토대): `design-system` 브랜치. semantic 토큰과 stage 재매핑, 타이포 역할, `--control-xl`, `--touch-min`, 모션 토큰 추가. `check-tokens`에 옛 별칭·팔레트 직접 사용·raw 시간·raw z-index 항목 추가. 화면 38장 픽셀 비교 결과 차이 없음(스타일가이드 제외).
- 1단계 (접근성): 상태 배경 위 글자를 상태 text 색으로(18곳), warning 글자 색 amber-700(흰 배경 5.46:1, 옅은 배경 4.8:1), 10px 글자 → 11px(배지·탭 숫자·히트맵), 비활성 0.5 통일, 포커스 색 하나(--color-focus, stage에서 더 밝게), 입력창 안 B(옅은 채움, 포커스 시 흰색), 터치에서 작은 버튼·칩 누르는 영역 44px.
- 2단계 (stage 통일): stage 전용 규칙 105개의 흰색 투명도·회색 글자를 stage 역할 토큰으로. `.btn`이 면 토큰을 써서 stage에서 자동으로 어두운 버튼이 됨(화면별 다크 버튼 사본 3개 삭제). 재생 버튼은 흰 원형(마우스 40px, 터치 56px), 시간 표시는 데스크톱 13px·폰 16px(tabular), 컨트롤 글자 최소 13px. 포메이션 메모 입력창이 흰색으로 나오던 문제 수정. 라이트 화면 픽셀 차이 없음.
- 3단계 (라이트 컴포넌트): 카드·히트맵 hover에서 위로 뜨는 효과 제거(보라 테두리만), 아이콘 버튼 32px(`--control-sm`, 터치 44px), 세그먼트 컨트롤 하나로(`aria-selected`·`aria-pressed` 같은 모양, `.seg.dark`는 stage 토큰으로 자동). 진단에서 "세그먼트 구현 5개"로 적었지만 실제로는 대부분 이미 `.seg`였음(정정).
- 4단계 (별칭 제거): 옛 별칭 713곳을 semantic 토큰으로, `:root` 별칭 블록 삭제. 네 번째 그림자는 `--shadow-soft`로 정식 토큰화. 라이트 화면 픽셀 차이 없음, stage에서는 낮은 대비 글자(예: "of 3", "0/3 clean")가 밝아짐.
- 5단계 (원시 값·문서): 전환 시간 40곳·easing 28곳·z-index 11곳·그림자 5곳을 토큰으로(픽셀 차이 없음). 버튼 로딩 상태(`aria-busy`, 포메이션 내보내기에 적용)와 입력 오류 상태(`aria-invalid`)를 전역 규칙으로. `/app/_ui`에 States와 On the stage 섹션 추가. `docs/05-ux-ui-design.md`의 토큰·컴포넌트·접근성 절을 새 기준으로 갱신. 남은 원시 rgba·그림자는 대부분 의도된 일회성 값(영상 위 그림자, 스케치 색 등)이라 그대로 두고 기준선에 고정.
