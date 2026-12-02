"use strict";

const catalog = globalThis.DAYRAVE_CATALOG;
const events = catalog.events;
const byId = new Map(events.map(event => [event.id, event]));
const tags = { morning: "모닝 레이브", coffee: "커피 레이브", running: "러닝 레이브" };
const views = { upcoming: "다가오는 행사", archive: "지난 행사", saved: "저장한 행사" };
const hashes = { upcoming: "#events", archive: "#archive", saved: "#saved" };
const postKinds = { companion: "동행 모집", comment: "댓글" };
const states = {
  announced: "모집 공고",
  closed: "신청 마감",
  unknown: "접수 확인 필요",
  cancelled: "취소",
  held: "개최 확인",
  past: "지난 공고",
};
const regionOrder = ["서울", "경기", "인천", "부산", "대전", "대구", "광주", "전북", "제주"];
const kst = "Asia/Seoul";
const dayMs = 24 * 60 * 60 * 1000;
const dateFormat = new Intl.DateTimeFormat("ko-KR", { timeZone: kst, month: "long", day: "numeric", weekday: "long" });
const clockFormat = new Intl.DateTimeFormat("en-GB", { timeZone: kst, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const weekdayFormat = new Intl.DateTimeFormat("en-GB", { timeZone: kst, weekday: "short" });
const amountFormat = new Intl.NumberFormat("ko-KR");

const ui = {
  list: document.querySelector("#event-list"),
  template: document.querySelector("#event-template"),
  directory: document.querySelector("#events"),
  heading: document.querySelector("#directory-title"),
  count: document.querySelector("#results-count"),
  region: document.querySelector("#region"),
  search: document.querySelector("#search"),
  links: document.querySelectorAll("[data-view]"),
  controls: document.querySelectorAll("[data-category]"),
  savedCount: document.querySelector(".saved-count"),
  empty: document.querySelector("#empty-state"),
  emptyTitle: document.querySelector("#empty-title"),
  emptyDescription: document.querySelector("#empty-description"),
  emptyAction: document.querySelector("#empty-action"),
  dialog: document.querySelector("#event-dialog"),
  detailArea: document.querySelector("#detail-area"),
  detailTitle: document.querySelector("#detail-title"),
  detailTags: document.querySelector("#detail-tags"),
  detailDescription: document.querySelector("#detail-description"),
  detailDate: document.querySelector("#detail-date"),
  detailVenue: document.querySelector("#detail-venue"),
  detailPrice: document.querySelector("#detail-price"),
  detailRules: document.querySelector("#detail-rules"),
  detailStatus: document.querySelector("#detail-status"),
  detailNote: document.querySelector("#detail-note"),
  detailSource: document.querySelector("#detail-source"),
  detailSave: document.querySelector("#detail-save"),
  boardDescription: document.querySelector("#board-description"),
  boardForm: document.querySelector("#board-form"),
  boardKind: document.querySelector("#board-kind"),
  boardName: document.querySelector("#board-name"),
  boardMessage: document.querySelector("#board-message"),
  boardFeedback: document.querySelector("#board-feedback"),
  boardEmpty: document.querySelector("#board-empty"),
  boardPosts: document.querySelector("#board-posts"),
  toast: document.querySelector("#toast"),
};
const storageKey = "dayrave:saved:v1";
const boardStoragePrefix = "dayrave:board:v1:";
let saved = readSaved();
let currentView = "upcoming";
let category = "all";
let openEventId;
let toastTimer;

function readSaved() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || "[]");
    return new Set(Array.isArray(stored) ? stored.filter(id => byId.has(id)) : []);
  } catch {
    return new Set();
  }
}

function asDate(value) {
  return new Date(value.length === 10 ? `${value}T00:00:00+09:00` : value);
}

function hasEnded(event, now) {
  const end = asDate(event.endsAt).getTime();
  const endBoundary = event.endsAt.length === 10 ? end + dayMs : end;
  return now >= endBoundary;
}

function statusFor(event, now) {
  if (event.registration === "cancelled") return "cancelled";
  if (event.registration === "held") return "held";
  if (hasEnded(event, now)) return "past";
  if (event.deadline && now >= asDate(event.deadline).getTime()) return "closed";
  if (event.registration === "announced" && now >= asDate(event.checkedAt).getTime() + 2 * dayMs) return "unknown";
  return event.registration;
}

