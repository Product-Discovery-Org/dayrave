"use strict";

const catalog = globalThis.DAYRAVE_CATALOG;
const events = catalog.events;
const byId = new Map(events.map(event => [event.id, event]));
const tags = {
  morning: "모닝 레이브", coffee: "커피 레이브", running: "러닝 레이브",
  "daytime-dj": "낮 DJ", "cafe-dj": "카페 DJ",
};
const views = { upcoming: "다가오는 행사", archive: "지난 행사", saved: "저장한 행사" };
const hashes = { upcoming: "#events", weekend: "#weekend", archive: "#archive", saved: "#saved" };
const states = {
  announced: "모집 중",
  closed: "신청 마감",
  unknown: "접수 확인 필요",
  cancelled: "취소",
  held: "개최 확인",
  past: "지난 공고",
};
const regionOrder = ["서울", "경기", "인천", "부산", "대전", "대구", "광주", "전북", "제주"];
const kst = "Asia/Seoul";
const dayMs = 24 * 60 * 60 * 1000;
const kstOffsetMs = 9 * 60 * 60 * 1000;
const dateFormat = new Intl.DateTimeFormat("ko-KR", { timeZone: kst, month: "long", day: "numeric", weekday: "long" });
const shortDateFormat = new Intl.DateTimeFormat("ko-KR", { timeZone: kst, month: "long", day: "numeric" });
const clockFormat = new Intl.DateTimeFormat("en-GB", { timeZone: kst, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const weekdayFormat = new Intl.DateTimeFormat("en-GB", { timeZone: kst, weekday: "short" });
const amountFormat = new Intl.NumberFormat("ko-KR");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

const ui = {
  list: document.querySelector("#event-list"),
  template: document.querySelector("#event-template"),
  directory: document.querySelector("#events"),
  heading: document.querySelector("#directory-title"),
  count: document.querySelector("#results-count"),
  region: document.querySelector("#region"),
  search: document.querySelector("#search"),
  links: document.querySelectorAll("[data-view]"),
  viewNotes: document.querySelectorAll("[data-view-note]"),
  weekendNote: document.querySelector("#weekend-note"),
  weekendDates: document.querySelector("#weekend-dates"),
  controls: document.querySelectorAll("[data-category]"),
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
  deadlineRow: document.querySelector("#detail-deadline-row"),
  deadline: document.querySelector("#detail-deadline"),
  detailVenue: document.querySelector("#detail-venue"),
  detailMap: document.querySelector("#detail-map"),
  detailAddress: document.querySelector("#detail-address"),
  detailPrice: document.querySelector("#detail-price"),
  detailRules: document.querySelector("#detail-rules"),
  detailAge: document.querySelector("#detail-age"),
  detailAlcohol: document.querySelector("#detail-alcohol"),
  detailStatus: document.querySelector("#detail-status"),
  detailNote: document.querySelector("#detail-note"),
  detailSource: document.querySelector("#detail-source"),
  sourceCredit: document.querySelector("#detail-source-credit"),
  detailSave: document.querySelector("#detail-save"),
  toast: document.querySelector("#toast"),
};
const storageKey = "dayrave:saved:v1";
const syncKey = "dayrave:saves-sync:v1";
let saved = readSaved();
let counts = {};
let syncing = false;
let currentView = "upcoming";
let weekendOnly = false;
let category = "all";
let openEventId;
let pointerStartedOnBackdrop = false;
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

function weekendStart(now) {
  const local = new Date(now + kstOffsetMs);
  const today = Math.floor((now + kstOffsetMs) / dayMs) * dayMs - kstOffsetMs;
  const weekday = local.getUTCDay();
  return today + (weekday === 0 ? -1 : 6 - weekday) * dayMs;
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
  if (event.timeKnown === false) {
    return event.startsAt === event.endsAt ? date : `${date} ~ ${dateFormat.format(asDate(event.endsAt))}`;
  }
  return `${date} · ${clockFormat.format(start)}–${clockFormat.format(asDate(event.endsAt))}`;
}

function priceText(event) {
  if (event.priceKrw === null) return "공식 공고에서 확인";
  if (event.priceKrw === 0) return "무료";
  return `${amountFormat.format(event.priceKrw)}원`;
}

function areaText(event) {
  return [event.region, event.district].filter(Boolean).join(" · ");
}

function eventPath(event) {
  return `/events/${event.id}/`;
}

function fillTags(element, event) {
  element.replaceChildren(...event.tags.map(tag => {
    const item = document.createElement("li");
    item.textContent = tags[tag];
    return item;
  }));
}

function updateFavorite(button, event) {
  const isSaved = saved.has(event.id);
  const label = isSaved ? "저장 취소" : "행사 저장";
  button.setAttribute("aria-pressed", String(isSaved));
  const countBadge = button.querySelector(".favorite-count");
  const count = countBadge ? counts[event.id] : undefined;
  const formattedCount = count === undefined ? "" : amountFormat.format(count);
  const totalLabel = formattedCount ? `전체 저장 ${formattedCount}건` : "";
  button.setAttribute("aria-label", totalLabel ? `${event.title} ${label} · ${totalLabel}` : `${event.title} ${label}`);
  if (countBadge) {
    countBadge.hidden = count === undefined;
    countBadge.textContent = formattedCount;
    button.title = totalLabel;
  }
  const labelElement = button.querySelector(".favorite-label");
  if (labelElement) labelElement.textContent = label;
}

function applySaveCounts(nextCounts) {
  counts = nextCounts;
  for (const card of ui.list.children) {
    updateFavorite(card.querySelector(".favorite-button"), byId.get(card.dataset.eventId));
  }
  if (ui.dialog.open) updateFavorite(ui.detailSave, byId.get(openEventId));
}

function readSyncState() {
  const stored = JSON.parse(localStorage.getItem(syncKey) || "null");
  if (stored?.browserId && stored.pending) return stored;

  // Import saved events from the version that only kept saves on this browser.
  const state = {
    browserId: crypto.randomUUID(),
    pending: Object.fromEntries([...saved].map(id => [id, true])),
  };
  localStorage.setItem(syncKey, JSON.stringify(state));
  return state;
}

async function saveRequest(options) {
  const response = await fetch("/api/saves", { signal: AbortSignal.timeout(8000), ...options });
  if (!response.ok) throw new Error("Save counts are unavailable");
  const data = await response.json();
  applySaveCounts(data.counts);
}

async function syncSaves() {
  if (syncing || !window.isSecureContext || location.protocol === "file:") return;
  syncing = true;
  async function flush() {
    let state;
    try {
      state = readSyncState();
    } catch {
      // Aggregate counts are still public when this browser blocks local storage.
      await saveRequest();
      return;
    }
    let entries = Object.entries(state.pending);
    if (!entries.length) {
      await saveRequest();
      state = readSyncState();
      entries = Object.entries(state.pending);
    }
    while (entries.length) {
      const changes = Object.fromEntries(entries.filter(([id]) => byId.has(id)));
      if (Object.keys(changes).length) {
        await saveRequest({
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ browserId: state.browserId, changes }),
        });
      }
      state = readSyncState();
      for (const [id, value] of entries) {
        if (state.pending[id] === value) delete state.pending[id];
      }
      localStorage.setItem(syncKey, JSON.stringify(state));
      entries = Object.entries(state.pending);
    }
  }
  try {
    if (navigator.locks) await navigator.locks.request(syncKey, flush);
    else await flush();
  } catch {
    // Keep unsent changes in the browser for the next toggle, visit or reconnect.
  } finally {
    syncing = false;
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
  const title = card.querySelector(".event-title");
  title.textContent = event.title;
  title.href = eventPath(event);
  card.querySelector(".event-when").textContent = dateText(event);
  card.querySelector(".event-price").textContent = priceText(event);
  const status = statusFor(event, now);
  const badge = card.querySelector(".status-pill");
  badge.textContent = states[status];
  badge.dataset.state = status;
  fillTags(card.querySelector(".event-tags"), event);
  updateFavorite(card.querySelector(".favorite-button"), event);
  return card;
}

function setEmpty(hasFilters) {
  if (weekendOnly && !hasFilters) {
    ui.emptyTitle.textContent = "이번 주말에 확인된 행사가 없어요";
    ui.emptyDescription.textContent = "다른 날짜의 일정도 살펴보세요.";
    ui.emptyDescription.hidden = false;
    ui.emptyAction.textContent = "다가오는 행사 보기";
    ui.emptyAction.dataset.target = "upcoming";
    return;
  }
  ui.emptyTitle.textContent = hasFilters ? "조건에 맞는 행사가 없어요" : {
    upcoming: "확인된 다음 일정이 없어요",
    archive: "지난 행사 기록이 없어요",
    saved: "아직 저장한 행사가 없어요",
  }[currentView];
  ui.emptyDescription.textContent = hasFilters ? "지역, 유형 또는 검색어를 바꿔보세요." : {
    upcoming: "지난 행사에서 어떤 파티가 열렸는지 살펴볼 수 있어요.",
    archive: "",
    saved: "관심 있는 행사에 하트를 눌러 모아보세요.",
  }[currentView];
  ui.emptyDescription.hidden = !ui.emptyDescription.textContent;
  ui.emptyAction.textContent = hasFilters ? "필터 초기화" : currentView === "upcoming" ? "지난 행사 보기" : "다가오는 행사 보기";
  ui.emptyAction.dataset.target = hasFilters ? "reset" : currentView === "upcoming" ? "archive" : "upcoming";
}

function render({ animate = false } = {}) {
  const now = Date.now();
  const region = ui.region.value;
  const query = ui.search.value.trim().toLocaleLowerCase("ko-KR");
  const hasFilters = category !== "all" || region !== "all" || Boolean(query);
  const saturday = weekendOnly ? weekendStart(now) : null;
  ui.weekendNote.hidden = !weekendOnly;
  if (weekendOnly) {
    const sunday = saturday + dayMs;
    ui.weekendDates.textContent = `이번 주말 · ${shortDateFormat.format(saturday)}~${shortDateFormat.format(sunday)}`;
  }
  const result = events.filter(event => {
    if (currentView === "saved" && !saved.has(event.id)) return false;
    if (currentView === "archive" && !hasEnded(event, now)) return false;
    if (currentView === "upcoming" && hasEnded(event, now)) return false;
    if (weekendOnly && (event.registration === "cancelled" || hasEnded(event, saturday)
        || asDate(event.startsAt).getTime() >= saturday + 2 * dayMs)) return false;
    if (category !== "all" && !event.tags.includes(category)) return false;
    if (region !== "all" && event.region !== region) return false;
    const searchable = [event.title, event.organizer, event.venue, event.address, event.region, event.district, ...event.tags.map(tag => tags[tag])];
    return searchable.join(" ").toLocaleLowerCase("ko-KR").includes(query);
  });
  const order = currentView === "archive" ? -1 : 1;
  result.sort((a, b) => {
    if (currentView === "upcoming") {
      const closedOrder = Number(statusFor(a, now) === "closed") - Number(statusFor(b, now) === "closed");
      if (closedOrder) return closedOrder;
    }
    return order * (asDate(a.startsAt) - asDate(b.startsAt));
  });
  ui.list.classList.toggle("is-updating", animate);
  ui.list.replaceChildren(...result.map(event => eventCard(event, now)));
  const resultCount = `${amountFormat.format(result.length)}건`;
  ui.count.textContent = `${weekendOnly ? "이번 주말 행사" : views[currentView]} ${resultCount}`;
  ui.empty.hidden = result.length > 0;
  if (!result.length) setEmpty(hasFilters);
  const upcomingTotal = events.filter(event => !hasEnded(event, now)).length;
  const totals = { upcoming: upcomingTotal, archive: events.length - upcomingTotal, saved: saved.size };
  for (const link of ui.links) {
    const badge = link.querySelector(".view-count");
    if (!badge) continue;
    const view = link.dataset.view;
    const active = view === currentView;
    badge.textContent = active ? resultCount : `${amountFormat.format(totals[view])}건`;
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  for (const note of ui.viewNotes) note.hidden = note.dataset.viewNote !== currentView;
  for (const control of ui.controls) control.setAttribute("aria-pressed", String(control.dataset.category === category));
}

function trackEventAction(name, eventId) {
  if (eventId) window.gtag?.("event", name, { dayrave_event_id: eventId });
}

function toggleFavorite(event, restoreCardFocus) {
  let syncState;
  try {
    if (window.isSecureContext && location.protocol !== "file:") syncState = readSyncState();
  } catch {
    // The save can still work in memory when storage is unavailable.
  }
  const wasSaved = saved.delete(event.id);
  if (!wasSaved) saved.add(event.id);
  let persisted = true;
  try {
    localStorage.setItem(storageKey, JSON.stringify([...saved]));
    if (syncState) {
      syncState.pending[event.id] = !wasSaved;
      localStorage.setItem(syncKey, JSON.stringify(syncState));
    }
  } catch {
    persisted = false;
  }
  ui.toast.textContent = wasSaved ? "저장함에서 뺐어요." : persisted ? "저장함에 담았어요." : "이 화면에서만 저장했어요.";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { ui.toast.textContent = ""; }, 2500);
  render();
  if (ui.dialog.open) updateFavorite(ui.detailSave, event);
  const button = restoreCardFocus ? focusCard(event.id, ".favorite-button") : ui.detailSave;
  if (!wasSaved && persisted) trackEventAction("event_save", event.id);
  if (!wasSaved && !reducedMotion.matches) {
    button?.querySelector(".favorite-heart")?.animate(
      [{ transform: "scale(.86)" }, { transform: "scale(1.2)", offset: .58 }, { transform: "scale(1)" }],
      { duration: 270, easing: "ease-out" },
    );
  }
  void syncSaves();
}

function focusCard(id, selector) {
  const card = [...ui.list.children].find(item => item.dataset.eventId === id);
  const button = card?.querySelector(selector);
  (button || ui.heading).focus({ preventScroll: true });
  return button;
}

function showDetails(event) {
  openEventId = event.id;
  const status = statusFor(event, Date.now());
  ui.detailArea.textContent = [areaText(event), event.organizer].join(" / ");
  ui.detailTitle.textContent = event.title;
  fillTags(ui.detailTags, event);
  ui.detailDescription.textContent = event.description;
  ui.detailDate.textContent = `${event.startsAt.slice(0, 4)}년 ${dateText(event)}`;
  ui.deadlineRow.hidden = !event.deadline;
  if (event.deadline) {
    const deadline = asDate(event.deadline);
    ui.deadline.dateTime = event.deadline;
    ui.deadline.textContent = dateFormat.format(deadline)
      + (event.deadline.length > 10 ? ` ${clockFormat.format(deadline)}` : "");
  }
  const address = event.address?.trim();
  const venue = event.venue?.trim();
  ui.detailVenue.textContent = venue === address ? "" : venue || "";
  ui.detailAddress.textContent = address || "";
  ui.detailMap.hidden = !address;
  if (address) {
    const mapPath = event.kakaoPlaceId ? `map/${event.kakaoPlaceId}` : `search/${encodeURIComponent(address)}`;
    ui.detailMap.href = `https://map.kakao.com/link/${mapPath}`;
  } else {
    ui.detailMap.removeAttribute("href");
  }
  ui.detailPrice.textContent = priceText(event);
  ui.detailRules.textContent = event.rules;
  ui.detailAge.textContent = event.agePolicy ?? "공식 공고에서 확인";
  ui.detailAlcohol.textContent = event.alcoholPolicy ?? "공식 공고에서 확인";
  ui.detailStatus.textContent = states[status];
  ui.detailNote.textContent = event.note || "";
  ui.detailNote.hidden = !event.note;
  ui.sourceCredit.textContent = `출처 · ${event.sourceName} · ${event.sourceKind}`;
  ui.detailSource.href = event.sourceUrl;
  ui.detailSource.firstElementChild.textContent = status === "announced" ? "공식 신청 정보 보기" : "원문 보기";
  updateFavorite(ui.detailSave, event);
  ui.dialog.showModal();
  ui.dialog.scrollTop = 0;
  trackEventAction("event_detail_open", event.id);
}

function resetFilters() {
  ui.region.value = "all";
  ui.search.value = "";
  category = "all";
}

function isEventBackdrop(event) {
  if (event.target !== ui.dialog) return false;
  const { left, top, right, bottom } = ui.dialog.getBoundingClientRect();
  return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom;
}

function changeView(scroll) {
  const matched = Object.keys(hashes).find(view => hashes[view] === location.hash);
  const nextWeekend = matched === "weekend";
  const nextView = nextWeekend ? "upcoming" : matched || "upcoming";
  if (currentView !== nextView || weekendOnly !== nextWeekend) resetFilters();
  currentView = nextView;
  weekendOnly = nextWeekend;
  render({ animate: true });
  if (scroll && matched) {
    ui.directory.scrollIntoView();
    ui.heading.focus({ preventScroll: true });
  }
}

function navigate(view) {
  if (location.hash === hashes[view]) changeView(true);
  else location.hash = hashes[view];
}

function setupHeroCarousel() {
  const carousel = document.querySelector("#hero-carousel");
  const controls = carousel.querySelector(".carousel-controls");
  const slides = [...carousel.querySelectorAll(".hero-image")];
  const dots = [...controls.querySelectorAll(".carousel-dot")];
  const toggle = controls.querySelector(".carousel-toggle");
  let activeIndex = 0;
  let playing = !reducedMotion.matches;
  let inView = false;
  let hovered = false;
  let timer;

  function showSlide(index) {
    activeIndex = index;
    slides.forEach((slide, position) => {
      const active = position === activeIndex;
      slide.classList.toggle("is-active", active);
      slide.setAttribute("aria-hidden", String(!active));
      dots[position].setAttribute("aria-pressed", String(active));
    });
  }

  function schedule() {
    clearTimeout(timer);
    if (!playing || !inView || hovered || document.hidden) return;
    timer = setTimeout(() => {
      showSlide((activeIndex + 1) % slides.length);
      schedule();
    }, 6500);
  }

  function setPlaying(value) {
    playing = value;
    toggle.dataset.paused = String(!playing);
    toggle.setAttribute("aria-label", playing ? "사진 자동 전환 멈추기" : "사진 자동 전환 재생");
    schedule();
  }

  dots.forEach((dot, index) => dot.addEventListener("click", () => {
    setPlaying(false);
    showSlide(index);
  }));
  toggle.addEventListener("click", () => setPlaying(!playing));
  carousel.addEventListener("focusin", event => {
    if (event.target.matches(":focus-visible")) setPlaying(false);
  });
  carousel.addEventListener("pointerenter", event => {
    hovered = event.pointerType === "mouse";
    schedule();
  });
  carousel.addEventListener("pointerleave", () => {
    hovered = false;
    schedule();
  });
  document.addEventListener("visibilitychange", schedule);
  reducedMotion.addEventListener("change", event => {
    if (event.matches) setPlaying(false);
  });
  new IntersectionObserver(([entry]) => {
    inView = entry.intersectionRatio >= .2;
    schedule();
  }, { threshold: .2 }).observe(carousel);

  controls.hidden = false;
  setPlaying(playing);
}

function setupReportForm() {
  const dialog = document.querySelector("#report-dialog");
  const form = document.querySelector("#report-form");
  const input = document.querySelector("#report-url");
  const status = document.querySelector("#report-status");
  const submit = form.querySelector("button[type=submit]");

  function showStatus(message, error = false) {
    status.toggleAttribute("data-error", error);
    status.textContent = message;
  }

  document.querySelector("#open-report").addEventListener("click", () => dialog.showModal());
  input.addEventListener("input", () => showStatus(""));
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (submit.disabled) return;
    if (location.protocol === "file:") {
      showStatus("제보는 dayrave.click에서 보낼 수 있어요.", true);
      return;
    }

    submit.disabled = true;
    input.readOnly = true;
    showStatus("제보를 보내고 있어요.");
    try {
      const response = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: input.value }),
        signal: AbortSignal.timeout(12000),
      });
      if (response.status === 400) {
        showStatus("https://로 시작하는 공개 공고 링크를 입력해 주세요.", true);
        input.focus();
        return;
      }
      if (!response.ok) throw new Error("Event report request failed");
      const { status: result } = await response.json();
      form.reset();
      showStatus(result === "duplicate" ? "이미 접수된 공고 링크예요." : "제보를 받았어요. 원문을 확인할게요.");
    } catch {
      showStatus("제보를 보내지 못했어요. 잠시 후 다시 시도해 주세요.", true);
    } finally {
      submit.disabled = false;
      input.readOnly = false;
    }
  });
}

