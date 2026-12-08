"use strict";

function normalize(value) {
  return String(value || "").replace(/[\u00ba\u00b0]/g, "").normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function validLink(value) {
  try { return ["https:", "http:"].includes(new URL(value).protocol); }
  catch (_) { return false; }
}

function filterNotices(notices, options, timestamp) {
  const words = normalize(options.query).trim().split(/\s+/).filter(Boolean);
  const filtered = notices.filter(function (notice) {
    if (options.source !== "all" && notice.source !== options.source) return false;
    const eventTime = Date.parse(notice.event_at);
    if (!options.showPast && Number.isFinite(eventTime) && eventTime < timestamp) return false;
    const text = normalize([notice.title, notice.reference, notice.details].join(" "));
    const compact = text.replace(/[^a-z0-9]/g, "");
    return words.every(function (word) {
      return text.includes(word) || compact.includes(word.replace(/[^a-z0-9]/g, ""));
    });
  });
  return filtered.sort(function (a, b) {
    if (options.sort === "title") return a.title.localeCompare(b.title);
    if (options.sort === "newest") {
      const difference = (Date.parse(b.published_date) || 0) - (Date.parse(a.published_date) || 0);
      if (difference) return difference;
    } else {
      const difference = (Date.parse(a.event_at) || Infinity) - (Date.parse(b.event_at) || Infinity);
      if (Number.isFinite(difference) && difference) return difference;
      if (Number.isFinite(Date.parse(a.event_at)) !== Number.isFinite(Date.parse(b.event_at))) {
        return Number.isFinite(Date.parse(a.event_at)) ? -1 : 1;
      }
    }
    return a.title.localeCompare(b.title);
  });
}

function startDashboard() {
  let snapshot = null;
  let selectedSource = "all";
  let loading = false;
  const byId = function (id) { return document.getElementById(id); };
  const dateFormatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Maputo", day: "2-digit", month: "short", year: "numeric"
  });
  const timeFormatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Maputo", day: "2-digit", month: "short",
    year: "numeric", hour: "2-digit", minute: "2-digit"
  });
  function formatDate(value, withTime) {
    if (!value) return "Not listed";
    const date = new Date(value);
    return Number.isFinite(date.getTime())
      ? (withTime ? timeFormatter : dateFormatter).format(date) : "Not listed";
  }
  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function dateRow(label, text) {
    const row = element("div", "date-row");
    row.append(element("span", "", label), element("strong", "", text));
    return row;
  }
  function card(notice, source) {
    const article = element("article", "card");
    const top = element("div", "card-top");
    top.append(element("span", "source-badge source-" + notice.source, notice.source));
    const firstSeen = Date.parse(notice.first_seen);
    if (Number.isFinite(firstSeen) && Date.now() - firstSeen < 86400000) {
      top.append(element("span", "new-badge", "Recently added"));
    }
    article.append(top, element("p", "kind", notice.kind), element("h3", "", notice.title));
    if (notice.reference) article.append(element("p", "reference", notice.reference));
    const dates = element("div", "card-dates");
    dates.append(dateRow(notice.event_label || "Date", formatDate(notice.event_at, notice.event_time_known)));
    if (notice.published_date) dates.append(dateRow("Published", formatDate(notice.published_date)));
    article.append(dates);
    if (source && !source.available) article.append(element("p", "stale", "Saved result - source currently unavailable"));
    if (validLink(notice.url)) {
      const link = element("a", "notice-link", notice.kind === "Document" ? "Open document" : "View original notice");
      link.href = notice.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.append(element("span", "", "\u2197"));
      article.append(link);
    }
    return article;
  }
  function render() {
    if (!snapshot) return;
    const timestamp = Date.now();
    const notices = snapshot.notices;
    const sourceMap = {};
    snapshot.sources.forEach(function (source) { sourceMap[source.id] = source; });
    const results = filterNotices(notices, {
      source: selectedSource, query: byId("search").value,
      showPast: byId("show-past").checked, sort: byId("sort").value
    }, timestamp);
    const cards = byId("cards");
    cards.replaceChildren();
    results.forEach(function (notice) { cards.append(card(notice, sourceMap[notice.source])); });
    cards.setAttribute("aria-busy", "false");
    byId("empty").hidden = results.length !== 0;
    byId("results-count").textContent = results.length + " of " + notices.length + " notices";
    byId("stat-total").textContent = notices.length;
    byId("stat-upcoming").textContent = notices.filter(function (notice) {
      return Date.parse(notice.event_at) >= timestamp;
    }).length;
    const responding = snapshot.sources.filter(function (source) { return source.available; }).length;
    byId("stat-sources").textContent = responding + " / 3";
    byId("health-summary").textContent = responding === 3 ? "All sources checked successfully" : responding + " of 3 sources responding";
    byId("updated-at").textContent = formatDate(snapshot.updated_at, true);
    const statuses = byId("source-status");
    statuses.replaceChildren();
    snapshot.sources.forEach(function (source) {
      byId("count-" + source.id).textContent = notices.filter(function (notice) {
        return notice.source === source.id;
      }).length;
      const link = element("a", "source-health");
      if (validLink(source.url)) link.href = source.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      const title = element("strong", "", source.id);
      title.append(element("span", "health-label" + (source.available ? "" : " offline"),
        source.available ? "Connected" : "Unavailable"));
      link.append(title, element("small", "", source.last_success
        ? "Last success: " + formatDate(source.last_success, true) : "Awaiting first successful check"));
      statuses.append(link);
    });
    const stale = timestamp - Date.parse(snapshot.updated_at) > 7200000;
    const message = stale
      ? "These results have not been updated for over two hours. Check the original sources before relying on them."
      : responding < 3 ? "Some sources are unavailable. Previously saved results are shown where available." : "";
    byId("banner").textContent = message;
    byId("banner").hidden = !message;
  }
  async function refresh() {
    if (loading) return;
    loading = true;
    byId("refresh").disabled = true;
    try {
      const response = await fetch("data.json?t=" + Date.now(), { cache: "no-store" });
      if (!response.ok) throw new Error("Data unavailable");
      const data = await response.json();
      if (data.version !== 1 || !Array.isArray(data.notices) || !Array.isArray(data.sources)
          || data.sources.length !== 3 || !Number.isFinite(Date.parse(data.updated_at))) {
        throw new Error("Unexpected data format");
      }
      snapshot = data;
      render();
    } catch (_) {
      byId("banner").hidden = false;
      byId("banner").textContent = snapshot
        ? "Could not refresh right now. Your last loaded results are still displayed; we will try again automatically."
        : "Results are temporarily unavailable. This page will retry automatically. You can also use the original INS and UFSA websites.";
      byId("cards").setAttribute("aria-busy", "false");
      if (!snapshot) byId("results-count").textContent = "Waiting for results";
    } finally {
      loading = false;
      byId("refresh").disabled = false;
    }
  }
  byId("search").addEventListener("input", render);
  byId("sort").addEventListener("change", render);
  byId("show-past").addEventListener("change", render);
  byId("refresh").addEventListener("click", refresh);
  document.querySelectorAll("[data-source]").forEach(function (button) {
    button.addEventListener("click", function () {
      selectedSource = button.dataset.source;
      document.querySelectorAll("[data-source]").forEach(function (other) {
        const active = other === button;
        other.classList.toggle("active", active);
        other.setAttribute("aria-pressed", String(active));
      });
      render();
    });
  });
  byId("clear").addEventListener("click", function () {
    byId("search").value = "";
    byId("show-past").checked = false;
    document.querySelector('[data-source="all"]').click();
  });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) refresh(); });
  setInterval(function () { if (!document.hidden) refresh(); }, 60000);
  refresh();
}

if (typeof document !== "undefined") startDashboard();
if (typeof module !== "undefined") module.exports = { normalize: normalize, validLink: validLink, filterNotices: filterNotices };