function dateText(event) {
  const start = asDate(event.startsAt);
  const date = dateFormat.format(start);
  if (event.timeKnown === false) return date;
  return `${date} · ${clockFormat.format(start)}–${clockFormat.format(asDate(event.endsAt))}`;
}

function priceText(event) {
  if (event.priceKrw === null) return "비용은 원문 참고";
  if (event.priceKrw === 0) return "무료";
  return `${amountFormat.format(event.priceKrw)}원`;
}

function areaText(event) {
  return [event.region, event.district].filter(Boolean).join(" · ");
}

function fillTags(element, event) {
  element.replaceChildren(...event.tags.map(tag => {
    const item = document.createElement("li");
    item.textContent = tags[tag];
    return item;
  }));
}

function updateFavorite(button, event, compact) {
  const isSaved = saved.has(event.id);
  button.setAttribute("aria-pressed", String(isSaved));
  if (compact) {
    button.querySelector("span").textContent = isSaved ? "★" : "☆";
    button.setAttribute("aria-label", `${event.title} ${isSaved ? "저장 취소" : "저장"}`);
  } else {
    button.textContent = isSaved ? "저장 취소" : "행사 저장";
  }
}

function eventCard(event, now) {
  const card = ui.template.content.firstElementChild.cloneNode(true);
  card.dataset.eventId = event.id;
  card.dataset.theme = event.theme;
  card.querySelector(".ticket-month").textContent = `${event.startsAt.slice(5, 7)}월`;
  card.querySelector(".ticket-day").textContent = event.startsAt.slice(8, 10);
  card.querySelector(".ticket-weekday").textContent = weekdayFormat.format(asDate(event.startsAt)).toUpperCase();
  card.querySelector(".event-area").textContent = areaText(event);
  card.querySelector(".event-title").textContent = event.title;
  card.querySelector(".event-when").textContent = dateText(event);
  card.querySelector(".event-venue").textContent = event.venue;
  card.querySelector(".event-price").textContent = priceText(event);
  const status = statusFor(event, now);
  const badge = card.querySelector(".status-pill");
  badge.textContent = states[status];
  badge.dataset.state = status;
  card.querySelector(".detail-button").setAttribute("aria-label", `${event.title} 상세`);
  fillTags(card.querySelector(".event-tags"), event);
  updateFavorite(card.querySelector(".favorite-button"), event, true);
  return card;
}

function setEmpty(hasFilters) {
  ui.emptyTitle.textContent = hasFilters ? "조건에 맞는 행사가 없어요" : {
    upcoming: "확인된 다음 일정이 없어요",
    archive: "지난 행사 기록이 없어요",
    saved: "아직 저장한 행사가 없어요",
  }[currentView];
  ui.emptyDescription.textContent = hasFilters ? "지역, 유형 또는 검색어를 바꿔보세요." : {
    upcoming: "지난 행사에서 어떤 파티가 열렸는지 살펴볼 수 있어요.",
    archive: "",
    saved: "관심 있는 행사에 별표를 눌러 모아보세요.",
  }[currentView];
  ui.emptyDescription.hidden = !ui.emptyDescription.textContent;
  ui.emptyAction.textContent = hasFilters ? "필터 초기화" : currentView === "upcoming" ? "지난 행사 보기" : "다가오는 행사 보기";
  ui.emptyAction.dataset.target = hasFilters ? "reset" : currentView === "upcoming" ? "archive" : "upcoming";
}

function render() {
  const now = Date.now();
  const region = ui.region.value;
  const query = ui.search.value.trim().toLocaleLowerCase("ko-KR");
  const hasFilters = category !== "all" || region !== "all" || Boolean(query);
  const result = events.filter(event => {
    if (currentView === "saved" && !saved.has(event.id)) return false;
    if (currentView === "archive" && !hasEnded(event, now)) return false;
    if (currentView === "upcoming" && hasEnded(event, now)) return false;
    if (category !== "all" && !event.tags.includes(category)) return false;
    if (region !== "all" && event.region !== region) return false;
    const searchable = [event.title, event.organizer, event.venue, event.region, event.district, ...event.tags.map(tag => tags[tag])];
    return searchable.join(" ").toLocaleLowerCase("ko-KR").includes(query);
  });
  const order = currentView === "archive" ? -1 : 1;
  result.sort((a, b) => order * (asDate(a.startsAt) - asDate(b.startsAt)));
  ui.list.replaceChildren(...result.map(event => eventCard(event, now)));
  ui.count.textContent = `${views[currentView]} ${result.length}건`;
  ui.savedCount.textContent = String(saved.size);
  ui.empty.hidden = result.length > 0;
  if (!result.length) setEmpty(hasFilters);
  for (const link of ui.links) {
    if (link.classList.contains("primary-button")) continue;
    if (link.dataset.view === currentView) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  for (const control of ui.controls) control.setAttribute("aria-pressed", String(control.dataset.category === category));
}

function toggleFavorite(event, restoreCardFocus) {
  const wasSaved = saved.delete(event.id);
  if (!wasSaved) saved.add(event.id);
  let persisted = true;
  try {
    localStorage.setItem(storageKey, JSON.stringify([...saved]));
  } catch {
    persisted = false;
  }
  ui.toast.textContent = wasSaved ? "저장함에서 뺐어요." : persisted ? "저장함에 담았어요." : "이 화면에서만 저장했어요.";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { ui.toast.textContent = ""; }, 2500);
  render();
  if (ui.dialog.open) updateFavorite(ui.detailSave, event, false);
  if (restoreCardFocus) focusCard(event.id, ".favorite-button");
}

