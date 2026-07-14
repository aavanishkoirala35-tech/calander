/* ==========================================================================
   MERIDIAN — app.js
   A small, self-contained calendar + time ledger.
   Data lives in localStorage under STORAGE_KEY; data.json is only the seed
   used the very first time the app runs (and a reference export shape).
   ========================================================================== */

const STORAGE_KEY = "meridian-data";

const SEED_DATA = {
  categories: [
    { id: "cat-work",   name: "Work",      color: "#2F6D5B" },
    { id: "cat-life",   name: "Personal",  color: "#C97A3D" },
    { id: "cat-health", name: "Health",    color: "#6B4E71" },
    { id: "cat-study",  name: "Learning",  color: "#3E6E8E" },
    { id: "cat-social", name: "Social",    color: "#B5495B" }
  ],
  events: [
    { id: "evt-1", title: "Team standup", date: todayISO(), start: "09:00", end: "09:15", allDay: false, categoryId: "cat-work", notes: "Quick sync on sprint progress.", repeat: "daily" },
    { id: "evt-2", title: "Deep work block", date: todayISO(), start: "10:00", end: "12:30", allDay: false, categoryId: "cat-work", notes: "No meetings — writing the quarterly plan.", repeat: "none" },
    { id: "evt-3", title: "Gym", date: todayISO(), start: "17:30", end: "18:30", allDay: false, categoryId: "cat-health", notes: "Legs day.", repeat: "weekly" },
    { id: "evt-4", title: "Read: Design of Everyday Things", date: addDaysISO(todayISO(), 1), start: "20:00", end: "21:00", allDay: false, categoryId: "cat-study", notes: "", repeat: "none" },
    { id: "evt-5", title: "Dinner with Priya", date: addDaysISO(todayISO(), 2), start: "19:00", end: "21:00", allDay: false, categoryId: "cat-social", notes: "That new place near Patan.", repeat: "none" },
    { id: "evt-6", title: "Dentist appointment", date: addDaysISO(todayISO(), 3), start: "11:00", end: "12:00", allDay: false, categoryId: "cat-health", notes: "", repeat: "none" },
    { id: "evt-7", title: "Family trip", date: addDaysISO(todayISO(), 4), start: "00:00", end: "23:59", allDay: true, categoryId: "cat-life", notes: "Weekend trip.", repeat: "none" }
  ]
};

