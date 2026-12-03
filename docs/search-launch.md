# DAYRAVE 검색 노출과 첫 게시물

2026년 12월 3일 조사 기준. 운영 홈은 응답했지만 원본 HTML의 행사 목록은 비어 있었고, 사이트맵과 robots.txt는 404였다. 공개 검색에서 도메인으로 확인한 질의에는 결과가 없었다. Search Console과 서치어드바이저의 색인·노출 수치는 이 조사에서 확인하지 못했다.

## 외부 사례에서 적용한 것

| 사례 | 확인한 방식 | DAYRAVE 적용 |
| --- | --- | --- |
| Eventbrite | Google 사례 연구에서 행사별 페이지로 들어오는 검색 트래픽과 이벤트 검색 적용 전후를 관찰했다. 보고된 수치는 당시 이벤트 검색 도입 효과다. [Google 사례 연구](https://developers.google.com/search/case-studies/eventbrite-case-study) | 행사 이름으로 찾거나 공유할 수 있는 개별 주소와, 페이지에서 바로 보이는 날짜·장소·공식 공고를 만든다. |
| Local Body | 서울의 이번 주 일정과 개별 행사 링크를 제공한다. [서울 주간 일정](https://localbody.blog/en/events) | 홈에서 행사 주소를 발견할 수 있게 하고, 외부 글은 주제에 맞는 회차나 입문 가이드로 바로 연결한다. |
| GSTV | 날짜 범위를 명시한 서울 주말 뉴스레터를 호별로 발행하고 아카이브에서 다시 열 수 있게 한다. [주말 뉴스레터 아카이브](https://gaesoritv.beehiiv.com/archive) | 주제에 맞는 실제 회차가 확인됐을 때 날짜를 넣은 짧은 추천글을 발행한다. 첫 주에는 날짜가 지나도 이용할 수 있는 입문 글을 함께 둔다. |

Google 이벤트 전용 검색의 공식 지원 지역 목록에는 한국이 없다. 초기 목표는 일반 검색의 문서 수집, 노출, 클릭이다. 네이버는 사이트맵 제출과 노출·클릭 리포트를 제공하며, 블로그 노출 순서도 검색어와 문서의 관련도를 종합해 판단한다고 안내한다. [Google 지원 지역](https://developers.google.com/search/docs/appearance/structured-data/event#region-and-language-availability) · [네이버 사이트맵](https://searchadvisor.naver.com/guide/request-feed) · [네이버 블로그 노출 순서](https://help.naver.com/service/5593/contents/10582?osType=COMMONOS-1)

## 첫 2주 운영

1. 운영 배포 후 `https://dayrave.click/sitemap.xml`을 확인하고, Google Search Console과 네이버 서치어드바이저에서 소유권을 확인한 뒤 제출한다. URL 검사에서 홈·입문 글·예정 행사 한 건의 수집 상태를 확인한다. [Google 사이트맵 제출](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap) · [네이버 소유 확인](https://searchadvisor.naver.com/guide/faq-start-register)
2. 네이버 블로그에는 아래 입문 글을 먼저 올린다. 검색어 가설은 ‘모닝 레이브 처음’, ‘커피 레이브’, ‘서울 낮 DJ 행사’다. 두 번째 글은 실제 공고가 있는 주에 날짜와 분위기·신청 차이를 정리한다. 예약 가능한 자리와 확인이 필요한 자리를 본문에서 구분한다.
3. 런톡에는 러닝이 실제 프로그램인 회차를 골라 거리와 참여 조건을 공유한다. 러닝 레이브 모집 글이 올라온 공개 게시판이다. RunPick은 러닝 후기와 자유게시판을 운영하는 두 번째 후보다. 디스콰이엇에는 행사 홍보보다 서비스를 만든 배경과 일정 탐색 피드백을 묻는 글이 맞다. 게시판에서 운영자 소개와 외부 링크 게시가 가능한지 확인하고, 해당 독자가 바로 쓸 정보를 본문에 넣는다. [런톡 러닝 게시판](https://runtalk.kr/running_gallery/) · [RunPick 소개](https://runpick.co.kr/about) · [디스콰이엇 서비스 공유 사례](https://disquiet.io/groups/update-log)
4. 7일·14일에 검색 도구의 색인 상태와 검색어·페이지별 노출 및 클릭을 비교한다. GA4에서는 네이버 블로그와 커뮤니티 링크의 유입 및 공식 페이지 클릭을 확인한다. 광고나 예매 성과를 추정할 때 공식 링크 클릭과 실제 예매는 서로 다른 지표다. [Google Search Console과 GA4](https://developers.google.com/search/docs/monitor-debug/google-analytics-search-console) · [네이버 노출·클릭 리포트](https://searchadvisor.naver.com/guide/report-expose-ctr)

## 네이버 블로그 초안

### 모닝 레이브 처음 가기 전에 확인할 3가지

주말 아침에 DJ 음악을 들으러 가고 싶은데, 행사 이름만 보고 어떤 분위기일지 감이 안 올 때가 있어요. 모닝 레이브를 번갈아 찾아보면서 DAYRAVE에 일정과 신청 방법을 정리하고 있어요. 처음 고를 때는 아래 세 가지를 살펴보세요.

**1. 음악을 어떻게 즐기는 자리인지**

같은 낮 행사라도 춤추는 시간, 커피를 곁들인 감상 시간, 러닝 후 이어지는 DJ 셋으로 구성이 달라요. 좌석과 타임테이블이 공개돼 있다면 먼저 읽어보세요. 혼자 가는 경우에는 1인 신청이 되는지도 확인하면 좋아요.

**2. 운동까지 해야 하는지**

러닝 레이브를 고른다면 거리와 페이스부터 보세요. 음악만 듣고 싶은 날에는 DJ 프로그램만 관람할 수 있는 회차를 찾아보세요. 필요한 복장과 준비물은 행사마다 달라요.

**3. 언제까지 신청할 수 있는지**

행사 날짜는 남았는데 사전 신청이 이미 끝났을 수 있어요. 참가비, 추첨이나 선착순 여부, 연령과 신분증 조건까지 공식 공고에서 한 번에 확인해 두면 편해요.

모닝·커피·러닝 레이브와 낮 DJ 행사를 더 비교하고 싶다면, DAYRAVE 입문 가이드에서 종류별 차이와 이번 주말 일정을 볼 수 있어요. [낮 레이브 입문 가이드](https://dayrave.click/guides/first-rave/?utm_source=naver_blog&utm_medium=referral&utm_campaign=first_rave_guide)

## 러닝 커뮤니티 게시글 초안

2026년 12월 6일 회차의 현재 신청 방법을 주최팀 원문에서 다시 확인한 뒤 사용할 글이다. 마감됐다면 그다음 검수된 러닝 회차로 바꾼다.

### 12/6 신설동에서 5km 달리고 하우스·디스코 듣는 아침 모임

낮 음악 행사 일정을 정리하는 DAYRAVE 운영자입니다. 달리기 다음에 뭘 할지 같이 볼 수 있는 일정이 있어 공유해요.

12월 6일 일요일 오전 9~11시, 서울 신설동 잔울림에서 하우스 러닝 클럽 모닝런 애프터파티가 열려요. 5km를 달린 뒤 DJ RIBO의 하우스·디스코 셋을 듣는 프로그램입니다. 공고상 참가비는 20,000원이고 사전 신청은 선착순 20명으로 안내됐어요. 신청 가능 여부와 집결지는 공식 공고에서 확인해 주세요.

[DAYRAVE 행사 안내와 공식 공고 링크](https://dayrave.click/events/house-running-club-2026-12-06/?utm_source=run_talk&utm_medium=community&utm_campaign=dec_06_house_run) · [주최팀 원문](https://www.instagram.com/p/DgE5sP8ktWX/)

## 디스콰이엇 초안

### 서울에서 낮에 갈 DJ 행사와 레이브를 모아보고 있어요

커피 레이브나 러닝 뒤에 DJ 셋을 듣는 행사는 주최자 인스타그램, 예매처, 주간 뉴스레터에 일정이 흩어져 있더라고요. 주말에 갈 만한 회차를 날짜와 지역으로 비교하고, 공식 공고를 바로 열 수 있게 DAYRAVE를 만들고 있습니다.

이번에는 행사마다 공유할 주소를 만들었어요. 처음 보는 행사 카드에서 신청을 결정하기에 정보가 충분한지, 시간을 더 들여 찾아봐야 했던 내용은 무엇인지 의견을 듣고 싶습니다. [DAYRAVE 행사 목록](https://dayrave.click/?utm_source=disquiet&utm_medium=community&utm_campaign=search_launch#events)