function focusCard(id, selector) {
  const card = [...ui.list.children].find(item => item.dataset.eventId === id);
  (card?.querySelector(selector) || ui.heading).focus({ preventScroll: true });
}

function canRecruit(event) {
  return event.registration !== "cancelled" && !hasEnded(event, Date.now());
}

function readPosts(eventId) {
  try {
    const stored = JSON.parse(localStorage.getItem(boardStoragePrefix + eventId) || "[]");
    if (!Array.isArray(stored)) return [];
    return stored.filter(post => post && Object.hasOwn(postKinds, post.kind)
      && [post.id, post.name, post.message].every(value => typeof value === "string"));
  } catch {
    return [];
  }
}

function renderBoard(eventId) {
  const posts = readPosts(eventId);
  ui.boardPosts.replaceChildren(...posts.map(post => {
    const item = document.createElement("li");
    const meta = document.createElement("div");
    meta.className = "board-post-meta";
    const author = document.createElement("span");
    const kind = document.createElement("strong");
    kind.textContent = postKinds[post.kind];
    author.append(kind, document.createTextNode(post.name));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "삭제";
    remove.setAttribute("aria-label", `${post.name}의 ${postKinds[post.kind]} 글 삭제`);
    remove.dataset.postId = post.id;
    const message = document.createElement("p");
    message.textContent = post.message;
    meta.append(author, remove);
    item.append(meta, message);
    return item;
  }));
  ui.boardEmpty.hidden = posts.length > 0;
}

function updateBoardPrompt() {
  ui.boardMessage.placeholder = ui.boardKind.value === "companion"
    ? "예시 · 행사 시작 10분 전에 입구에서 같이 만나요."
    : "행사에 대한 질문이나 후기를 남겨 보세요.";
}

function savePosts(eventId, posts) {
  try {
    localStorage.setItem(boardStoragePrefix + eventId, JSON.stringify(posts));
  } catch {
    ui.boardFeedback.textContent = "브라우저 저장소에 접근할 수 없어요.";
    return false;
  }
  renderBoard(eventId);
  return true;
}

function showDetails(event) {
  openEventId = event.id;
  const status = statusFor(event, Date.now());
  ui.detailArea.textContent = [areaText(event), event.organizer].join(" / ");
  ui.detailTitle.textContent = event.title;
  fillTags(ui.detailTags, event);
  ui.detailDescription.textContent = event.description;
  ui.detailDate.textContent = `${event.startsAt.slice(0, 4)}년 ${dateText(event)}`;
  ui.detailVenue.textContent = [event.venue, event.address].filter(Boolean).join(" · ");
  ui.detailPrice.textContent = priceText(event);
  ui.detailRules.textContent = event.rules;
  ui.detailStatus.textContent = states[status];
  ui.detailNote.textContent = `${event.note} 출처 ${event.sourceName} · ${event.sourceKind} · ${event.checkedAt} 확인`;
  ui.detailSource.href = event.sourceUrl;
  ui.detailSource.firstElementChild.textContent = status === "announced" ? "공식 신청 정보 보기" : "출처 페이지 보기";
  updateFavorite(ui.detailSave, event, false);
  ui.boardForm.reset();
  const recruiting = canRecruit(event);
  ui.boardKind.options[0].disabled = !recruiting;
  ui.boardKind.value = recruiting ? "companion" : "comment";
  ui.boardDescription.textContent = recruiting
    ? "이 행사에 같이 갈 사람을 찾거나 질문을 남겨 보세요."
    : "이 행사에 대한 댓글을 남길 수 있어요.";
  ui.boardFeedback.textContent = "";
  updateBoardPrompt();
  renderBoard(event.id);
  ui.dialog.showModal();
  ui.dialog.scrollTop = 0;
}