// ---------------------------------------------------------------------------
// Date helpers
// ---------------------------------------------------------------------------
function todayISO() { return isoDate(new Date()); }
function isoDate(d) {
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}
function pad(n) { return String(n).padStart(2, "0"); }
function parseISO(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function addDaysISO(iso, n) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return isoDate(d);
}
function startOfWeek(d) {
  const x = new Date(d);
  x.setDate(x.getDate() - x.getDay());
  x.setHours(0,0,0,0);
  return x;
}
function toMinutes(t) {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}
function minutesToLabel(mins) {
  const h = Math.floor(mins / 60), m = mins % 60;
  const suffix = h < 12 ? "AM" : "PM";
  let h12 = h % 12; if (h12 === 0) h12 = 12;
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${pad(m)} ${suffix}`;
}
function fmtTime(t) {
  const [h, m] = t.split(":").map(Number);
  const suffix = h < 12 ? "AM" : "PM";
  let h12 = h % 12; if (h12 === 0) h12 = 12;
  return m === 0 ? `${h12}${suffix}` : `${h12}:${pad(m)}${suffix}`;
}
function durationHM(startMin, endMin) {
  const mins = Math.max(0, endMin - startMin);
  return { h: Math.floor(mins / 60), m: mins % 60, total: mins };
}
function fmtHM(mins) {
  const h = Math.floor(mins / 60), m = Math.round(mins % 60);
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}
const DOW = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const DOW_FULL = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
const MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
let storageAvailable = true;

let DB;
let state = {
  view: "month",
  cursor: new Date(),        // date currently focused, drives month/week/day + mini-cal
  miniCursor: new Date(),    // month shown in the mini calendar (can differ while browsing)
  selectedDate: todayISO(),
  hiddenCats: new Set(),
  editingId: null,
};
DB = loadDB();

// Storage can be unavailable (blocked cookies, sandboxed preview iframes, etc).
// Every call is wrapped so a storage failure never stops the rest of the app
// from initializing — it just quietly falls back to in-memory data for that
// session instead of persisting.

function loadDB() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.categories) && Array.isArray(parsed.events)) return parsed;
    }
  } catch (e) {
    storageAvailable = false; /* fall through to seed */
  }
  const seed = JSON.parse(JSON.stringify(SEED_DATA));
  saveDB(seed);
  return seed;
}
function saveDB(db) {
  DB = db || DB;
  if (!storageAvailable) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(DB));
  } catch (e) {
    storageAvailable = false;
  }
}
function catById(id) { return DB.categories.find(c => c.id === id); }
function visibleEvents() {
  return DB.events.filter(e => !state.hiddenCats.has(e.categoryId));
}
function eventsOnDate(iso, source) {
  return (source || visibleEvents()).filter(e => e.date === iso);
}
function uid() { return "evt-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

// Sum minutes tracked on a given date, grouped by categoryId. Timed events only
// (all-day items represent the whole day rather than a slice of it, so they're
// excluded from the hour math but still shown as chips).
function dayTotals(iso, source) {
  const evs = eventsOnDate(iso, source).filter(e => !e.allDay);
  const totals = {};
  let grand = 0;
  evs.forEach(e => {
    const mins = Math.max(0, toMinutes(e.end) - toMinutes(e.start));
    totals[e.categoryId] = (totals[e.categoryId] || 0) + mins;
    grand += mins;
  });
  return { totals, grand };
}

// ---------------------------------------------------------------------------
// DOM refs
// ---------------------------------------------------------------------------
const $ = sel => document.querySelector(sel);
const els = {
  periodTitle: $("#periodTitle"),
  viewSwitch: $("#viewSwitch"),
  monthGrid: $("#monthGrid"),
  weekHeader: $("#weekHeader"),
  weekAllDay: $("#weekAllDay"),
  weekBody: $("#weekBody"),
  dayHeader: $("#dayHeader"),
  dayAllDay: $("#dayAllDay"),
  dayBody: $("#dayBody"),
  dayLedgerPanel: $("#dayLedgerPanel"),
  insightsWrap: $("#insightsWrap"),
  miniGrid: $("#miniGrid"),
  miniLabel: $("#miniLabel"),
  catList: $("#catList"),
  todayTotal: $("#todayTotal"),
  todayStack: $("#todayStack"),
  overlay: $("#overlay"),
  toast: $("#toast"),
};

const HOUR_H = 52; // px per hour in time grids

// ---------------------------------------------------------------------------
// View switching / navigation
// ---------------------------------------------------------------------------
document.querySelectorAll(".view-switch button").forEach(btn => {
  btn.addEventListener("click", () => setView(btn.dataset.view));
});
function setView(v) {
  state.view = v;
  document.querySelectorAll(".view-switch button").forEach(b => b.classList.toggle("active", b.dataset.view === v));
  document.querySelectorAll(".view").forEach(el => el.classList.remove("active"));
  $("#view-" + v).classList.add("active");
  renderAll();
}

$("#btnPrev").addEventListener("click", () => step(-1));
$("#btnNext").addEventListener("click", () => step(1));
$("#btnToday").addEventListener("click", () => { state.cursor = new Date(); state.miniCursor = new Date(); state.selectedDate = todayISO(); renderAll(); });

function step(dir) {
  const c = new Date(state.cursor);
  if (state.view === "month") c.setMonth(c.getMonth() + dir);
  else if (state.view === "week") c.setDate(c.getDate() + dir * 7);
  else if (state.view === "day") c.setDate(c.getDate() + dir);
  else { c.setMonth(c.getMonth() + dir); } // insights/guide just move a month for context
  state.cursor = c;
  renderAll();
}

// ---------------------------------------------------------------------------
// Render dispatch
// ---------------------------------------------------------------------------
function renderAll() {
  renderPeriodTitle();
  renderMiniCal();
  renderCatList();
  renderTodayLedger();
  if (state.view === "month") renderMonth();
  if (state.view === "week") renderWeek();
  if (state.view === "day") renderDay();
  if (state.view === "insights") renderInsights();
  if (state.view === "guide") renderGuideExtras();
}

function renderPeriodTitle() {
  const c = state.cursor;
  if (state.view === "month") {
    els.periodTitle.textContent = `${MONTH_NAMES[c.getMonth()]} ${c.getFullYear()}`;
  } else if (state.view === "week") {
    const s = startOfWeek(c), e = new Date(s); e.setDate(e.getDate() + 6);
    const sameMonth = s.getMonth() === e.getMonth();
    els.periodTitle.textContent = sameMonth
      ? `${MONTH_NAMES[s.getMonth()]} ${s.getDate()}–${e.getDate()}, ${e.getFullYear()}`
      : `${MONTH_NAMES[s.getMonth()]} ${s.getDate()} – ${MONTH_NAMES[e.getMonth()]} ${e.getDate()}, ${e.getFullYear()}`;
  } else if (state.view === "day") {
    els.periodTitle.textContent = `${DOW_FULL[c.getDay()]}, ${MONTH_NAMES[c.getMonth()]} ${c.getDate()}, ${c.getFullYear()}`;
  } else if (state.view === "insights") {
    els.periodTitle.textContent = `Insights — ${MONTH_NAMES[c.getMonth()]} ${c.getFullYear()}`;
  } else {
    els.periodTitle.textContent = "Guide";
  }
}

// ---------------------------------------------------------------------------
// Sidebar: mini calendar
// ---------------------------------------------------------------------------
function renderMiniCal() {
  const mc = state.miniCursor;
  els.miniLabel.textContent = `${MONTH_NAMES[mc.getMonth()].slice(0,3).toUpperCase()} ${mc.getFullYear()}`;
  els.miniGrid.innerHTML = "";
  DOW.forEach(d => {
    const el = document.createElement("div");
    el.className = "dow"; el.textContent = d[0];
    els.miniGrid.appendChild(el);
  });
  const first = new Date(mc.getFullYear(), mc.getMonth(), 1);
  const gridStart = new Date(first); gridStart.setDate(gridStart.getDate() - first.getDay());
  const todayIso = todayISO();
  for (let i = 0; i < 42; i++) {
    const d = new Date(gridStart); d.setDate(d.getDate() + i);
    const iso = isoDate(d);
    const el = document.createElement("div");
    el.className = "day";
    if (d.getMonth() !== mc.getMonth()) el.classList.add("muted");
    if (iso === todayIso) el.classList.add("today");
    if (iso === state.selectedDate) el.classList.add("selected");
    el.textContent = d.getDate();
    el.addEventListener("click", () => {
      state.cursor = d;
      state.selectedDate = iso;
      if (state.view === "guide" || state.view === "insights") setView("day");
      else if (state.view === "month") { state.miniCursor = new Date(d.getFullYear(), d.getMonth(), 1); renderAll(); }
      else renderAll();
    });
    els.miniGrid.appendChild(el);
  }
}
$("#miniPrev").addEventListener("click", () => { const c = state.miniCursor; state.miniCursor = new Date(c.getFullYear(), c.getMonth() - 1, 1); renderMiniCal(); });
$("#miniNext").addEventListener("click", () => { const c = state.miniCursor; state.miniCursor = new Date(c.getFullYear(), c.getMonth() + 1, 1); renderMiniCal(); });

// keep mini-cal month synced when the main cursor moves in month view
function syncMiniToCursor() {
  state.miniCursor = new Date(state.cursor.getFullYear(), state.cursor.getMonth(), 1);
}

// ---------------------------------------------------------------------------
// Sidebar: categories + today's ledger
// ---------------------------------------------------------------------------
function renderCatList() {
  els.catList.innerHTML = "";
  const totalsToday = dayTotals(todayISO(), DB.events).totals;
  DB.categories.forEach(cat => {
    const row = document.createElement("div");
    row.className = "cat-row" + (state.hiddenCats.has(cat.id) ? " off" : "");
    const mins = totalsToday[cat.id] || 0;
    row.innerHTML = `
      <span class="cat-swatch" style="background:${cat.color}"></span>
      <span class="cat-name">${escapeHTML(cat.name)}</span>
      <span class="cat-hours">${mins ? fmtHM(mins) : ""}</span>
    `;
    row.addEventListener("click", () => {
      if (state.hiddenCats.has(cat.id)) state.hiddenCats.delete(cat.id);
      else state.hiddenCats.add(cat.id);
      renderAll();
    });
    els.catList.appendChild(row);
  });
}

function renderTodayLedger() {
  const iso = todayISO();
  const { totals, grand } = dayTotals(iso, DB.events);
  els.todayTotal.textContent = fmtHM(grand);
  els.todayStack.innerHTML = "";
  if (grand === 0) return;
  DB.categories.forEach(cat => {
    const mins = totals[cat.id];
    if (!mins) return;
    const span = document.createElement("span");
    span.style.width = (mins / grand * 100) + "%";
    span.style.background = cat.color;
    els.todayStack.appendChild(span);
  });
}

// ---------------------------------------------------------------------------
// Month view
// ---------------------------------------------------------------------------
function renderMonth() {
  syncMiniToCursor();
  const c = state.cursor;
  const first = new Date(c.getFullYear(), c.getMonth(), 1);
  const gridStart = new Date(first); gridStart.setDate(gridStart.getDate() - first.getDay());
  const todayIso = todayISO();
  const evs = visibleEvents();

  els.monthGrid.innerHTML = "";
  DOW_FULL.forEach(d => {
    const el = document.createElement("div");
    el.className = "month-dow";
    el.textContent = d;
    els.monthGrid.appendChild(el);
  });

  for (let i = 0; i < 42; i++) {
    const d = new Date(gridStart); d.setDate(d.getDate() + i);
    const iso = isoDate(d);
    const outside = d.getMonth() !== c.getMonth();
    const cell = document.createElement("div");
    cell.className = "month-cell" + (outside ? " outside" : "") + (iso === todayIso ? " today" : "");

    const dayEvents = eventsOnDate(iso, evs).sort((a, b) => (a.allDay ? -1 : 0) - (b.allDay ? -1 : 0) || a.start.localeCompare(b.start));
    const shown = dayEvents.slice(0, 3);
    const extra = dayEvents.length - shown.length;

    let chipsHTML = shown.map(e => {
      const cat = catById(e.categoryId);
      const timeLabel = e.allDay ? "All day" : fmtTime(e.start);
      return `<div class="month-chip" style="background:${cat ? cat.color : '#888'}" data-id="${e.id}">
        <span class="t">${timeLabel}</span><span>${escapeHTML(e.title)}</span>
      </div>`;
    }).join("");
    if (extra > 0) chipsHTML += `<div class="month-more">+${extra} more</div>`;

    const { totals, grand } = dayTotals(iso, evs);
    let ledgerHTML = "";
    if (grand > 0) {
      ledgerHTML = DB.categories.map(cat => {
        const mins = totals[cat.id];
        if (!mins) return "";
        return `<span style="width:${(mins/grand*100)}%; background:${cat.color}"></span>`;
      }).join("");
    }

    cell.innerHTML = `
      <div class="month-cell-date">${d.getDate()}</div>
      ${chipsHTML}
      <div class="month-cell-ledger">${ledgerHTML}</div>
    `;
    cell.addEventListener("click", (ev) => {
      const chip = ev.target.closest(".month-chip");
      if (chip) { openModal(chip.dataset.id); return; }
      const more = ev.target.closest(".month-more");
      if (more) { state.cursor = d; state.selectedDate = iso; setView("day"); return; }
      openModal(null, iso);
    });
    els.monthGrid.appendChild(cell);
  }
}

// ---------------------------------------------------------------------------
// Week / Day shared time-grid rendering
// ---------------------------------------------------------------------------
function buildHourGutter() {
  const gutter = document.createElement("div");
  gutter.className = "time-gutter";
  gutter.style.height = (24 * HOUR_H) + "px";
  for (let h = 0; h < 24; h++) {
    const lbl = document.createElement("div");
    lbl.className = "hour-label";
    lbl.style.top = (h * HOUR_H) + "px";
    lbl.textContent = h === 0 ? "" : minutesToLabel(h * 60);
    gutter.appendChild(lbl);
  }
  return gutter;
}

// Simple greedy overlap-column assignment so concurrent events don't fully overlap.
function layoutColumns(dayEvents) {
  const sorted = [...dayEvents].sort((a, b) => toMinutes(a.start) - toMinutes(b.start));
  const cols = []; // array of {end}
  const placed = [];
  sorted.forEach(e => {
    const s = toMinutes(e.start), en = Math.max(s + 15, toMinutes(e.end));
    let colIndex = cols.findIndex(c => c.end <= s);
    if (colIndex === -1) { colIndex = cols.length; cols.push({ end: en }); }
    else cols[colIndex].end = en;
    placed.push({ e, col: colIndex, start: s, end: en });
  });
  const totalCols = Math.max(1, cols.length);
  return placed.map(p => ({ ...p, totalCols }));
}

function eventBlockHTML(e, layout) {
  const cat = catById(e.categoryId);
  const top = (layout.start / 60) * HOUR_H;
  const height = Math.max(18, ((layout.end - layout.start) / 60) * HOUR_H - 2);
  const widthPct = 100 / layout.totalCols;
  const leftPct = widthPct * layout.col;
  return `<div class="event-block" data-id="${e.id}" style="
      top:${top}px; height:${height}px;
      left:calc(${leftPct}% + 3px); width:calc(${widthPct}% - 6px);
      background:${cat ? cat.color : '#888'};">
      <div class="ttl">${escapeHTML(e.title)}</div>
      <div class="tm">${fmtTime(e.start)}–${fmtTime(e.end)}</div>
    </div>`;
}

function nowLineHTML() {
  const now = new Date();
  const mins = now.getHours() * 60 + now.getMinutes();
  const top = (mins / 60) * HOUR_H;
  return `<div class="now-line" style="top:${top}px"></div>`;
}

// ---------------------------------------------------------------------------
// Week view
// ---------------------------------------------------------------------------
function renderWeek() {
  const start = startOfWeek(state.cursor);
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return d; });
  const todayIso = todayISO();
  const evs = visibleEvents();

  // Header
  els.weekHeader.innerHTML = `<div></div>` + days.map(d => {
    const iso = isoDate(d);
    return `<div class="timegrid-header-cell${iso === todayIso ? " today" : ""}">
      <div class="dow">${DOW[d.getDay()]}</div><div class="num">${d.getDate()}</div>
    </div>`;
  }).join("");

  // All-day row
  els.weekAllDay.innerHTML = `<div></div>` + days.map(d => {
    const iso = isoDate(d);
    const chips = eventsOnDate(iso, evs).filter(e => e.allDay).map(e => {
      const cat = catById(e.categoryId);
      return `<div class="allday-chip" style="background:${cat ? cat.color : '#888'}" data-id="${e.id}">${escapeHTML(e.title)}</div>`;
    }).join("");
    return `<div class="day-col-simple">${chips}</div>`;
  }).join("");

  // Body
  els.weekBody.innerHTML = "";
  els.weekBody.style.setProperty("--hour-h", HOUR_H + "px");
  els.weekBody.appendChild(buildHourGutter());
  days.forEach(d => {
    const iso = isoDate(d);
    const col = document.createElement("div");
    col.className = "day-col" + (iso === todayIso ? " today" : "");
    col.style.setProperty("--hour-h", HOUR_H + "px");
    col.style.height = (24 * HOUR_H) + "px";
    const dayEvents = eventsOnDate(iso, evs).filter(e => !e.allDay);
    const laidOut = layoutColumns(dayEvents);
    col.innerHTML = laidOut.map(l => eventBlockHTML(l.e, l)).join("") + (iso === todayIso ? nowLineHTML() : "");
    col.addEventListener("click", (ev) => {
      const block = ev.target.closest(".event-block");
      if (block) { openModal(block.dataset.id); return; }
      const rect = col.getBoundingClientRect();
      const y = ev.clientY - rect.top;
      const totalMin = Math.round((y / HOUR_H) * 60 / 15) * 15;
      const start = pad(Math.floor(totalMin / 60)) + ":" + pad(totalMin % 60);
      const endMin = totalMin + 60;
      const end = pad(Math.floor(endMin / 60) % 24) + ":" + pad(endMin % 60);
      openModal(null, iso, start, end);
    });
    els.weekBody.appendChild(col);
  });
  document.querySelectorAll(".allday-chip").forEach(el => el.addEventListener("click", (e) => { e.stopPropagation(); openModal(el.dataset.id); }));
}

// ---------------------------------------------------------------------------
// Day view
// ---------------------------------------------------------------------------
function renderDay() {
  const d = state.cursor;
  const iso = isoDate(d);
  const todayIso = todayISO();
  const evs = visibleEvents();

  els.dayHeader.innerHTML = `<div></div><div class="timegrid-header-cell${iso === todayIso ? " today" : ""}">
      <div class="dow">${DOW_FULL[d.getDay()]}</div><div class="num">${d.getDate()}</div>
    </div>`;

  const allDayEvents = eventsOnDate(iso, evs).filter(e => e.allDay);
  els.dayAllDay.innerHTML = `<div></div><div class="day-col-simple">${
    allDayEvents.map(e => {
      const cat = catById(e.categoryId);
      return `<div class="allday-chip" style="background:${cat ? cat.color : '#888'}" data-id="${e.id}">${escapeHTML(e.title)}</div>`;
    }).join("")
  }</div>`;

  els.dayBody.innerHTML = "";
  els.dayBody.style.setProperty("--hour-h", HOUR_H + "px");
  els.dayBody.appendChild(buildHourGutter());
  const col = document.createElement("div");
  col.className = "day-col" + (iso === todayIso ? " today" : "");
  col.style.setProperty("--hour-h", HOUR_H + "px");
  col.style.height = (24 * HOUR_H) + "px";
  const dayEvents = eventsOnDate(iso, evs).filter(e => !e.allDay);
  const laidOut = layoutColumns(dayEvents);
  col.innerHTML = laidOut.map(l => eventBlockHTML(l.e, l)).join("") + (iso === todayIso ? nowLineHTML() : "");
  col.addEventListener("click", (ev) => {
    const block = ev.target.closest(".event-block");
    if (block) { openModal(block.dataset.id); return; }
    const rect = col.getBoundingClientRect();
    const y = ev.clientY - rect.top;
    const totalMin = Math.round((y / HOUR_H) * 60 / 15) * 15;
    const start = pad(Math.floor(totalMin / 60)) + ":" + pad(totalMin % 60);
    const endMin = totalMin + 60;
    const end = pad(Math.floor(endMin / 60) % 24) + ":" + pad(endMin % 60);
    openModal(null, iso, start, end);
  });
  els.dayBody.appendChild(col);
  document.querySelectorAll("#dayAllDay .allday-chip").forEach(el => el.addEventListener("click", (e) => { e.stopPropagation(); openModal(el.dataset.id); }));

  // Ledger panel
  const { totals, grand } = dayTotals(iso, DB.events);
  let rowsHTML = "";
  if (grand === 0) {
    rowsHTML = `<div class="day-empty">Nothing logged yet for this day. Click a slot on the grid to add your first entry.</div>`;
  } else {
    rowsHTML = DB.categories.map(cat => {
      const mins = totals[cat.id];
      if (!mins) return "";
      const pct = (mins / grand * 100);
      return `
        <div class="ledger-row">
          <span class="cat-swatch" style="background:${cat.color}"></span>
          <span class="name">${escapeHTML(cat.name)}</span>
          <span class="hrs">${fmtHM(mins)}</span>
        </div>
        <div class="ledger-bar-track"><div class="ledger-bar-fill" style="width:${pct}%; background:${cat.color}"></div></div>
      `;
    }).join("");
  }
  els.dayLedgerPanel.innerHTML = `
    <h3>${DOW_FULL[d.getDay()]}</h3>
    <div class="day-ledger-total">${fmtHM(grand)}</div>
    <div class="day-ledger-sub">tracked across ${eventsOnDate(iso, DB.events).filter(e=>!e.allDay).length} ${eventsOnDate(iso, DB.events).filter(e=>!e.allDay).length === 1 ? "entry" : "entries"}</div>
    ${rowsHTML}
  `;
}

// ---------------------------------------------------------------------------
// Insights view
// ---------------------------------------------------------------------------
function renderInsights() {
  const c = state.cursor;
  const year = c.getFullYear(), month = c.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthTotals = {}; // categoryId -> minutes
  const dayTotalsArr = []; // per day minutes
  let grandTotal = 0;
  let entryCount = 0;

  for (let day = 1; day <= daysInMonth; day++) {
    const iso = `${year}-${pad(month + 1)}-${pad(day)}`;
    const { totals, grand } = dayTotals(iso, DB.events);
    dayTotalsArr.push(grand);
    grandTotal += grand;
    entryCount += eventsOnDate(iso, DB.events).filter(e => !e.allDay).length;
    Object.entries(totals).forEach(([catId, mins]) => { monthTotals[catId] = (monthTotals[catId] || 0) + mins; });
  }

  const maxDay = Math.max(1, ...dayTotalsArr);
  const activeDays = dayTotalsArr.filter(m => m > 0).length;
  const avgPerActiveDay = activeDays ? grandTotal / activeDays : 0;

  const catBars = DB.categories.map(cat => {
    const mins = monthTotals[cat.id] || 0;
    const pct = grandTotal ? (mins / grandTotal * 100) : 0;
    return `
      <div class="bar-row">
        <div class="lbl">${escapeHTML(cat.name)}</div>
        <div class="track"><div class="fill" style="width:${pct}%; background:${cat.color}"></div></div>
        <div class="val">${fmtHM(mins)}</div>
      </div>`;
  }).join("");

  const dayBars = dayTotalsArr.map((mins, i) => {
    const h = Math.max(2, (mins / maxDay) * 100);
    return `<div class="col"><div class="stick" style="height:${h}%"></div><div class="d">${i + 1}</div></div>`;
  }).join("");

  els.insightsWrap.innerHTML = `
    <div class="insights-head">
      <div class="eyebrow">Monthly ledger</div>
      <h1>${MONTH_NAMES[month]} ${year}</h1>
      <p>A running total of the hours you've logged this month, split by category and by day.</p>
    </div>

    <div class="stat-strip">
      <div class="stat-box"><div class="n">${fmtHM(grandTotal)}</div><div class="l">total tracked</div></div>
      <div class="stat-box"><div class="n">${entryCount}</div><div class="l">entries logged</div></div>
      <div class="stat-box"><div class="n">${fmtHM(avgPerActiveDay)}</div><div class="l">avg. per active day</div></div>
    </div>

    <div class="insights-card">
      <h3>By category</h3>
      ${grandTotal ? catBars : `<div class="day-empty">No timed entries logged yet this month.</div>`}
    </div>

    <div class="insights-card">
      <h3>By day</h3>
      <div class="daybars">${dayBars}</div>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// Guide extras (swatches reflect live categories)
// ---------------------------------------------------------------------------
function renderGuideExtras() {
  const el = $("#guideSwatches");
  if (!el) return;
  el.innerHTML = DB.categories.map(c => `<div class="swatch-item"><i style="background:${c.color}"></i>${escapeHTML(c.name)}</div>`).join("");
}

// ---------------------------------------------------------------------------
// Modal: create / edit / delete
// ---------------------------------------------------------------------------
const modalEls = {
  title: $("#modalTitle"),
  fTitle: $("#fTitle"), fDate: $("#fDate"), fAllDay: $("#fAllDay"),
  fStart: $("#fStart"), fEnd: $("#fEnd"), fRepeat: $("#fRepeat"), fNotes: $("#fNotes"),
  timeRow: $("#timeRow"), catPicker: $("#catPicker"),
  btnDelete: $("#btnDelete"),
};

function openModal(id, presetDate, presetStart, presetEnd) {
  state.editingId = id;
  const editing = id ? DB.events.find(e => e.id === id) : null;

  modalEls.title.textContent = editing ? "Edit entry" : "New entry";
  modalEls.btnDelete.style.display = editing ? "inline-block" : "none";

  modalEls.fTitle.value = editing ? editing.title : "";
  modalEls.fDate.value = editing ? editing.date : (presetDate || state.selectedDate || todayISO());
  modalEls.fAllDay.checked = editing ? editing.allDay : false;
  modalEls.fStart.value = editing ? editing.start : (presetStart || "09:00");
  modalEls.fEnd.value = editing ? editing.end : (presetEnd || "10:00");
  modalEls.fRepeat.value = editing ? editing.repeat || "none" : "none";
  modalEls.fNotes.value = editing ? (editing.notes || "") : "";
  modalEls.timeRow.style.display = modalEls.fAllDay.checked ? "none" : "flex";

  modalEls.catPicker.innerHTML = "";
  const selectedCat = editing ? editing.categoryId : DB.categories[0].id;
  DB.categories.forEach(cat => {
    const pill = document.createElement("div");
    pill.className = "cat-pill" + (cat.id === selectedCat ? " selected" : "");
    pill.style.color = cat.color;
    pill.dataset.catId = cat.id;
    pill.innerHTML = `<i style="background:${cat.color}"></i>${escapeHTML(cat.name)}`;
    pill.addEventListener("click", () => {
      modalEls.catPicker.querySelectorAll(".cat-pill").forEach(p => p.classList.remove("selected"));
      pill.classList.add("selected");
    });
    modalEls.catPicker.appendChild(pill);
  });

  els.overlay.classList.add("open");
  modalEls.fTitle.focus();
}
function closeModal() { els.overlay.classList.remove("open"); state.editingId = null; }

$("#btnNew").addEventListener("click", () => openModal(null, state.selectedDate));
$("#btnCloseModal").addEventListener("click", closeModal);
$("#btnCancel").addEventListener("click", closeModal);
els.overlay.addEventListener("click", (e) => { if (e.target === els.overlay) closeModal(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && els.overlay.classList.contains("open")) closeModal(); });

modalEls.fAllDay.addEventListener("change", () => {
  modalEls.timeRow.style.display = modalEls.fAllDay.checked ? "none" : "flex";
});

$("#btnSave").addEventListener("click", () => {
  const title = modalEls.fTitle.value.trim();
  if (!title) { toast("Give this entry a title first."); modalEls.fTitle.focus(); return; }
  const date = modalEls.fDate.value || todayISO();
  const allDay = modalEls.fAllDay.checked;
  let start = modalEls.fStart.value || "09:00";
  let end = modalEls.fEnd.value || "10:00";
  if (!allDay && toMinutes(end) <= toMinutes(start)) {
    toast("End time should be after the start time.");
    return;
  }
  const catPill = modalEls.catPicker.querySelector(".cat-pill.selected");
  const categoryId = catPill ? catPill.dataset.catId : DB.categories[0].id;
  const repeat = modalEls.fRepeat.value;
  const notes = modalEls.fNotes.value.trim();

  if (state.editingId) {
    const ev = DB.events.find(e => e.id === state.editingId);
    Object.assign(ev, { title, date, allDay, start: allDay ? "00:00" : start, end: allDay ? "23:59" : end, categoryId, repeat, notes });
    toast("Entry updated.");
  } else {
    DB.events.push({
      id: uid(), title, date, allDay,
      start: allDay ? "00:00" : start, end: allDay ? "23:59" : end,
      categoryId, repeat, notes
    });
    toast("Entry added.");
  }
  saveDB();
  closeModal();
  renderAll();
});

$("#btnDelete").addEventListener("click", () => {
  if (!state.editingId) return;
  DB.events = DB.events.filter(e => e.id !== state.editingId);
  saveDB();
  toast("Entry deleted.");
  closeModal();
  renderAll();
});

// ---------------------------------------------------------------------------
// Export / Import
// ---------------------------------------------------------------------------
$("#btnExport").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(DB, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `meridian-export-${todayISO()}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
  toast("Data exported.");
});

$("#btnImport").addEventListener("click", () => $("#fileImport").click());
$("#fileImport").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      if (!Array.isArray(parsed.categories) || !Array.isArray(parsed.events)) throw new Error("bad shape");
      saveDB(parsed);
      state.hiddenCats = new Set();
      toast("Data imported.");
      renderAll();
    } catch (err) {
      toast("That file doesn't look like a Meridian export.");
    }
  };
  reader.readAsText(file);
  e.target.value = "";
});

// ---------------------------------------------------------------------------
// Toast + misc utils
// ---------------------------------------------------------------------------
let toastTimer = null;
function toast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove("show"), 2200);
}
function escapeHTML(s) {
  return String(s).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------
renderAll();
setInterval(() => { if (state.view === "week" || state.view === "day") renderAll(); }, 60000);
if (!storageAvailable) {
  setTimeout(() => toast("Running without saved storage in this view — open index.html directly in a browser tab to save changes between visits."), 500);
}
