# DAYRAVE

이번 주말 서울에서 DJ 음악을 즐길 회차를 찾고 주최자 공고를 확인하는 웹 서비스다. 카페 DJ와 모닝·커피·러닝 레이브처럼 아침이나 오후에 DJ 프로그램이 열리는 행사를 다룬다. 첫 사용자는 주말에 갈 행사를 인스타그램, 주최사 계정, 티켓 페이지에서 따로 찾아보는 사람으로 가정했다. 한 화면에서 일정과 원문을 비교하면 탐색 시간이 줄어드는지는 아직 측정하지 않았다.

## 열기

프로덕션은 [dayrave.click](https://dayrave.click/)에서 열 수 있다. Vercel은 `main`의 정적 웹 파일을 배포하며, 수집은 GitHub Actions에서 실행한다.

`index.html`을 브라우저에서 열면 된다. 로컬 서버로 확인하려면 이 폴더에서 다음 명령을 실행한 뒤 `http://127.0.0.1:8765`로 접속한다.

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

행사별 주소와 입문 가이드까지 확인하려면 `npm run build` 후 `python3 -m http.server 8765 --bind 127.0.0.1 --directory dist`를 실행한다. 배포 빌드는 `events.js`에서 행사별 HTML, `/morning-rave/` 일정, 홈의 기본 목록과 사이트맵을 만든다. 공식 시간표가 확인된 행사는 `program`에 시간과 프로그램명을 기록할 수 있다. 검색 서비스 등록과 첫 게시물 초안은 [검색 노출 운영 문서](docs/search-launch.md)에 있다.

첫 화면의 `이번 주말 행사 보기`와 일정의 `이번 주말 행사` 탭은 한국 시간 토요일과 일요일에 걸친 서울 일정을 기본으로 연다. 지역 선택으로 다른 지역도 확인할 수 있다. `처음 가는 낮 레이브`에서 레이브의 뜻과 첫 방문 안내를 볼 수 있다. 접수 기간이 지난 일정은 마감으로 표시한다. 잔여석과 행사마다 다른 참여 조건은 공식 공고에서 확인한다.

## 행사 저장

카드와 상세의 하트로 행사당 브라우저 한 건을 저장한다. 카드의 하트 옆 숫자는 전체 저장 수다. 이 브라우저에서 기존에 저장한 행사는 처음 다시 방문할 때 합산한다. 계정, 이름, 연락처 없이 브라우저에서 만든 임의 식별자의 해시만 Vercel 비공개 Blob에 저장한다. `BLOB_READ_WRITE_TOKEN`은 프로젝트에 연결된 Blob에서 주입된다. 정적 로컬 실행은 개인 저장함을 사용할 수 있다.

## 관리자 유입 결산

`/admin`에서 최근 14일 세션을 막대그래프로 비교하거나 날짜를 선택해 사용자, 세션, 주요 유입 경로, 행사 상세·공식 공고·저장 행동을 확인한다. 다음 날 저장한 하루 집계를 우선 표시하고, 해당 데이터가 없으면 당일 기록을 잠정치로 표시한다. 결산은 연결된 비공개 Blob의 `analytics-digests/production/v1/`에 날짜당 한 번 저장한다. 실패하거나 아직 저장되지 않은 날짜는 결산 없음으로 표시한다.

배포 전에 [Google Analytics Data API](https://developers.google.com/analytics/devguides/reporting/data/v1/quickstart)를 사용 설정하고, 전용 서비스 계정에 DAYRAVE 속성(`566762884`)의 조회자 권한을 부여한다. 속성의 보고 시간대는 `Asia/Seoul`이어야 한다. 아래 값은 Vercel의 Production 환경 변수에 등록한다.

| 환경 변수 | 값 |
| --- | --- |
| `DAYRAVE_GA4_SERVICE_ACCOUNT` | 전용 서비스 계정의 자격 증명 JSON |
| `DAYRAVE_ADMIN_PASSWORD` | 길이 32자 이상의 무작위 관리자 비밀번호. 관리자 아이디는 `dayrave`다. |

Vercel Schedules의 `dayrave-analytics-digest`가 한국 시간 22시에 비공개 함수를 예약한다. Hobby에서는 15분 범위 안에 시작한다. 배포 후 Vercel의 **Schedules**에서 운영 항목을 한 번 수동 실행해 실행 기록과 `/admin` 저장 결과를 확인한다. 실패한 실행은 같은 화면에서 다시 실행할 수 있다. 날짜 기준은 예약된 시각이며, 미리보기의 저장 경로는 운영과 분리된다.

## 행사 제보

상단 `행사 제보`에서 주최사 공고나 예매 페이지의 공개 HTTPS 링크를 받는다. 접수된 링크와 접수 시각은 프로젝트 Storage의 비공개 Blob `dayrave-saves` 아래 `reports/production/`에서 확인한다. Preview의 제보는 `reports/preview/`에 저장된다. 같은 링크가 다시 들어오면 첫 접수 기록을 유지한다. 운영자가 원문을 확인한 뒤 기존 검수 절차로 카탈로그에 반영한다.

## 행사 수집과 검수

[GitHub Actions](https://github.com/Product-Discovery-Org/dayrave/actions/workflows/collect-events.yml)는 한국 시간 00:17부터 3시간마다 실행하도록 UTC 기준으로 예약한다. 실제 자동 실행은 기본 브랜치 `main`에서 `schedule`로 시작한 이력으로 확인한다. 새 행사 후보는 오늘부터 45일 안에 시작하는 일정, 뉴스레터 및 주최사 티켓 검수 링크는 최근 72시간 범위를 사용한다. 시간 범위는 저장소 Actions 변수 `DAYRAVE_LOOKAHEAD_DAYS`와 `DAYRAVE_NOTICE_LOOKBACK_HOURS`로 조정한다. `Run workflow`로 즉시 실행할 수도 있다.

| 수집 출처 | 범위 |
| --- | --- |
| [THE ZONE EVENTS](https://luma.com/calendar/cal-1G1oXyLVAhXfrwZ) | 주최사 공개 iCal 구독. `Mushroom, Coffee, Rave 2`의 2026년 5월 2일 14:00–18:00 기록을 수집했다. [행사 공고](https://luma.com/x4ruwkxp) |
| [Luma 서울](https://luma.com/seoul) | 서울 Discover의 공개 iCal 구독. 새 레이브를 찾는 보조 경로다. |
| [Local Body](https://localbody.blog/en/events) | 공개 주간 행사 목록에서 레이브 제목·일시·원문 링크를 읽는다. 12월 5일 성수 모닝레이브와 같은 회차는 기존 행사 ID와 대조한다. |
| [서울모닝커피클럽](https://smcc.global/events) | 공개 사이트맵에서 발견한 모임 상세를 확인한다. 실행당 최대 16개 상세를 읽고, 페이지 수정일과 분류 기준이 같으면 이전 결과를 재사용한다. 기준 변경으로 다시 확인할 공고는 여러 실행에 나눠 처리한다. 상업적 이용에는 SMCC 사전 동의가 필요하다. [이용약관](https://www.smcc.global/legal/terms) |
| [GSTV](https://gaesoritv.beehiiv.com/archive) | 공개 사이트맵에서 최근 뉴스레터 링크를 발견한다. 자동 HTTP 요청으로는 본문이 403을 반환해, 편집자가 발행 호와 주최자 공고를 대조한다. |
| [씬샵서울 인포크](https://link.inpock.co.kr/sceneshop) | 공개 프로필에서 레이브 제목이 붙은 ARTICKET 링크를 찾는다. 최초 감지 시점을 배치 상태에 저장하고, 검수 기간 동안 `discovery_leads`에 남긴다. 행사 날짜와 프로그램은 주최자 공고와 예매 페이지를 대조한다. [수집 범위](https://link.inpock.co.kr/robots.txt) |
| [전국문화축제표준데이터](https://www.data.go.kr/data/15013104/standard.do) | 지역 축제 메타데이터. 카페 팝업과 소규모 모집 공고는 빠질 수 있다. |

Luma와 Local Body는 제목의 모닝·커피·러닝 레이브 및 낮 DJ·카페 DJ 표현을 확인한다. DJ 세트·디제잉 등 공연이 명시된 제목은 시작이 한국 시간 06:00 이상, 18:00 미만인 경우 검수한다. 날짜만 있으면 낮 행사임을 드러내는 제목을 먼저 검수한다. 서울모닝커피클럽은 공식 시리즈 이름인 모닝콘(MORNING-CON)도 확인한다. 원문에서 DJ가 정해진 프로그램인지 확인한 뒤 목록에 올린다. 밴드 단독 공연, 일반 러닝과 매장 배경음악은 수집 범위에서 제외한다. `낮 DJ`는 낮 DJ 셋이 공식 프로그램에 있는 행사에 붙인다. `카페 DJ`는 카페 공간에서 DJ 셋이 프로그램으로 열리는 행사에 붙인다. 날짜·입장 조건은 통합 축제 전체와 해당 세션의 공고를 대조한다. 연령과 주류는 원문에 명시된 내용만 `agePolicy` 또는 `alcoholPolicy`에 기록한다. [Luma 구독 안내](https://help.luma.com/p/ical-syncing)

씬샵서울 인포크의 링크에는 12월 13일을 `SAT`로 표기한 사례가 있다. 모닝가든레이브 날짜는 주최팀 게시물과 ARTICKET 회차에서 일요일로 확인했다. 검수 링크의 제목을 행사 날짜로 해석하지 않는다.

공식 예매 링크를 바꿨다면 같은 회차의 이전 공식 링크를 `events.js`의 `sourceAliases` 목록에 남긴다. 배치는 현재 링크와 이전 링크를 시작 시각과 함께 대조해 기존 행사로 연결한다. 카탈로그 검증은 같은 링크와 시작 시각이 중복되면 실패한다.

배치는 현재 목록에 보이는 티켓 링크만 검수 후보에 포함한다. 같은 링크가 목록에서 빠졌다 돌아오면 저장된 최초 감지 시각을 유지한다. 일부 출처에 오류가 나면 실행에 실패를 표시한다. 검수 결과를 업로드한 실행은 생성된 수집 상태도 저장한다. 다음 실행은 `main`의 행사 수집 워크플로에서 검수 결과와 함께 생성된 상태 파일을 최신순으로 최대 세 개 확인한다. 기존 상태를 모두 복구할 수 없으면 경고를 남긴 뒤 수집하고, 그 실행의 상태 파일은 저장하지 않는다. 복구한 상태에 이전 감지 기록이 없으면 같은 티켓이 검수 후보로 다시 올라올 수 있다.

Actions 실행 결과의 `dayrave-review`에서 `event-candidates.json`을 확인한다. `discovery_leads`는 편집자가 열어볼 발행물 링크, `candidates`는 일정이 확인된 신규·변경 행사다. `calendar_matches`와 `event_page_matches`에는 기존 목록과 일치한 행사와 지난 행사도 남긴다. 수집기는 추적 파라미터를 뺀 원문 링크와 시작 시각으로 대조한다. 원문 확인 후 `events.js`에 반영한다. 임박한 행사와 마지막 확인일에서 이틀이 지난 공고는 `catalog-audit.json`에서 재확인한다.

SMCC 상세 페이지가 HTTP 401·403·429를 반환하면 해당 실행의 상세 요청을 중단한다. Actions의 `dayrave-review/event-candidates.json`에서 `errors[].sourceUrl`과 HTTP 상태를 확인한다. 429는 제한이 풀릴 때까지 기다리고, 401·403은 공개 접근이 복구됐는지 확인한다. 복구되면 `main`의 행사 수집 워크플로를 다시 실행한다. 기존 상태를 지우지 않아도 완료된 분류는 재사용하고, 실패한 페이지와 남은 상세는 다음 실행에서 처리한다. 남은 건수는 `fetched`의 `details_pending`에서 확인한다.

카드에는 지역과 동네를 표시한다. 공고나 행사장이 공개한 주소는 행사 상세와 검색에 사용한다. 모닝 태그는 오전 일정 또는 명시된 모닝레이브, 러닝 태그는 실제 달리기 프로그램, 커피 태그는 커피가 주요 프로그램으로 명시된 경우에 붙인다. 행사장이 카페이거나 음료를 제공한다는 정보만 있는 경우에는 커피 태그를 붙이지 않는다.

공개된 행사장 주소와 카카오맵 장소 상세가 일치하면 `events.js`에 `kakaoPlaceId`를 숫자 문자열로 추가한다. 예를 들어 장소 상세 URL이 `https://place.map.kakao.com/123456789`이면 `"123456789"`를 입력한다. 장소가 바뀌면 주소와 장소 ID를 함께 확인하고, 새 목적지가 확인될 때까지 장소 ID는 삭제한다. 도착에 필요한 동·층·호수는 주소에 남긴다. 행사 상세에서 주소를 누르면 카카오맵의 장소 상세가 열리고, 장소 ID가 없으면 주소 검색 결과가 열린다. 모달에서 주소를 누르면 GA4의 `event_map_click`으로 기록된다.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m unittest
.venv/bin/python catalog_tool.py audit
.venv/bin/python catalog_tool.py collect --discovery-state /tmp/dayrave-discovery.json
```

승인된 주최사 JSON 피드를 붙일 때 `sources`에 추가할 항목 예시다. `permission`에는 실제 허용 범위나 확인한 문서의 근거를 남긴다.

```json
{"id": "partner", "mode": "approved-json", "url": "https://example.org/events.json", "permission": "주최사 제공, 일정 메타데이터 수집·게시 허용"}
```

피드에는 `events` 배열이 있어야 한다. 각 항목의 최소 필드는 `title`, 행사일 또는 시간대가 포함된 `startsAt`, 주최사 원문 `sourceUrl`이다. `endsAt`, `deadline`, `region`, `venue`, `organizer`, `priceKrw`, `registration`도 받을 수 있다. 편집자가 확인한 행사는 `Run workflow`의 `observations` 항목에 같은 형식의 JSON을 넣거나, 로컬에서 `collect --observations 파일.json`으로 전달해 대조한다.

### Tinder 공고 확인

Tinder는 자동 수집 대상에서 제외한다. 같은 회차가 주최사·행사장 또는 Local Body 같은 외부 채널에 공개되면 해당 출처로 날짜와 시간을 검수하고, Tinder가 예매처일 경우 신청 링크로 남긴다. 성수 12월 5일 회차는 Local Body에서 연결됐고, 홍대 12월 13일 모닝가든레이브는 씬샵서울 프로필의 ARTICKET 링크에서 검수 후보로 감지한다. [Tinder 이용약관](https://policies.tinder.com/terms/intl/ko/)

인스타그램에서만 발표되는 시간표, 인원, 참여 조건은 주최사 원문으로 확인한다. 공식 Business Discovery로 최근 게시물을 읽으려면 Meta 앱과 연동 계정 권한으로 대상 계정의 조회 가능 여부를 먼저 검증해야 한다. [Meta API 안내](https://www.postman.com/meta/instagram/documentation/6yqw8pt/instagram-api)

외부 일정이 없으면 주최사가 제목·일시·장소와 공식 신청 링크를 제보하거나, 양측이 합의한 공개 캘린더를 공유하는 방식으로 받는다. 도입 전에는 운영자가 공개 공고를 개별 확인한다. [듣파형](https://dutpa.com/en/events/yless-morning-rave)도 레이브 소개 이력이 있는 수동 확인처다.

## 시안 자산

첫 화면의 사진 세 장은 내장 ImageGen으로 만들었다. 모닝·러닝 사진은 모바일에서 별도의 세로 구도를 사용한다. 사진은 화면에 보일 때 6.5초마다 전환되고, 버튼으로 멈추거나 사진을 고를 수 있다. 기기에서 동작 줄이기를 켜면 기본 자동 재생과 전환 애니메이션이 꺼진다.

- `assets/daytime-rave.webp` — 서울 카페의 아침 햇빛, DJ와 춤추는 사람들, 따뜻한 필름 그레인.
- `assets/running-rave.webp` — 서울 강변을 달리는 러너들과 야외 DJ 부스를 담은 아침의 35mm 사진.
- `assets/coffee-rave.webp` — 햇빛 드는 서울 카페의 커피와 턴테이블을 바 높이에서 담은 35mm 사진.