function resetFilters() {
  ui.region.value = "all";
  ui.search.value = "";
  category = "all";
}

function changeView(scroll) {
  const matched = Object.keys(hashes).find(view => hashes[view] === location.hash);
  const nextView = matched || "upcoming";
  if (currentView !== nextView) resetFilters();
  currentView = nextView;
  render();
  if (scroll && matched) {
    ui.directory.scrollIntoView();
    ui.heading.focus({ preventScroll: true });
  }
}

function navigate(view) {
  if (location.hash === hashes[view]) changeView(true);
  else location.hash = hashes[view];
}

const regions = [...new Set(events.map(event => event.region))];
regions.sort((a, b) => (regionOrder.indexOf(a) + 1 || 999) - (regionOrder.indexOf(b) + 1 || 999) || a.localeCompare(b, "ko"));
for (const region of regions) ui.region.add(new Option(region, region));
const reviewed = document.querySelector("#checked-at");
reviewed.dateTime = catalog.lastReviewed;
reviewed.textContent = catalog.lastReviewed.replaceAll("-", ".");

for (const link of ui.links) link.addEventListener("click", event => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  navigate(link.dataset.view);
});
for (const control of ui.controls) control.addEventListener("click", () => {
  category = control.dataset.category;
  render();
});
ui.region.addEventListener("change", render);
ui.search.addEventListener("input", render);
ui.emptyAction.addEventListener("click", () => {
  if (ui.emptyAction.dataset.target === "reset") {
    resetFilters();
    render();
    ui.controls[0].focus();
  } else navigate(ui.emptyAction.dataset.target);
});
ui.list.addEventListener("click", event => {
  const button = event.target.closest("button");
  const card = button?.closest("[data-event-id]");
  if (!card) return;
  const selected = byId.get(card.dataset.eventId);
  if (button.matches(".favorite-button")) toggleFavorite(selected, true);
  else showDetails(selected);
});
ui.detailSave.addEventListener("click", () => toggleFavorite(byId.get(openEventId), false));
ui.boardKind.addEventListener("change", updateBoardPrompt);
ui.boardForm.addEventListener("submit", event => {
  event.preventDefault();
  if (!openEventId) return;
  const kind = ui.boardKind.value;
  const message = ui.boardMessage.value.trim();
  if (!message) {
    ui.boardFeedback.textContent = "내용을 입력해 주세요.";
    ui.boardMessage.focus();
    return;
  }
  if (kind === "companion" && !canRecruit(byId.get(openEventId))) {
    ui.boardKind.options[0].disabled = true;
    ui.boardKind.value = "comment";
    updateBoardPrompt();
    ui.boardFeedback.textContent = "동행 모집이 끝났어요. 댓글로 남길 수 있어요.";
    return;
  }
  const posts = readPosts(openEventId);
  const name = ui.boardName.value.trim() || "익명";
  const post = { id: crypto.randomUUID(), kind, name, message };
  if (savePosts(openEventId, [post, ...posts])) {
    ui.boardMessage.value = "";
    ui.boardFeedback.textContent = "이 브라우저에 글을 저장했어요.";
  }
});
ui.boardPosts.addEventListener("click", event => {
  const button = event.target.closest("[data-post-id]");
  if (!openEventId || !button) return;
  const remaining = readPosts(openEventId).filter(post => post.id !== button.dataset.postId);
  if (savePosts(openEventId, remaining)) {
    ui.boardFeedback.textContent = "글을 삭제했어요.";
    ui.boardMessage.focus();
  }
});
ui.dialog.addEventListener("close", () => {
  focusCard(openEventId, ".event-title");
  openEventId = undefined;
});
window.addEventListener("hashchange", () => changeView(true));
window.addEventListener("storage", event => {
  if (openEventId && (event.key === boardStoragePrefix + openEventId || event.key === null)) {
    renderBoard(openEventId);
  }
  if (event.key === storageKey || event.key === null) {
    saved = readSaved();
    render();
    if (ui.dialog.open) updateFavorite(ui.detailSave, byId.get(openEventId), false);
  }
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !ui.dialog.open) render();
});
changeView(Boolean(location.hash));
