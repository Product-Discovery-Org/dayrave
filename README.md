# DAYRAVE

한국에서 낮에 열리는 모닝·커피·러닝 레이브를 날짜와 지역으로 찾고, 주최자가 올린 신청 공고까지 이동하는 웹 시안이다. 첫 사용자는 주말에 갈 행사를 인스타그램, 주최사 계정, 티켓 페이지에서 따로 찾아보는 사람으로 가정했다. 한 화면에서 일정과 원문을 비교하면 탐색 시간이 줄어드는지는 아직 측정하지 않았다.

## 열기

프로덕션은 [dayrave.vercel.app](https://dayrave.vercel.app/)에서 열 수 있다. Vercel은 `main`의 정적 웹 파일을 배포하며, 수집은 GitHub Actions에서 실행한다.

`index.html`을 브라우저에서 열면 된다. 로컬 서버로 확인하려면 이 폴더에서 다음 명령을 실행한 뒤 `http://127.0.0.1:8765`로 접속한다.

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

2026년 12월 2일 확인 기준 실제 공고·기록 11건을 담았다. 예정 일정은 서울 3건이며, 지난 일정은 서울·부산·광주·전북 8건이다. 성수와 합정 일정은 Tinder 공개 공고에서 직접 확인했고, 신설동 하우스 러닝 클럽 일정은 GSTV 최신호에서 발견해 주최사 공고와 대조했다. 접수 기간이 지난 일정은 마감으로 표시한다. 현재 잔여석은 주최사 원문에서 확인한다.

## 행사별 동행·댓글

행사 상세 아래에서 `동행 모집` 또는 `댓글`을 선택해 글을 남긴다. 종료되거나 취소된 행사에는 댓글을 남길 수 있다. 글과 삭제는 행사 ID별로 이 브라우저에 보관한다. 실제 사용자끼리 글을 공유하려면 서버 저장, 작성자 권한, 신고·숨김 처리가 필요하다. 지역을 넘나드는 커뮤니티보다 행사 당일의 구체적인 동행 모집부터 검토한다.

## 행사 수집과 검수

[GitHub Actions](https://github.com/Product-Discovery-Org/dayrave/actions/workflows/collect-events.yml)가 한국 시간 00:17부터 3시간마다 실행된다. 새 행사 후보는 오늘부터 45일 안에 시작하는 일정, 뉴스레터 링크는 최근 72시간을 확인한다. 시간 범위는 저장소 Actions 변수 `DAYRAVE_LOOKAHEAD_DAYS`와 `DAYRAVE_NOTICE_LOOKBACK_HOURS`로 조정한다. `Run workflow`로 즉시 실행할 수도 있다.

| 수집 출처 | 범위 |
| --- | --- |
| [THE ZONE EVENTS](https://luma.com/calendar/cal-1G1oXyLVAhXfrwZ) | 주최사 공개 iCal 구독. `Mushroom, Coffee, Rave 2`의 2026년 5월 2일 14:00–18:00 기록을 수집했다. [행사 공고](https://luma.com/x4ruwkxp) |
| [Luma 서울](https://luma.com/seoul) | 서울 Discover의 공개 iCal 구독. 새 레이브를 찾는 보조 경로다. |
| [Local Body](https://localbody.blog/en/events) | 공개 주간 행사 목록에서 레이브 제목·일시·원문 링크를 읽는다. 12월 5일 성수 모닝레이브와 같은 회차는 기존 행사 ID와 대조한다. |
| [서울모닝커피클럽](https://smcc.global/events) | 공개 사이트맵에서 발견한 모임 상세를 확인한다. 실행당 최대 16개 상세를 읽고, 변경되지 않은 페이지는 이전 성공 실행 결과를 재사용한다. 상업적 이용에는 SMCC 사전 동의가 필요하다. [이용약관](https://www.smcc.global/legal/terms) |
| [GSTV](https://gaesoritv.beehiiv.com/archive) | 공개 사이트맵에서 최근 뉴스레터 링크를 발견한다. 자동 HTTP 요청으로는 본문이 403을 반환해, 편집자가 발행 호와 주최자 공고를 대조한다. |
| [전국문화축제표준데이터](https://www.data.go.kr/data/15013104/standard.do) | 지역 축제 메타데이터. 카페 팝업과 소규모 모집 공고는 빠질 수 있다. |

Luma는 공개 페이지의 `iCal 구독 추가`에서 제공하는 주소를 쓴다. 캘린더에서 모닝·커피·러닝·데이타임 레이브에 해당하는 제목을 고르고 행사 제목·일시·원문 링크를 검수 기록에 남긴다. 접수 가능 여부는 운영자가 원문에서 확인한다. [Luma 구독 안내](https://help.luma.com/p/ical-syncing)

Actions 실행 결과의 `dayrave-review`에서 `event-candidates.json`을 확인한다. `discovery_leads`는 편집자가 열어볼 발행물 링크, `candidates`는 일정이 확인된 신규·변경 행사다. `calendar_matches`와 `event_page_matches`에는 기존 목록과 일치한 행사와 지난 행사도 남긴다. 수집기는 추적 파라미터를 뺀 원문 링크와 시작 시각으로 대조한다. 원문 확인 후 `events.js`에 반영한다. 임박한 행사와 마지막 확인일에서 이틀이 지난 공고는 `catalog-audit.json`에서 재확인한다.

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

Tinder는 자동 수집 대상에서 제외한다. 같은 회차가 주최사·행사장 또는 Local Body 같은 외부 채널에 공개되면 해당 출처로 날짜와 시간을 검수하고, Tinder가 예매처일 경우 신청 링크로 남긴다. 성수 12월 5일 회차가 이 경로로 연결됐다. 합정 12월 13일 모닝가든레이브는 연결할 공개 피드를 확인하지 못해 기존 수동 확인을 유지한다. [Tinder 이용약관](https://policies.tinder.com/terms/intl/ko/)

외부 일정이 없으면 주최사가 제목·일시·장소와 공식 신청 링크를 제보하거나, 양측이 합의한 공개 캘린더를 공유하는 방식으로 받는다. 도입 전에는 운영자가 공개 공고를 개별 확인한다. [듣파형](https://dutpa.com/en/events/yless-morning-rave)도 레이브 소개 이력이 있는 수동 확인처다.

## 시안 자산

`assets/daytime-rave.webp`는 ImageGen으로 만든 연출 이미지다. 서울 카페의 아침 햇빛, DJ와 춤추는 사람들, 따뜻한 필름 그레인을 요청했다.
