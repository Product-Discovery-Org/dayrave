# DAYRAVE

한국에서 낮에 열리는 모닝·커피·러닝 레이브를 날짜와 지역으로 찾고, 주최자가 올린 신청 공고까지 이동하는 웹 시안이다. 첫 사용자는 주말에 갈 행사를 인스타그램, 주최사 계정, 티켓 페이지에서 따로 찾아보는 사람으로 가정했다. 한 화면에서 일정과 원문을 비교하면 탐색 시간이 줄어드는지는 아직 측정하지 않았다.

## 열기

`index.html`을 브라우저에서 열면 된다. 로컬 서버로 확인하려면 이 폴더에서 다음 명령을 실행한 뒤 `http://127.0.0.1:8765`로 접속한다.

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

2026년 12월 2일 확인 기준 실제 공고·기록 10건을 담았다. 예정 일정은 서울 2건이며, 지난 일정은 서울·부산·광주·전북 8건이다. 두 예정 일정은 Tinder 공개 공고를 운영자가 확인해 직접 등록했다. 접수 기간이 지난 일정은 마감으로 표시한다. 현재 잔여석은 주최사 원문에서 확인한다.

## 행사별 동행·댓글

행사 상세 아래에서 `동행 모집` 또는 `댓글`을 선택해 글을 남긴다. 종료되거나 취소된 행사에는 댓글을 남길 수 있다. 글과 삭제는 행사 ID별로 이 브라우저에 보관한다. 실제 사용자끼리 글을 공유하려면 서버 저장, 작성자 권한, 신고·숨김 처리가 필요하다. 지역을 넘나드는 커뮤니티보다 행사 당일의 구체적인 동행 모집부터 검토한다.

## 행사 수집과 검수

1. **공공데이터와 연결된 주최사 피드는 매일 가져온다.** [GitHub Actions](https://github.com/Product-Discovery-Org/dayrave/actions/workflows/collect-events.yml)가 매일 오전 9시 17분(한국 시간)에 실행된다. GitHub에서 `Run workflow`로 즉시 실행할 수도 있다. 첫 자동 출처는 공공데이터포털의 전국문화축제표준데이터 JSON 내려받기다. 지역 축제의 모닝·커피·러닝·데이타임 레이브 후보를 찾는 보조 출처로, 카페 팝업과 소규모 주최사 모집 공고는 빠질 수 있다. [전국문화축제표준데이터](https://www.data.go.kr/data/15013104/standard.do)
2. **현재 행사 공급은 주최사 원문과 공개 티켓 공고에 의존한다.** 운영자가 주최사·행사장 공지와 기존 가이드에서 발견한 행사를 확인한다. 러닝 모임은 러닝과 DJ·댄스의 결합이 확인되는 경우를 포함한다. Tinder와 RA는 직접 크롤링 대상에서 제외한다. 주최사가 제공한 JSON은 바로 연결할 수 있고, Luma는 캘린더 소유자 권한을 확인한 뒤 별도 어댑터로 추가할 수 있다. [Tinder 이용약관](https://policies.tinder.com/terms/intl/ko/) · [RA 이용약관](https://ra.co/terms) · [Luma API 안내](https://docs.luma.com/reference/getting-started-with-your-api)
3. **검수 흐름.** Actions 실행 결과의 `dayrave-review`에서 `event-candidates.json`과 `catalog-audit.json`을 내려받는다. 수집기는 추적 파라미터를 뺀 원문 링크와 시작 시각으로 중복을 줄이고, 일시·장소·가격·접수 상태가 달라진 기존 행사를 검수 목록에 넣는다. 날짜가 바뀐 같은 회차는 입력에 기존 `eventId`를 넣어 대조한다. URL이 다른 중복은 운영자가 주최·장소·시각을 비교한다. 원문 확인 후 `events.js`를 수정한다. 배치의 저장소 권한은 읽기 전용이다.
4. **접수 상태 갱신.** 운영자는 임박한 행사와 확인일에서 이틀이 지난 모집 공고를 검수한다. 화면은 확인일에서 이틀이 지난 모집 공고를 접수 확인 필요로 바꾸며, 공고에 명시된 마감 시각은 자동으로 표시한다. 배치에서 원본 수와 후보 수를 따로 기록해 정상 실행과 공급 부족을 구분한다.

```sh
python3 catalog_tool.py audit
python3 catalog_tool.py collect
```

승인된 주최사 JSON 피드를 붙일 때 `sources`에 추가할 항목 예시다. `permission`에는 실제 허용 범위나 확인한 문서의 근거를 남긴다.

```json
{"id": "partner", "mode": "approved-json", "url": "https://example.org/events.json", "permission": "주최사 제공, 일정 메타데이터 수집·게시 허용"}
```

피드에는 `events` 배열이 있어야 한다. 각 항목의 최소 필드는 `title`, 행사일 또는 시간대가 포함된 `startsAt`, 주최사 원문 `sourceUrl`이다. `endsAt`, `deadline`, `region`, `venue`, `organizer`, `priceKrw`, `registration`도 받을 수 있다. 같은 형식의 원문 확인 결과를 `collect --observations 파일.json`으로 전달해 발행된 카탈로그와 대조할 수 있다.

초기 확인 경로는 12월 예정 두 건이 올라온 [Tinder 서울 일정](https://events.tinder.com/ko/events/seoul/seoul/), [듣파형 주간 가이드](https://dutpa.com/en/guides/this-week), [The DJ Diaries](https://thedj-diaries.com/ko/seoul-tonight/), 과거 회차에서 찾은 주최사·행사장 공지다. 4주 파일럿에서는 주별 새 공고 수, 주최사 수, 원문 확인까지 걸린 시간과 같은 주최사의 다음 회차 공개 여부를 기록한다. 여러 주에 걸쳐 독립 주최사 3곳 이상에서 새 일정이 확인되는지를 초기 공급 가설의 기준으로 둔다.

## 시안 자산

`assets/daytime-rave.webp`는 ImageGen으로 만든 연출 이미지다. 서울 카페의 아침 햇빛, DJ와 춤추는 사람들, 따뜻한 필름 그레인을 요청했다.
