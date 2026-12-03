globalThis.DAYRAVE_EVENT_STATE = (() => {
  const states = {
    announced: "모집 중",
    closed: "신청 마감",
    unknown: "접수 확인 필요",
    cancelled: "취소",
    held: "개최 확인",
    past: "지난 공고",
  };

  const dayMs = 24 * 60 * 60 * 1000;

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

  function isUpcomingMorningEvent(event, now) {
    return !hasEnded(event, now) && event.registration !== "cancelled" && event.registration !== "held";
  }

  const morningStatusOrder = { announced: 0, unknown: 1, closed: 2 };

  function compareMorningUpcoming(a, b, now) {
    const statusOrder = morningStatusOrder[statusFor(a, now)] - morningStatusOrder[statusFor(b, now)];
    return statusOrder || asDate(a.startsAt) - asDate(b.startsAt);
  }

  return { asDate, compareMorningUpcoming, dayMs, hasEnded, isUpcomingMorningEvent, states, statusFor };
})();