const regions = [...new Set(events.map(event => event.region))];
regions.sort((a, b) => (regionOrder.indexOf(a) + 1 || 999) - (regionOrder.indexOf(b) + 1 || 999) || a.localeCompare(b, "ko"));
for (const region of regions) ui.region.add(new Option(region, region));
for (const link of ui.links) link.addEventListener("click", event => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  navigate(link.dataset.view);
});
for (const control of ui.controls) control.addEventListener("click", () => {
  category = control.dataset.category;
  render({ animate: true });
});
ui.region.addEventListener("change", () => render({ animate: true }));
ui.search.addEventListener("input", render);
ui.emptyAction.addEventListener("click", () => {
  if (ui.emptyAction.dataset.target === "reset") {
    resetFilters();
    render({ animate: true });
    ui.controls[0].focus();
  } else navigate(ui.emptyAction.dataset.target);
});
ui.list.addEventListener("click", event => {
  const card = event.target.closest("[data-event-id]");
  if (!card) return;
  const selected = byId.get(card.dataset.eventId);
  if (event.target.closest(".favorite-button")) toggleFavorite(selected, true);
  else {
    if (event.target.closest(".event-title") && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
    event.preventDefault();
    showDetails(selected);
  }
});
ui.detailSave.addEventListener("click", () => toggleFavorite(byId.get(openEventId), false));
ui.detailMap.addEventListener("click", () => trackEventAction("event_map_click", openEventId));
ui.detailSource.addEventListener("click", () => trackEventAction("official_link_click", openEventId));
ui.dialog.addEventListener("pointerdown", event => {
  pointerStartedOnBackdrop = isEventBackdrop(event);
});
ui.dialog.addEventListener("click", event => {
  if (pointerStartedOnBackdrop && isEventBackdrop(event)) ui.dialog.close();
  pointerStartedOnBackdrop = false;
});
ui.dialog.addEventListener("close", () => {
  pointerStartedOnBackdrop = false;
  focusCard(openEventId, ".event-title");
  openEventId = undefined;
});
window.addEventListener("hashchange", () => changeView(true));
window.addEventListener("storage", event => {
  if (event.key === storageKey || event.key === null) {
    saved = readSaved();
    render();
    if (ui.dialog.open) updateFavorite(ui.detailSave, byId.get(openEventId));
    void syncSaves();
  }
});
window.addEventListener("online", syncSaves);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  if (!ui.dialog.open) render();
  void syncSaves();
});
setupHeroCarousel();
setupReportForm();
changeView(Boolean(location.hash));
void syncSaves();
