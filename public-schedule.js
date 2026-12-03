"use strict";

(() => {
  const { asDate, compareMorningUpcoming, isUpcomingMorningEvent, states, statusFor } = globalThis.DAYRAVE_EVENT_STATE;
  const detail = document.querySelector(".public-event");
  const upcoming = document.querySelector("#upcoming-morning");
  const archive = document.querySelector("#past-morning");
  const allCards = upcoming ? [...upcoming.children, ...archive.children] : [];

  function refreshStatus(element, now) {
    const badge = element.querySelector(".status-pill");
    const status = statusFor(element.dataset, now);
    if (badge.dataset.state !== status) {
      badge.dataset.state = status;
      badge.textContent = states[status];
    }
    return status;
  }

  function updateList(list, items) {
    if (list.children.length !== items.length || items.some((item, index) => item !== list.children[index])) {
      for (const item of items) list.append(item);
    }
  }

  function refresh() {
    const now = Date.now();
    if (detail) {
      const status = refreshStatus(detail, now);
      const link = detail.querySelector("[data-official-event]");
      const isOpen = status === "announced";
      const label = isOpen ? "공식 신청 정보 보기" : "공식 공고 보기";
      if (link.textContent !== label) link.textContent = label;
      link.classList.toggle("primary-button", isOpen);
      link.classList.toggle("secondary-button", !isOpen);
      return;
    }
    if (!upcoming) return;
    const nextCards = [];
    const oldCards = [];
    for (const card of allCards) {
      refreshStatus(card, now);
      (isUpcomingMorningEvent(card.dataset, now) ? nextCards : oldCards).push(card);
    }
    nextCards.sort((a, b) => compareMorningUpcoming(a.dataset, b.dataset, now));
    oldCards.sort((a, b) => asDate(b.dataset.startsAt) - asDate(a.dataset.startsAt));
    updateList(upcoming, nextCards);
    updateList(archive, oldCards);
    document.querySelector("#empty-morning").hidden = nextCards.length > 0;
    document.querySelector("#morning-archive").hidden = oldCards.length === 0;
  }

  refresh();
  window.addEventListener("pageshow", event => { if (event.persisted) refresh(); });
})();
