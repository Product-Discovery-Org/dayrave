"use strict";

window.va = window.va || function () {
  (window.vaq = window.vaq || []).push(arguments);
};

if (location.hostname === "dayrave.click") {
  const measurementId = "G-EZY20E1685";
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  window.gtag("js", new Date());
  window.gtag("config", measurementId, {
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });

  const googleTag = document.createElement("script");
  googleTag.async = true;
  googleTag.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
  document.head.append(googleTag);

  const officialLink = document.querySelector("[data-official-event]");
  officialLink?.addEventListener("click", () => {
    window.gtag("event", "official_link_click", { dayrave_event_id: officialLink.dataset.officialEvent });
  });
}
