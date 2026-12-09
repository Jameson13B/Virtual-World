// ---------------------------------------------------------------------------
// Game wiring: loop, UI, scanning, social sharing, and hidden extras.
// ---------------------------------------------------------------------------
"use strict";

const $ = (sel) => document.querySelector(sel);
const SAVE_KEY = "vw.city";
const PREFS_KEY = "vw.gamePrefs";
const VERSION = "0.20.0";

const canvas = $("#cityCanvas");
const ctx = canvas.getContext("2d");
const viewport = new Viewport(canvas, 1.3);
// Zooming out past MAP_ZOOM turns the 3D view into a flat map (mapview.js)
// that zooms out to MAP_MAX_ZOOM, far enough for the whole area.
const MAP_ZOOM = 10;
const MAP_MAX_ZOOM = 48;
viewport.minZoom = 0.35;
viewport.maxZoom = MAP_MAX_ZOOM;

const prefs = { extras: false, welcomed: false, seenVersion: null, dayNight: true, sounds: true, ...readJSON(PREFS_KEY, {}) };
const savePrefs = () => writeJSON(PREFS_KEY, prefs);

let city = null;
let renderer = null;
let visit = null; // { city, renderer } while looking at someone else's town
const online = new Online(window.VW_CONFIG);
const ui = { placing: null, placeStation: null, moving: null, road: null, focus: null, selected: null, floaters: [], cars: [], drive: null, follow: null, collector: null, responders: [], lens: "normal" };

function readJSON(key, fallback = null) {
  try {
    const v = localStorage.getItem(key);
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

// Pushes the town to the cloud (leaderboard card + backup). Fire and forget.
let lastSync = 0;
function syncOnline(force = false) {
  if (!online.ready || !city || (!force && Date.now() - lastSync < 60000)) return;
  lastSync = Date.now();
  online.publish(city).catch((e) => console.warn(e));
}

function saveGame() {
  if (!city) return;
  city.lastSeen = Date.now();
  if (!writeJSON(SAVE_KEY, city.toSave())) toast("⚠️ Couldn't save – storage full?");
}

// 9999, 12.3K, 123K, 1.2M, 45.6M, 2.0B. Rolls over to the next unit instead
// of showing "1000K". `from` is where the units start: the top bar's narrow
// chips start at 1000 (999, 1.2K).
const FMT_UNITS = [[1e3, "K"], [1e6, "M"], [1e9, "B"]];
const fmt = (n, from = 10000) => {
  if (n < from) return String(Math.floor(n));
  for (const [size, suffix] of FMT_UNITS) {
    const v = n / size;
    const s = v.toFixed(v >= 99.95 ? 0 : 1);
    if (+s < 1000 || suffix === "B") return s + suffix;
  }
};
const duration = (ms) => {
  const m = Math.max(1, Math.ceil(ms / 60000));
  return m >= 60 ? Math.floor(m / 60) + "h " + (m % 60) + "m" : m + "m";
};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------------------------------------------------------------------------
// Feedback: toast, modal, floating numbers, haptics
// ---------------------------------------------------------------------------
let toastTimer = null;
function toast(msg, ms = 2400) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), ms);
}

const modalQueue = [];
function showModal({ icon, title, body = "", button = "Nice!", onClose = null, extra = null }) {
  modalQueue.push({ icon, title, body, button, onClose, extra });
  if (modalQueue.length === 1) renderModal();
}
function renderModal() {
  const m = modalQueue[0];
  if (!m) return ($("#modalBackdrop").hidden = true);
  $("#modalIcon").textContent = m.icon;
  $("#modalTitle").textContent = m.title;
  $("#modalBody").innerHTML = m.body + (m.extra ? "<button id='modalExtra' class='ghost big'>" + esc(m.extra.label) + "</button>" : "");
  $("#modalOk").textContent = m.button;
  $("#modalBackdrop").hidden = false;
}
// The optional second button closes the modal without its onClose and runs its own action.
$("#modalBody").addEventListener("click", (e) => {
  if (e.target.id !== "modalExtra") return;
  const m = modalQueue.shift();
  renderModal();
  m.extra.onClick();
});
$("#modalOk").addEventListener("click", () => {
  const m = modalQueue.shift();
  if (m && m.onClose) m.onClose();
  renderModal();
});

// Floating text at a point, or above a lot (over its roof in the 3D look).
function floater(p, text, color) {
  if (p instanceof Lot) p = renderer.anchor(p);
  ui.floaters.push({ x: p.x, y: p.y, h: p.h, text, color, age: 0, life: 1.3 });
}

function buzz(ms = 30) {
  if (navigator.vibrate) navigator.vibrate(ms);
}

function bump(id) {
  const el = $(id).parentElement;
  el.classList.add("bump");
  setTimeout(() => el.classList.remove("bump"), 160);
}

// Coins (or bricks) arc from a point on screen to their counter at the top.
function flyCoins(from, toSel, icon, amount) {
  if (!from || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const target = $(toSel).parentElement.getBoundingClientRect();
  const tx = target.left + target.width / 2, ty = target.top + target.height / 2;
  const n = clamp(Math.round(Math.sqrt(amount)), 3, 7);
  for (let i = 0; i < n; i++) {
    const el = document.createElement("div");
    el.className = "fly-coin";
    el.textContent = icon;
    el.style.left = from.x + "px";
    el.style.top = from.y + "px";
    document.body.appendChild(el);
    const spread = (i - (n - 1) / 2) * 14;
    const mid = { x: (from.x + tx) / 2 + spread * 2, y: Math.min(from.y, ty) - 60 - Math.random() * 40 };
    el.animate(
      [
        { transform: "translate(-50%,-50%) scale(0.4)", opacity: 0 },
        { transform: "translate(calc(-50% + " + (mid.x - from.x) + "px), calc(-50% + " + (mid.y - from.y) + "px)) scale(1.15)", opacity: 1, offset: 0.45 },
        { transform: "translate(calc(-50% + " + (tx - from.x) + "px), calc(-50% + " + (ty - from.y) + "px)) scale(0.6)", opacity: 0.9 },
      ],
      { duration: 650 + i * 70, easing: "cubic-bezier(.5,0,.3,1)", delay: i * 35 }
    ).onfinish = () => {
      el.remove();
      if (i === n - 1) bump(toSel);
    };
  }
}

// ---------------------------------------------------------------------------
// Sounds: tiny synthesized effects (no audio files). Off in ⚙️ Settings.
// ---------------------------------------------------------------------------
const sfx = {
  ctx: null,
  unlock() {
    if (this.ctx || prefs.sounds === false) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) this.ctx = new AC();
  },
  // A short run of tones: [frequency, start, length] in Hz and seconds.
  tones(notes, { type = "sine", gain = 0.12 } = {}) {
    const ac = this.ctx;
    if (!ac || prefs.sounds === false || document.hidden) return;
    if (ac.state === "suspended") ac.resume();
    const t0 = ac.currentTime + 0.01;
    for (const [f, at, len] of notes) {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f, t0 + at);
      g.gain.setValueAtTime(0, t0 + at);
      g.gain.linearRampToValueAtTime(gain, t0 + at + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + at + len);
      o.connect(g).connect(ac.destination);
      o.start(t0 + at);
      o.stop(t0 + at + len + 0.05);
    }
  },
  play(name) {
    const S = {
      coin: [[1318, 0, 0.08], [1760, 0.06, 0.16]],
      build: [[220, 0, 0.12], [330, 0.08, 0.16]],
      upgrade: [[523, 0, 0.1], [659, 0.08, 0.1], [784, 0.16, 0.22]],
      road: [[392, 0, 0.12], [523, 0.1, 0.12], [659, 0.2, 0.25]],
      fanfare: [[523, 0, 0.14], [659, 0.12, 0.14], [784, 0.24, 0.14], [1046, 0.36, 0.4]],
      reward: [[880, 0, 0.1], [1174, 0.08, 0.1], [1568, 0.16, 0.25]],
      alert: [[740, 0, 0.14], [554, 0.16, 0.14], [740, 0.32, 0.14]],
      tap: [[660, 0, 0.05]],
    };
    if (!S[name]) return;
    this.tones(S[name], { type: name === "alert" ? "square" : name === "build" ? "triangle" : "sine", gain: name === "alert" ? 0.05 : name === "tap" ? 0.04 : 0.1 });
  },
};

// ---------------------------------------------------------------------------
// The low-poly 3D look (lowpoly/), loaded with import() at boot.
// ---------------------------------------------------------------------------
const canvas3d = $("#city3d");
let lowpoly = null;
const LENSES = [
  { id: "normal", icon: "🗺️", label: "Normal view" },
  { id: "zones", icon: "🎨", label: "Zones", legend: [["#22c55e", "Houses"], ["#0f766e", "Apartments"], ["#3b82f6", "Shops"], ["#6366f1", "Offices"], ["#f59e0b", "Factories"], ["#d946ef", "Specials"], ["#ef4444", "Stations"]] },
  { id: "levels", icon: "📶", label: "Levels", legend: [["#38bdf8", "Level 1"], ["#a78bfa", "Level 2"], ["#f59e0b", "Level 3"], [null, "🔒 needs more people"]] },
  { id: "fire", icon: "🚒", label: "Fire coverage", legend: [["#ef4444", "Station reach"], ["#f87171", "Not covered"]] },
  { id: "police", icon: "🚓", label: "Police coverage", legend: [["#3b82f6", "Station reach"], ["#f87171", "Not covered"]] },
  { id: "traffic", icon: "🚦", label: "Traffic", legend: [["#22c55e", "Flowing"], ["#f59e0b", "Busy"], ["#ef4444", "Jammed"], [null, "Tap one to add a sign or light"]] },
];
const LENS_COVERAGE = { fire: true, police: true };

async function loadLowPoly() {
  if (!lowpoly) lowpoly = await import("./lowpoly/index.js");
  return lowpoly;
}

// Throws when WebGL isn't available.
function makeRenderer(c, readOnly = false) {
  const r = lowpoly.createRenderer(c, viewport, canvas3d, { dayNight: () => prefs.dayNight !== false, lens: () => ui.lens, readOnly });
  ui.map = null; // (syncMapView turns the map back on if still zoomed out)
  canvas3d.hidden = false;
  document.body.classList.remove("map-view");
  viewport.projector = lowpoly.projector(viewport);
  return r;
}

function setRenderer(c) {
  if (renderer) renderer.dispose();
  renderer = makeRenderer(c);
  ui.cars = [];
}

// Without WebGL there's nothing to draw the town with.
function showUnsupported(e) {
  console.warn(e);
  showModal({
    icon: "🧊",
    title: "Can't show your town",
    body: "<p>This browser can't draw 3D graphics (WebGL). Try updating it, or open the game in another browser. Your town is safe and will be here when you're back.</p>",
    button: "Try again",
    onClose: () => location.reload(),
  });
}

function setLens(id) {
  ui.lens = id;
  renderLens();
}

function renderLens() {
  const lens = LENSES.find((l) => l.id === ui.lens) || LENSES[0];
  $("#lensBtn").textContent = lens.icon;
  const legend = $("#lensLegend");
  legend.hidden = lens.id === "normal";
  legend.innerHTML = "<b>" + lens.icon + " " + lens.label + "</b>" + (lens.legend || []).map(([c, label]) =>
    "<span>" + (c ? "<i style='background:" + c + "'></i>" : "") + label + "</span>").join("");
}

$("#lensBtn").addEventListener("click", () => {
  const i = LENSES.findIndex((l) => l.id === ui.lens);
  let next = LENSES[(i + 1) % LENSES.length];
  // coverage lenses only once fire & police exist
  while (LENS_COVERAGE[next.id] && (visit ? visit.city : city).tierReached < SAFETY_TIER) next = LENSES[(LENSES.indexOf(next) + 1) % LENSES.length];
  setLens(next.id);
  toast(next.icon + " " + next.label, 1200);
  sfx.play("tap");
});
$("#lensLegend").addEventListener("click", () => setLens("normal"));

// ---------------------------------------------------------------------------
// Sheets
// ---------------------------------------------------------------------------
let sheetOnClose = null;
function openSheet(title, html, mount = () => {}, onClose = null) {
  $("#sheetTitle").textContent = title;
  $("#sheetBody").innerHTML = html;
  $("#sheet").hidden = false;
  $("#sheetBackdrop").hidden = false;
  sheetOnClose = onClose;
  mount($("#sheetBody"));
}
function closeSheet() {
  $("#sheet").hidden = true;
  $("#sheetBackdrop").hidden = true;
  ui.selected = null;
  if (sheetOnClose) sheetOnClose();
  sheetOnClose = null;
}
$("#sheetClose").addEventListener("click", closeSheet);
$("#sheetBackdrop").addEventListener("click", closeSheet);

// ---------------------------------------------------------------------------
// Top bar
// ---------------------------------------------------------------------------
let lastShown = {};
function updateTopbar() {
  const c = visit ? visit.city : city;
  const vals = {
    mat: visit ? "–" : chipNum(c.materials),
    coin: visit ? "–" : chipNum(c.coins),
    pop: chipNum(c.pop),
    appeal: c.appeal.toFixed(c.appeal < 10 ? 2 : 1),
  };
  for (const [k, v] of Object.entries(vals)) {
    if (lastShown[k] !== v) {
      const raw = !visit && (k === "mat" ? c.materials : k === "coin" ? c.coins : null);
      if (raw != null && raw !== false && lastShown[k] !== undefined) countTo("#" + k + "Val", raw);
      else $("#" + k + "Val").textContent = v;
      lastShown[k] = v;
    }
  }
  // How full the town's homes are, as a bar along the bottom of the 👥 chip.
  const popChip = $("#popChip");
  popChip.style.setProperty("--fill", clamp(c.pop / Math.max(1, c.capacity), 0, 1));
  popChip.classList.toggle("full", c.capacity > 0 && c.pop >= c.capacity);
  $("#cityName").textContent = c.name;
  const tier = TIERS[c.tier];
  $("#tierBadge").textContent = tier.icon + " " + tier.name;

  const bar = $("#roadBar");
  if (visit) {
    bar.hidden = true;
  } else {
    bar.hidden = false;
    const job = city.roadJob;
    if (job) {
      const p = clamp(job.t / job.duration, 0, 1);
      bar.classList.add("building");
      bar.querySelector(".fill").style.width = p * 100 + "%";
      bar.querySelector(".label").textContent = "🚧 Building a new road… " + Math.round(p * 100) + "%";
    } else if (city.materials >= city.roadCost()) {
      bar.classList.remove("building");
      bar.classList.add("choose");
      bar.querySelector(".fill").style.width = "100%";
      bar.querySelector(".label").textContent = "🛣️ Enough 🧱 for a road! Tap to draw it";
    } else {
      const cost = city.roadCost();
      bar.classList.remove("building", "choose");
      bar.querySelector(".fill").style.width = clamp(city.materials / cost, 0, 1) * 100 + "%";
      bar.querySelector(".label").textContent = "🛣️ Next road: " + Math.floor(city.materials) + " / " + cost + " 🧱";
    }
  }
  if (ui.road) {
    if (visit || city.roadJob) stopRoad();
    else updateRoadBuild();
  }
  $("#compassBtn").hidden = !viewport.angle;
  const chip = $("#collectorChip");
  chip.hidden = !ui.collector || !!visit;
  if (ui.collector) chip.querySelector("b").textContent = ui.collector.total - ui.collector.pool.size + "/" + ui.collector.total;
  const happy = $("#happyChip");
  happy.hidden = visit || !c.layout.graph.junctions?.size;
  if (!happy.hidden) {
    const h = city.happiness;
    happy.querySelector("span").textContent = happyFace(h);
    happy.querySelector("b").textContent = Math.round(h * 100) + "%";
    happy.classList.toggle("alert", h < 0.4);
  }
  const safe = $("#safetyChip");
  safe.hidden = c.tierReached < SAFETY_TIER;
  if (!safe.hidden) {
    const sc = visit ? null : city.safety();
    safe.querySelector("b").textContent = visit ? "–" : Math.round(sc.score * 100) + "%";
    safe.classList.toggle("alert", !visit && (city.unpaid || city.incidents.length > 0));
  }
  $("#dailyBtn .dot").hidden = !city.dailyStatus().available;
  const dot = $("#itemsBtn .dot");
  dot.hidden = !city.inventory.length && !city.plotCount;
  dot.textContent = city.plotCount || "";
  dot.classList.toggle("num", city.plotCount > 0);
}

// Counters roll up to their new value (and pop) instead of jumping.
const counters = {};
const chipNum = (n) => fmt(n, 1000);

function countTo(sel, value) {
  const c = counters[sel] || (counters[sel] = { shown: value, to: value, anim: 0 });
  const up = value > c.to;
  c.from = c.shown;
  c.to = value;
  c.t0 = performance.now();
  if (up && value - c.from >= 1) bump(sel);
  if (c.anim) return;
  const step = (now) => {
    const p = Math.min(1, (now - c.t0) / 450);
    c.shown = c.from + (c.to - c.from) * (1 - (1 - p) ** 3);
    $(sel).textContent = chipNum(Math.max(0, c.shown));
    c.anim = p < 1 ? requestAnimationFrame(step) : 0;
  };
  c.anim = requestAnimationFrame(step);
}

$("#tierBadge").addEventListener("click", openMilestones);
$("#roadBar").addEventListener("click", () => {
  if (!visit && !ui.placing && !ui.road) startRoad();
});
// Tap the 🚚 chip to fly to the collector and follow it (until you pan away).
// With two trucks, each tap switches to the other one.
$("#collectorChip").addEventListener("click", () => {
  if (!ui.collector) return;
  const trucks = ui.collector.trucks;
  ui.follow = trucks[(trucks.indexOf(ui.follow) + 1) % trucks.length];
});

// Twist with two fingers to rotate the map; the compass turns it back to north.
$("#compassBtn").addEventListener("click", () => {
  viewport.angle = Math.atan2(Math.sin(viewport.angle), Math.cos(viewport.angle));
  ui.unrotate = true;
});
$("#appealChip").addEventListener("click", openAppeal);
$("#happyChip").addEventListener("click", () => visit || openHappiness());
// The chip only has room for the head count; tap it for the full picture.
$("#popChip").addEventListener("click", () => {
  const c = visit ? visit.city : city;
  const full = c.pop >= c.capacity;
  toast("👥 " + Math.floor(c.pop).toLocaleString() + " people · homes for " + c.capacity.toLocaleString() + (full ? " – full, build more 🏠" : ""), 2500);
});
$("#safetyChip").addEventListener("click", () => visit || openSafety());

// Every tier, with progress toward the next one.
function openMilestones() {
  const c = visit ? visit.city : city;
  const t = c.tier, next = TIERS[t + 1];
  let html = "";
  if (next) {
    const from = TIERS[t].pop, p = clamp((c.pop - from) / (next.pop - from), 0, 1);
    html +=
      "<div class='card'><h3>Next: " + next.icon + " " + next.name + "</h3>" +
      "<div class='road-bar'><div class='fill' style='width:" + p * 100 + "%'></div>" +
      "<span class='label'>👥 " + Math.floor(c.pop) + " / " + next.pop + " people</span></div>" +
      "<p class='muted'>" + (next.pop - Math.floor(c.pop)) + " more people to go." +
      (visit ? "" : " Reward: +" + next.reward + " 🧱") + "</p>" +
      (!visit && c.pop >= c.capacity ? "<p class='muted'>🏠 Every home is full – new roads bring new homes, and scanning brings materials for roads.</p>" : "") +
      "</div>";
  } else {
    html += "<div class='card'><h3>🏆 Top tier reached!</h3><p class='muted'>" + esc(c.name) + " is a " + TIERS[t].name + ". Keep growing to climb the leaderboard.</p></div>";
  }
  html += "<div class='list'>" + TIERS.map((tier, i) =>
    "<div class='item-row" + (i === t ? " current" : "") + "'><span class='emoji'>" + tier.icon + "</span><div class='grow'><b>" + tier.name + "</b>" +
    "<small>" + (tier.pop ? tier.pop + " people" : "Where every town starts") + (tier.reward ? " · +" + tier.reward + " 🧱" : "") + "</small></div>" +
    "<span>" + (i <= t ? "✅" : "") + "</span></div>").join("") + "</div>";
  openSheet("🏆 Milestones", html);
}

// What appeal does, where this town's comes from, and how to raise it.
function openAppeal() {
  const c = visit ? visit.city : city;
  const placed = {};
  for (const l of c.lots) if (l.kind === "special" && l.building <= 0) placed[l.special] = (placed[l.special] || 0) + 1;
  const ids = Object.keys(placed);
  const unplaced = visit ? 0 : city.inventory.length;
  const pct = (a) => "+" + Math.round(a * 100) + "%";
  let html =
    "<div class='stat-grid'><div class='stat'><b>✨ " + c.appeal.toFixed(2) + "</b><span>" + (visit ? "Their" : "Your") + " appeal</span></div>" +
    "<div class='stat'><b>" + pct(c.appeal - 1) + "</b><span>Faster growth</span></div></div>" +
    "<p>Appeal speeds up everything: new buildings arrive faster, people move in faster, and shops earn more coins.</p>" +
    "<div class='card'><h3>Where it comes from</h3><div class='list'>" +
    "<div class='row'><span class='grow'>🏕️ Every town</span><b>1.00</b></div>" +
    (c.houseAppeal() > 0.005 ? "<div class='row'><span class='grow'>🏡 Houses &amp; villas</span><b>" + pct(c.houseAppeal()) + "</b></div>" : "") +
    (c.tierReached >= SAFETY_TIER ? "<div class='row'><span class='grow'>🛡️ Fire &amp; police coverage</span><b>" + (c.safetyAppeal() >= 0 ? "+" : "") + Math.round(c.safetyAppeal() * 100) + "%</b></div>" : "") +
    ids.map((id) => {
      const sp = SPECIALS[id];
      return "<div class='row'><span class='grow'>" + sp.icon + " " + sp.name + (placed[id] > 1 ? " ×" + placed[id] : "") + "</span><b>" + pct(sp.appeal * placed[id]) + "</b></div>";
    }).join("") +
    "</div>" + (ids.length ? "" : "<p class='muted'>No special buildings yet.</p>") + "</div>";
  if (!visit) {
    html +=
      "<div class='card'><h3>How to raise it</h3><p class='muted'>Scanning codes sometimes drops special buildings. Place them on any lot – rarer ones add more:</p>" +
      "<div class='list'>" + Object.keys(RARITY_INFO).map((r) => {
        const all = Object.values(SPECIALS).filter((sp) => sp.rarity === r);
        const lo = Math.min(...all.map((sp) => sp.appeal)), hi = Math.max(...all.map((sp) => sp.appeal));
        return "<div class='row'><span class='grow'><span class='rarity' style='color:" + RARITY_INFO[r].color + "'>" + RARITY_INFO[r].label + "</span> " +
          all.map((sp) => sp.icon).join(" ") + "</span><b>" + pct(lo) + (hi > lo ? "–" + Math.round(hi * 100) + "%" : "") + "</b></div>";
      }).join("") + "</div></div>" +
      (unplaced ? "<button id='appealItems' class='primary big'>🎒 Place your " + unplaced + " item" + (unplaced > 1 ? "s" : "") + "</button>" : "");
  }
  openSheet("✨ Appeal", html, (body) => {
    const b = body.querySelector("#appealItems");
    if (b) b.addEventListener("click", () => $("#itemsBtn").click());
  });
}

// ---------------------------------------------------------------------------
// Events from the simulation
// ---------------------------------------------------------------------------
function handleEvents(events) {
  for (const e of events) {
    if (e.type === "road") {
      toast("🛣️ New road finished! " + e.lots + " new lots to build on");
      sfx.play("road");
      buzz(40);
      saveGame();
    } else if (e.type === "roadReady" && !visit) {
      toast("🛣️ Enough 🧱 for a new road – tap the road bar to draw it!");
      buzz(30);
    } else if (e.type === "tier") {
      const t = TIERS[e.tier];
      sfx.play("fanfare");
      showModal({
        icon: t.icon,
        title: city.name + " is now a " + t.name + "!",
        body: "Your population reached " + t.pop + ".<div class='gains'><span class='gain'>+" + (t.reward || 0) + " 🧱</span></div>",
        button: "Hooray!",
      });
      saveGame();
    } else if (e.type === "safetyUnlocked") {
      showSafetyIntro();
    } else if (e.type === "incident") {
      const inc = e.inc, svc = SERVICES[inc.type];
      const what = inc.type === "fire" ? "🔥 Fire at a " + buildingName(inc.lot).slice(3) : "🦹 Robbery at a " + buildingName(inc.lot).slice(3);
      sfx.play("alert");
      toast(city.stationFor(inc.lot, inc.type) ? what + " – " + svc.vehicle + " on the way!" : what + "! No " + svc.name.toLowerCase() + " covers it – tap it to call a crew", 3500);
      buzz([40, 60, 40]);
    } else if (e.type === "burned") {
      floater(e.inc.lot, e.lost ? "🔥 Burned down" : "🔥 Lost a level", "#fca5a5");
      toast(e.lost ? "🔥 A building burned down. Fire stations stop this!" : "🔥 A building burned and lost a level", 3500);
      saveGame();
    } else if (e.type === "robbed") {
      floater(e.inc.lot, "🦹 −" + e.stolen + " 💰", "#fca5a5");
    } else if (e.type === "resolved") {
      floater(e.inc.lot, e.inc.type === "fire" ? "✅ Fire's out!" : "✅ Robbers caught!", "#bbf7d0");
    } else if (e.type === "unpaid") {
      toast("⚠️ Out of 💰 for station upkeep – fire & police stopped responding", 4000);
    } else if (e.type === "paid") {
      toast("✅ Upkeep paid – fire & police are back on duty");
    } else if (e.type === "plot" && !visit) {
      // one nudge at a time, not one per building
      const now = Date.now();
      if (!ui.plotToast || now - ui.plotToast > 45000) {
        ui.plotToast = now;
        toast(KIND_ICONS[e.kind] + " A new " + PLOT_NAMES[e.kind].toLowerCase() + " is in 🎒 – tap an empty lot to build it");
      }
      bump("#itemsBtn .ico");
      if (PLOTS[ui.placing]?.kind === e.kind) placeText();
    } else if (e.type === "built" && !visit) {
      const b = e.lot;
      const label = (b.kind in KIND_ICONS && buildingLook(b).icon) || SERVICES[b.special]?.icon || SPECIALS[b.special]?.icon || "✨";
      floater(b, label + " built!", "#bbf7d0");
      sfx.play("build");
    }
  }
}

// ---------------------------------------------------------------------------
// Tapping the map
// ---------------------------------------------------------------------------
function onTap(world, screen) {
  const active = visit || { city, renderer };
  const z = viewport.zoom;
  const busy = ui.placing || ui.placeStation || ui.moving;
  sfx.unlock();
  // On the flat map, a tap flies back into the 3D town there (unless it's
  // picking a lot for a station).
  if (ui.map && !ui.placeStation) return void (ui.focus = { at: scale(world, -1), zoom: MAP_ZOOM * 0.5 });
  if (ui.road && !visit) return roadTap(worldAt(screen));

  if (!visit && !busy) {
    const hit = renderer.pickMarker(world, screen, z);
    if (hit) return hit.junction ? openJunctionSheet(hit.junction) : hit.incident ? openLotSheet(hit.lot, false) : collect(hit.lot);
  }

  if (!busy) {
    const car = carAt(world, z);
    if (car) return openCarSheet(car);
    const j = junctionAt(active.city, world, z);
    if (j) return openJunctionSheet(j, !!visit);
  }

  const lot = ui.map ? active.city.lots.find((l) => l.poly.containsPoint(world)) || null : active.renderer.lotAt(world, screen);
  if (lot && (ui.moving || ui.placeStation || ui.placing) && city.inRoadWay(lot)) return toast("🚧 The new road is going through here");
  if (ui.moving) return moveTo(lot);
  if (ui.placeStation) {
    if (!lot) return toast("Tap an empty lot, or a building to replace");
    if (lot.kind === "special" || lot.kind === "svc") return toast("Pick a lot without a special building or station");
    return confirmStation(lot);
  }
  if (ui.placing && isPlot(ui.placing)) {
    if (!lot || lot.kind || lot.building > 0) return toast("Tap an empty lot");
    return placeBuilding(lot, ui.placing);
  }
  if (ui.placing) {
    if (!lot) return toast("Tap an empty lot, or a building to replace");
    if (lot.kind === "special" || lot.kind === "svc") return toast("That lot already has a special building");
    return lot.kind ? confirmReplace(lot) : placeSpecial(lot);
  }
  if (!lot) {
    ui.selected = null;
    const road = !visit && !busy && !ui.map && city.planRemoval(worldAt(screen), AVENUE_W / 2);
    if (road) openRoadSheet(road);
    return;
  }
  if (!visit && city.bagReady(lot)) return collect(lot);
  openLotSheet(lot, !!visit);
}

// The resident's car under a tap, if any (generous, since cars are small and moving).
function carAt(world, z) {
  let best = null, bestD = Math.max(35, 24 * z);
  for (const car of ui.cars) {
    if (!(car instanceof Commuter) || car.grow < 0.5) continue;
    const d = distance(car, world);
    if (d < bestD) [best, bestD] = [car, d];
  }
  return best;
}

function placeName(lot) {
  if (lot.kind === "special") return SPECIALS[lot.special].icon + " " + SPECIALS[lot.special].name;
  return lot.kind in KIND_ICONS ? buildingName(lot) : "🟩 an empty lot";
}

const TRIP_DOING = { home: "Heading home to", work: "On the way to work at", errand: "Going shopping at", fun: "Going out to" };
function openCarSheet(car) {
  const at = car.stops[car.leg];
  const now = car.state === "driving" ? TRIP_DOING[car.why[car.leg + 1]] + " " + placeName(car.target)
    : car.state === "starting" ? "Pulling out of " + placeName(at)
    : car.yielding ? "Pulled over to let traffic by"
    : car.state === "parked" ? (car.why[car.leg] === "errand" ? "Shopping at " : "Stopped at ") + placeName(at)
    : "Parking at " + placeName(at);
  const route = car.stops.map((l, i) => (i === car.leg ? "<b>" + placeName(l) + "</b>" : placeName(l))).join(" → ");
  openSheet("🚗 " + car.name + "'s car",
    "<div class='card'><div class='row'><span class='grow'>Lives at</span><b>" + placeName(car.home) + "</b></div>" +
    "<div class='row'><span class='grow'>Works at</span><b>" + placeName(car.work) + "</b></div></div>" +
    "<p>" + now + ".</p><p class='muted'>" + car.label + ": " + route + "</p>" +
    "<button id='followBtn' class='big'>👀 Follow " + car.name + "</button>" +
    "<p class='muted' style='text-align:center'>Residents drive to work, run errands and head home by your phone's clock. Every shopper who stops at a shop spends 💰 there.</p>",
    (body) => body.querySelector("#followBtn").addEventListener("click", () => {
      ui.follow = car;
      closeSheet();
      toast("👀 Following " + car.name + " – pan the map to stop");
    }));
}

function collect(lot) {
  const goods = lot.kind === "ind";
  const got = city.collect(lot);
  if (got) {
    const from = renderer.anchor(lot);
    floater(from, "+" + got + (goods ? " 🧱" : " 💰"));
    flyCoins(viewport.toScreen(from), goods ? "#matVal" : "#coinVal", goods ? "🧱" : "💰", got);
    sfx.play("coin");
    buzz(15);
  }
}

function placeSpecial(lot) {
  const id = ui.placing;
  const stored = lot.kind === "com" || lot.kind === "ind" ? Math.floor(lot.coins) : 0;
  const unit = lot.kind === "ind" ? " 🧱" : " 💰";
  if (!city.placeSpecial(lot, id)) return;
  floater(lot, SPECIALS[id].icon + (SPECIALS[id].station ? " level-2 station!" : " placed!"), "#fde68a");
  if (stored > 0) toast("Collected +" + stored + unit + " first");
  buzz(40);
  stopPlacing();
  saveGame();
}

// Builds a home, shop, office or factory (PLOTS id) from the bag on an empty lot.
function buildHere(lot, id) {
  const p = PLOTS[id];
  if (!city.placeBuilding(lot, p.kind, p.line)) return false;
  floater(lot, p.icon + " " + p.name + " coming!", "#bbf7d0");
  sfx.play("build");
  buzz(30);
  saveGame();
  return true;
}

// In placing mode, keep going while there's more of that kind to place.
function placeBuilding(lot, id) {
  if (!buildHere(lot, id)) return;
  if (city.plots[PLOTS[id].kind] > 0 && city.openLots().length) placeText();
  else stopPlacing();
}

// Placing a special on a home, shop or factory tears it down, so ask first.
function confirmReplace(lot) {
  const s = SPECIALS[ui.placing];
  const lvl = Math.max(1, lot.effectiveLevel);
  const what = lot.kind === "res" ? "home for " + City.residents(lot, lvl) + " residents" : lvl * 5 + " jobs";
  const stored = lot.kind === "res" ? 0 : Math.floor(lot.coins);
  ui.selected = lot;
  const html =
    "<p>Tear down this <b>" + buildingName(lot) + "</b> (level " + lvl + ", " + what + ") to make room for your <b>" + s.icon + " " + s.name + "</b>?</p>" +
    (lot.level > 1 ? "<p class='muted'>Its upgrades aren't refunded.</p>" : "") +
    (stored > 0 ? "<p class='muted'>The " + stored + (lot.kind === "ind" ? " 🧱" : " 💰") + " inside is collected first.</p>" : "") +
    "<button id='replaceBtn' class='gold big'>Replace with " + s.icon + " " + s.name + "</button>" +
    "<button id='keepBtn' class='big' style='margin-top:8px'>Keep it</button>";
  openSheet("Replace this building?", html, (body) => {
    body.querySelector("#replaceBtn").addEventListener("click", () => {
      closeSheet();
      placeSpecial(lot);
    });
    body.querySelector("#keepBtn").addEventListener("click", closeSheet);
  });
}

// Glides the camera so a lot isn't hidden under the sheet that opens for it.
function revealLot(lot) {
  const p = viewport.toScreen(lot.center);
  const want = viewport.height * 0.3;
  if (p.y < viewport.height * 0.42 && p.y > 90) return;
  const shift = viewport.toWorldVector(new Point(p.x - viewport.width / 2, p.y - want));
  ui.focus = { at: subtract(viewport.offset, shift), zoom: viewport.zoom };
}

// What the town sends to 🎒, by kind.
const KIND_ICONS = { res: "🏠", com: "🏪", ind: "🏭" };
const PLOT_NAMES = { res: "Home", com: "Shop or office", ind: "Factory" };
const PLOT_ABOUT = { res: "Room for 6 people", com: "5 jobs, earns 💰", ind: "5 jobs, makes 🧱" };
// What each can be built as: a business goes up as a shop or an office.
// They're placed like specials, by these ids.
const PLOTS = {
  res: { kind: "res", icon: "🏠", name: "Home" },
  shop: { kind: "com", line: "shop", icon: "🏪", name: "Shop" },
  office: { kind: "com", line: "office", icon: "🏢", name: "Office" },
  ind: { kind: "ind", icon: "🏭", name: "Factory" },
};
const PLOT_IDS = Object.keys(PLOTS);
const isPlot = (id) => id in PLOTS;
const FACTORY_NAMES = ["", "Workshop", "Factory", "Industrial plant"];
const SWITCH_ABOUT = {
  house: "Fewer residents, but a nicer town (✨).",
  apt: "Room for more residents, and more cars.",
  shop: "Same 💰, plus shoppers stopping by.",
  office: "Same 💰, but no shoppers.",
};
// A home is a 🏠 cottage until its first upgrade picks its line.
function buildingLook(lot, lvl = Math.max(1, lot.effectiveLevel)) {
  if (lot.kind === "ind") return { icon: KIND_ICONS.ind, name: FACTORY_NAMES[lvl] };
  const line = LINES[lot.line];
  if (!line || (lot.kind === "res" && lvl <= 1)) return { icon: KIND_ICONS.res, name: "Cottage" };
  return { icon: line.icon, name: line.names[lvl] };
}
function buildingName(lot, lvl) {
  const b = buildingLook(lot, lvl);
  return b.icon + " " + b.name;
}

const MOVE_BUTTON = "<button id='moveBtn' class='big' style='margin-top:8px'>🚚 Move or swap</button>";
function hookMove(body, lot) {
  const btn = body.querySelector("#moveBtn");
  if (btn) btn.addEventListener("click", () => startMoving(lot));
}

function openLotSheet(lot, readOnly) {
  ui.selected = lot;
  revealLot(lot);
  const c = readOnly ? visit.city : city;
  let title, html;
  if (lot.kind === "svc") return openStationSheet(lot, readOnly);
  if (lot.building > 0 && !readOnly) {
    title = "🏗️ Under construction";
    html = "<p>Builders are hard at work. Ready in about " + Math.ceil(lot.building) + " seconds.</p>";
  } else if (!lot.kind) {
    title = "🟩 Empty lot";
    const ids = readOnly ? [] : PLOT_IDS.filter((id) => city.plots[PLOTS[id].kind] > 0);
    html = readOnly
      ? "<p>This land is waiting for a building.</p>"
      : ids.length
        ? "<p>What goes here? Your town needs these:</p><div class='build-pick'>" + ids.map((id) =>
            "<button data-plot='" + id + "' class='primary'><span>" + PLOTS[id].icon + "</span><b>" + PLOTS[id].name + "</b><small>" + city.plots[PLOTS[id].kind] + " in 🎒</small></button>").join("") + "</div>" +
          (ids.includes("shop") ? "<p class='muted'>Shops and offices both earn 💰; only shops get shoppers.</p>" : "")
        : "<p>Nothing to build here yet. As your town grows it sends the homes, shops and factories it needs to 🎒 Items, and you pick a lot like this one for each.</p>";
    if (!readOnly) html += "<p class='muted'>Got a special building? Place it here from 🎒 Items.</p>";
  } else if (lot.kind === "special") {
    const s = SPECIALS[lot.special], r = RARITY_INFO[s.rarity];
    const count = c.lots.filter((l) => l.special === lot.special).length;
    title = s.icon + " " + s.name;
    html =
      "<div class='special-hero' style='--rarity:" + r.color + "'><div class='special-icon'>" + s.icon + "</div>" +
      "<div><span class='rarity-pill'>" + r.label + "</span><p>" + s.about + "</p></div></div>" +
      "<div class='stat-grid'><div class='stat'><b>+" + Math.round(s.appeal * 100) + "% ✨</b><span>Faster growth</span></div>" +
      "<div class='stat'><b>" + count + "</b><span>In " + (readOnly ? "their" : "your") + " town</span></div></div>" +
      (readOnly ? "" : "<button id='returnBtn' class='big'>🎒 Return to bag</button>" +
        "<button id='sellBtn' class='ghost big' style='margin-top:8px'>💸 Sell · " + sellLabel(lot.special) + "</button>" +
        "<p class='muted' style='text-align:center'>Either way the lot becomes empty, ready for whatever your town needs next.</p>");
  } else {
    const lvl = lot.effectiveLevel;
    const kind = lot.kind;
    const unit = kind === "ind" ? "🧱" : "💰";
    title = buildingName(lot, lvl) + " · level " + lvl;
    html = kind === "res"
      ? "<p>Home for up to <b>" + City.residents(lot, lvl) + " residents</b>." + (lot.line === "house" && lvl > 1 ? " Houses make the town nicer to live in (✨ appeal)." : "") + "</p>"
      : kind === "ind"
        ? "<p>Provides <b>" + lvl * 5 + " jobs</b> and makes <b>" + Math.round(lvl * c.factoryRate() * 3600) + " 🧱/hour</b>.</p>"
        : "<p>Provides <b>" + lvl * 5 + " jobs</b> and earns <b>" + (lvl * 0.03 * c.appeal * 60).toFixed(1) + " 💰/min</b>.</p>";
    if (!readOnly) {
      if (kind !== "res") html += city.bagReady(lot)
        ? "<p>Waiting to collect: <b>" + Math.floor(lot.coins) + " " + unit + "</b></p>"
        : "<p class='muted'>Saving up: " + Math.floor(lot.coins) + " " + unit + " – the " + (kind === "ind" ? "📦 crate" : "💰 bag") + " appears at " + Math.ceil(city.storeCap(lot) * 0.25) + ".</p>";
      if (kind === "com" && lot.line !== "office") html += "<p class='muted'>🛍️ Shoppers who stop by spend " + Math.max(1, lvl) + " 💰 each" + (lot.visits ? " – " + lot.visits + " since you opened the game" : "") + ".</p>";
      if (kind === "com" && lot.line === "office") html += "<p class='muted'>🚗 Offices get no shoppers, just people coming to work.</p>";
      const up = city.upgradeInfo(lot);
      if (up && kind === "res" && lvl === 1) {
        // A cottage's first upgrade picks what it grows into.
        const why = city.pop < up.needPop ? "Needs " + up.needPop + " population" : "";
        html += "<p><b>⬆️ Grow it into…</b></p><div class='build-pick'>" + ["house", "apt"].map((line) => {
          const u = city.upgradeInfo(lot, line), l = LINES[line];
          return "<button data-up='" + line + "' class='gold' " + (u.ok ? "" : "disabled") + "><span>" + l.icon + "</span><b>" + l.names[2] + "</b>" +
            "<small>" + l.people[2] + " residents" + (line === "house" ? " · ✨" : "") + "</small><small>" + u.cost + " 💰</small></button>";
        }).join("") + "</div>" +
          "<p class='muted'>🏡 Houses → Villas stay small but make the town nicer (✨ appeal). 🏘️ Townhouses → Apartments fit far more people, and more cars.</p>" +
          (why ? "<p class='muted' style='text-align:center'>" + why + "</p>" : "");
      } else if (up) {
        const why = city.pop < up.needPop ? "Needs " + up.needPop + " population" : city.coins < up.cost ? "Not enough coins" : "";
        html += "<button data-up='" + (lot.line || "") + "' class='gold big' " + (up.ok ? "" : "disabled") + ">⬆️ Upgrade to " + buildingLook(lot, lvl + 1).name + " · " + up.cost + " 💰</button>" +
          (why ? "<p class='muted' style='text-align:center'>" + why + "</p>" : "");
      } else if (lvl >= 3) {
        html += "<p class='muted'>Fully upgraded! 🌟</p>";
      }
      const sw = city.switchInfo(lot);
      if (sw) {
        const to = buildingLook({ ...lot, line: sw.to }, lvl);
        const price = sw.free ? "free" : sw.cost < 0 ? "+" + -sw.cost + " 💰 back" : sw.cost + " 💰";
        html += "<button id='switchBtn' class='big' style='margin-top:8px' " + (sw.ok ? "" : "disabled") + ">🔄 Switch to " + to.icon + " " + to.name + " · " + price + "</button>" +
          "<p class='muted' style='text-align:center'>" + SWITCH_ABOUT[sw.to] + (sw.free ? " Free once, since it was built before you could choose." : "") + "</p>";
      }
    }
  }
  if (!readOnly && city.canMove(lot)) html += MOVE_BUTTON;
  if (!readOnly && lot.incident) html = incidentCard(lot.incident) + html;
  openSheet(title, html, (body) => {
    hookMove(body, lot);
    const crew = body.querySelector("#crewBtn");
    if (crew) crew.addEventListener("click", () => {
      const e = city.callCrew(lot.incident);
      if (!e) return toast(lot.incident ? "Not enough coins" : "It's already been handled");
      handleEvents([e]);
      buzz(40);
      saveGame();
      closeSheet();
    });
    body.querySelectorAll("[data-plot]").forEach((b) => b.addEventListener("click", () => {
      if (buildHere(lot, b.dataset.plot)) closeSheet();
    }));
    const back = body.querySelector("#returnBtn");
    if (back) {
      back.addEventListener("click", () => {
        const icon = SPECIALS[lot.special].icon;
        if (city.removeSpecial(lot)) {
          floater(lot, icon + " back in the bag", "#fde68a");
          buzz(30);
          saveGame();
          closeSheet();
        }
      });
    }
    body.querySelector("#sellBtn")?.addEventListener("click", () => {
      if (sellSpecial(lot.special, lot)) closeSheet();
    });
    body.querySelector("#switchBtn")?.addEventListener("click", () => {
      if (!city.switchLine(lot)) return toast("Not enough coins");
      floater(lot, "🔄 " + buildingName(lot) + "!", "#fde68a");
      sfx.play("upgrade");
      buzz(40);
      saveGame();
      closeSheet();
    });
    body.querySelectorAll("[data-up]").forEach((btn) => btn.addEventListener("click", () => {
      if (city.upgrade(lot, btn.dataset.up || undefined)) {
        floater(lot, "⬆️ Upgrading!", "#fde68a");
        sfx.play("upgrade");
        buzz(40);
        saveGame();
        closeSheet();
      }
    }));
  });
}

// ---------------------------------------------------------------------------
// Scanning
// ---------------------------------------------------------------------------
const scanner = new Scanner($("#scanVideo"), (text, format) => {
  closeScanner();
  handleScan(text, format);
});

async function openScanner() {
  if (visit) return toast("Head back home to scan for your own town");
  $("#scanOverlay").hidden = false;
  if (!Scanner.canUseLiveCamera()) {
    $("#scanStatus").textContent = "Live camera needs a secure (https) link – take a photo of the code instead 👇";
    return;
  }
  $("#scanStatus").textContent = "Point your camera at any QR code";
  try {
    await scanner.start();
  } catch (e) {
    console.warn(e);
    $("#scanStatus").textContent = "Couldn't open the camera (" + (e.name || "error") + "). Take a photo instead 👇";
  }
}

function closeScanner() {
  scanner.stop();
  $("#scanOverlay").hidden = true;
}

$("#scanBtn").addEventListener("click", openScanner);
$("#scanCancel").addEventListener("click", closeScanner);
$("#photoInput").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  $("#scanStatus").textContent = "Reading photo…";
  try {
    const found = await scanner.decodeFile(file);
    if (!found) {
      $("#scanStatus").textContent = "No code found in that photo – try getting closer 🔍";
      return;
    }
    closeScanner();
    handleScan(found.text, found.format);
  } catch (err) {
    console.warn(err);
    $("#scanStatus").textContent = "Couldn't read that photo.";
  }
});

function handleScan(text, format = "qr_code") {
  if (!text || !text.trim()) return;
  buzz([30, 40, 30]);
  const r = Rewards.evaluate(text, format, city);
  if (city.scanned[r.key]) {
    showModal({
      icon: "🔁",
      title: "Already scanned!",
      body: "Your town already got its reward from this " + esc(r.label.toLowerCase()) + ".<br>Go find new codes out in the world! 🔍",
      button: "OK",
    });
    return;
  }
  city.applyReward(r);
  sfx.unlock();
  sfx.play("reward");
  saveGame();
  let gains = "";
  if (r.materials) gains += "<span class='gain'>+" + r.materials + " 🧱</span>";
  if (r.coins) gains += "<span class='gain'>+" + r.coins + " 💰</span>";
  if (r.pop) gains += "<span class='gain'>+" + r.pop + " 👥</span>";
  let drop = "";
  if (r.item) {
    const s = SPECIALS[r.item];
    const info = RARITY_INFO[r.rarity];
    drop = "<div class='item-drop' style='border-color:" + info.color + "'><div class='emoji'>" + s.icon + "</div>" +
      "<div class='rarity' style='color:" + info.color + "'>" + info.label + " drop!</div><b>" + s.name + "</b>" +
      "<div class='muted'>Place it from 🎒 Items</div></div>";
  }
  showModal({
    icon: r.icon,
    title: r.label + "!",
    body: esc(r.flavor) + "<div class='gains'>" + gains + "</div>" + drop,
    button: r.item ? "Awesome!" : "Nice!",
  });
  online.recordScan(r.key, r.kind).then((n) => {
    if (n === 1) setTimeout(() => toast("🌍 You're the first explorer ever to find this code!", 3500), 900);
    else if (n > 1) setTimeout(() => toast("🌍 " + n + " explorers have found this code", 3000), 900);
  }).catch(() => {});
}

// ---------------------------------------------------------------------------
// Menus
// ---------------------------------------------------------------------------
$("#dailyBtn").addEventListener("click", () => {
  if (visit) return;
  const s = city.dailyStatus();
  if (!s.available) {
    return openSheet("🎁 Daily gift", "<p>You already claimed today's gift. Come back tomorrow to keep your <b>" + city.daily.streak + "-day streak</b> 🔥</p><p class='muted'>Streaks give bigger gifts, up to 7 days.</p>");
  }
  const got = city.claimDaily();
  saveGame();
  showModal({
    icon: "🎁",
    title: "Daily gift · day " + got.streak + (got.streak > 1 ? " 🔥" : ""),
    body: "Thanks for checking in on " + esc(city.name) + "!<div class='gains'><span class='gain'>+" + got.materials + " 🧱</span><span class='gain'>+" + got.coins + " 💰</span></div>",
  });
});

$("#marketBtn").addEventListener("click", () => {
  if (visit) return;
  // Bundles of a tenth, three tenths and all of the current stock; bigger bundles are cheaper.
  const stock = city.marketStock();
  const unit = Math.max(10, Math.round(stock.total / 100) * 10);
  const offers = [
    { amount: unit, each: 6 },
    { amount: unit * 3, each: 5.5 },
    { amount: stock.left, each: 5 },
  ].filter((o, i, all) => o.amount > 0 && all.findIndex((x) => x.amount === o.amount) === i)
   .map((o) => ({ amount: o.amount, price: Math.round(o.amount * o.each) }));
  const html =
    "<p>Trade coins for building materials. Scanning codes out in the world is much cheaper! 😉</p>" +
    "<div class='card'><div class='road-bar'><div class='fill' style='width:" + (stock.left / stock.total) * 100 + "%'></div>" +
    "<span class='label'>In stock: " + stock.left + " / " + stock.total + " 🧱</span></div>" +
    "<p class='muted'>" + (stock.left ? "" : "Sold out – ") + "Restocks in " + duration(stock.restockIn) + ".</p></div>" +
    "<div class='list'>" + offers.map((o, i) =>
      "<div class='item-row'><span class='emoji'>🧱</span><div class='grow'><b>" + o.amount + " materials</b><small>" + o.price + " 💰</small></div>" +
      "<button data-offer='" + i + "' class='gold'" + (o.amount > stock.left ? " disabled" : "") + ">Buy</button></div>").join("") + "</div>" +
    collectorCard() +
    "<div class='card'><h3>📈 Your economy</h3><div class='stat-grid'>" +
    "<div class='stat'><b>" + fmt(city.capacity) + "</b><span>🏠 housing</span></div>" +
    "<div class='stat'><b>" + fmt(city.jobs) + "</b><span>💼 jobs</span></div>" +
    "<div class='stat'><b>" + city.roadCount + "</b><span>🛣️ roads</span></div>" +
    "<div class='stat'><b>" + city.lots.filter((l) => !l.kind).length + "</b><span>🟩 empty lots</span></div>" +
    "</div><p class='muted'>Shops earn 💰 – tap the bubbles above them to collect. Taxes from residents trickle in automatically.</p></div>";
  openSheet("🏪 Market", html, (body) => {
    const hire = body.querySelector("#hireBtn");
    if (hire) hire.addEventListener("click", () => {
      hireCollector();
      $("#marketBtn").click();
    });
    body.querySelectorAll("[data-offer]").forEach((b) =>
      b.addEventListener("click", () => {
        const o = offers[+b.dataset.offer];
        if (city.buyMaterials(o.amount, o.price)) {
          toast("+" + o.amount + " 🧱");
          saveGame();
          $("#marketBtn").click();
        } else {
          toast("Not enough coins");
        }
      })
    );
  });
});

function sellLabel(id) {
  const v = city.sellValue(id);
  return fmt(v.coins) + " 💰 + " + fmt(v.materials) + " 🧱";
}

// Sells a special from the bag, or the one placed on `lot`, after asking.
function sellSpecial(id, lot = null) {
  const s = SPECIALS[id];
  if (!confirm("Sell your " + s.name + " for " + sellLabel(id) + "? It's gone for good.")) return false;
  const v = city.sellSpecial(id, lot);
  if (!v) return false;
  if (lot) floater(lot, "💸 +" + fmt(v.coins) + " 💰 +" + fmt(v.materials) + " 🧱", "#fde68a");
  else toast("💸 Sold " + s.icon + " " + s.name + " for " + fmt(v.coins) + " 💰 + " + fmt(v.materials) + " 🧱");
  buzz(30);
  saveGame();
  return true;
}

$("#itemsBtn").addEventListener("click", () => {
  if (visit) return;
  const counts = {};
  for (const id of city.inventory) counts[id] = (counts[id] || 0) + 1;
  const ids = Object.keys(counts);
  const spots = city.lots.filter((l) => l.kind !== "special").length;
  const kinds = Object.keys(PLOT_NAMES).filter((k) => city.plots[k] > 0);
  const open = city.openLots().length;
  const placeBtns = (k) => PLOT_IDS.filter((id) => PLOTS[id].kind === k).map((id, i, all) =>
    "<button data-place='" + id + "' class='primary' " + (open ? "" : "disabled") + ">" + (all.length > 1 ? PLOTS[id].icon + " " + PLOTS[id].name : "Place") + "</button>").join("");
  let html = "";
  if (kinds.length) {
    html += "<div class='card'><h3>🏗️ Ready to build</h3><p class='muted'>Your town needs these. You pick the empty lot each one goes on.</p><div class='list'>" +
      kinds.map((k) => "<div class='item-row'><span class='emoji'>" + KIND_ICONS[k] + "</span><div class='grow'><b>" + PLOT_NAMES[k] + (city.plots[k] > 1 ? " ×" + city.plots[k] : "") + "</b>" +
        "<small>" + PLOT_ABOUT[k] + "</small></div>" + placeBtns(k) + "</div>").join("") + "</div>" +
      (open ? "<button id='placeAll' class='big' style='margin-top:8px'>✨ Place them all for me</button>" : "<p class='muted'>No empty lots right now – a new road brings more.</p>") +
      "</div>" + (ids.length ? "<h3>✨ Special buildings</h3>" : "");
  }
  html += ids.length
    ? "<div class='list'>" + ids.map((id) => {
        const s = SPECIALS[id], r = RARITY_INFO[s.rarity];
        return "<div class='item-row'><span class='emoji'>" + s.icon + "</span><div class='grow'><b>" + s.name + (counts[id] > 1 ? " ×" + counts[id] : "") + "</b>" +
          "<small><span class='rarity' style='color:" + r.color + "'>" + r.label + "</span> · " + (s.station ? "a free level-2 " + SERVICES[s.station].name.toLowerCase() : "+" + Math.round(s.appeal * 100) + "% ✨") + "</small></div>" +
          "<button data-place='" + id + "' class='primary' " + (spots ? "" : "disabled") + ">Place</button>" +
          "<button data-sell='" + id + "' class='ghost small' title='Sell for " + sellLabel(id) + "'>💸</button></div>";
      }).join("") + "</div>" + (spots ? "" : "<p class='muted'>Every lot already has a special building – wait for a new road.</p>")
    : kinds.length
      ? "<p class='muted'>✨ Scanning codes sometimes drops special buildings too: parks, schools, towers and more. 🍀</p>"
      : "<p>Nothing in the bag right now.</p><p class='muted'>New homes, shops and factories land here as your town needs them. Scanning codes sometimes drops special buildings too: parks, schools, towers and more. Rarer codes, rarer drops! 🍀</p>";
  openSheet("🎒 Items", html, (body) => {
    body.querySelectorAll("[data-place]").forEach((b) => b.addEventListener("click", () => startPlacing(b.dataset.place)));
    body.querySelectorAll("[data-sell]").forEach((b) => b.addEventListener("click", () => {
      if (!sellSpecial(b.dataset.sell)) return;
      closeSheet();
      $("#itemsBtn").click();
    }));
    body.querySelector("#placeAll")?.addEventListener("click", () => {
      const n = city.placeAll();
      closeSheet();
      if (!n) return;
      toast("🏗️ " + n + (n > 1 ? " buildings are" : " building is") + " going up");
      sfx.play("build");
      buzz(30);
      saveGame();
    });
  });
});

// ---------------------------------------------------------------------------
// Drawing the next road
// ---------------------------------------------------------------------------
// Tap a road to start from, then where the new road should go. Later taps move
// the far end, and the ends (and a curve's bend) can be dragged. `ui.road` is
// { a, b, bend, plan } while drawing: a and b are road ends from roadSnap,
// and `bend` is where a curve's middle sits, relative to the straight line
// from a to b ({ u: along, v: across }, as shares of its length).
function startRoad() {
  if (visit) return;
  if (city.roadJob) return toast("🚧 Wait for the road under way to finish");
  stopPlacing();
  closeSheet();
  ui.selected = null;
  ui.road = { a: null, b: null, bend: null, plan: null };
  $("#roadBanner").hidden = false;
  renderRoadBanner();
}

function stopRoad() {
  ui.road = ui.roadDrag = null;
  $("#roadBanner").hidden = true;
}

// The ground under a screen point (the 3D look follows it down to the land).
function worldAt(screen) {
  return renderer.groundAt?.(screen) || viewport.toWorld(screen);
}

// How near a tap has to be to grab a road or handle, in world units.
const roadReach = () => Math.max(ROAD_W * 0.7, 26 * viewport.zoom);

// Where a road end at `world` goes: onto a junction or along a road when it's
// near one, else out on open ground (null with `roadsOnly`).
function roadSnap(world, roadsOnly = false) {
  const g = city.layout.graph, reach = roadReach();
  const node = getNearestPoint(world, g.points, reach);
  if (node) return { x: node.x, y: node.y };
  let best = null, bestD = reach;
  for (const s of g.segments) {
    const d = s.distanceToPoint(world);
    if (d < bestD) [best, bestD] = [s, d];
  }
  if (best) {
    const p = best.projectPoint(world).point;
    // close to either end, join at the junction itself
    for (const end of [best.p1, best.p2]) if (distance(p, end) < SPLIT_MARGIN) return { x: end.x, y: end.y };
    return { x: Math.round(p.x), y: Math.round(p.y) };
  }
  return roadsOnly ? null : { x: Math.round(world.x), y: Math.round(world.y) };
}

function bendPoint(r) {
  if (!r.bend || !r.b) return null;
  const d = subtract(r.b, r.a), n = perpendicular(d);
  return add(average(r.a, r.b), add(scale(d, r.bend.u), scale(n, r.bend.v)));
}

function roadHandles() {
  const r = ui.road;
  if (!r) return [];
  const out = [];
  if (r.a) out.push({ key: "a", x: r.a.x, y: r.a.y });
  if (r.b) out.push({ key: "b", x: r.b.x, y: r.b.y });
  const m = bendPoint(r);
  if (m) out.push({ key: "bend", x: m.x, y: m.y });
  return out;
}

function replanRoad() {
  const r = ui.road;
  r.plan = r.a && r.b ? city.planRoad(r.a, r.b, bendPoint(r)) : null;
  renderRoadBanner();
}

function roadTap(world) {
  const r = ui.road;
  const s = roadSnap(world, !r.a);
  if (!s) return toast("Tap one of your roads to start from");
  r[r.a ? "b" : "a"] = s;
  sfx.play("tap");
  replanRoad();
}

// Dragging a handle moves it (see TouchCamera's onGrab).
function roadGrab(screen) {
  if (!ui.road || visit || ui.map) return false;
  const w = worldAt(screen), reach = roadReach() * 1.3;
  let best = null, bestD = reach;
  for (const h of roadHandles()) {
    const d = distance(w, h);
    if (d < bestD) [best, bestD] = [h, d];
  }
  ui.roadDrag = best && best.key;
  return !!best;
}

function roadDrag(screen) {
  const r = ui.road, key = ui.roadDrag;
  if (!r || !key) return;
  const w = worldAt(screen);
  if (key === "bend") {
    const d = subtract(r.b, r.a), len2 = Math.max(1, dot(d, d)), off = subtract(w, average(r.a, r.b));
    r.bend = { u: clamp(dot(off, d) / len2, -0.3, 0.3), v: clamp(dot(off, perpendicular(d)) / len2, -0.6, 0.6) };
  } else {
    const s = roadSnap(w, key === "a");
    if (!s || (r[key].x === s.x && r[key].y === s.y)) return;
    r[key] = s;
  }
  replanRoad();
}

function renderRoadBanner() {
  const r = ui.road;
  if (!r) return;
  const plan = r.plan;
  let info;
  if (!r.a) info = "👆 Tap one of your roads to start from";
  else if (!r.b) info = "👆 Now tap where the new road should go";
  else if (!plan.ok) info = "<span class='bad'>❌ " + plan.reason + "</span>";
  else {
    const bits = ["📏 " + fmt(Math.round(plan.length)), "🏠 " + plan.lots.length + " lot" + (plan.lots.length === 1 ? "" : "s")];
    if (plan.bridge) bits.push("🌉 " + fmt(plan.bridge));
    if (plan.tunnel) bits.push("⛰️ " + fmt(plan.tunnel));
    if (plan.curved) bits.push("〰️ curve");
    if (plan.paved) bits.push("🚜 paves " + plan.paved + " empty lot" + (plan.paved === 1 ? "" : "s"));
    info = bits.join(" · ");
  }
  $("#roadInfo").innerHTML = info;
  const curve = $("#roadCurve");
  curve.disabled = !r.b;
  curve.classList.toggle("on", !!r.bend);
  $("#roadHint").textContent = r.b ? "Drag the dots to adjust · longer roads, bridges, tunnels and curves cost more" : "Roads can join other roads anywhere along them";
  updateRoadBuild();
}

function updateRoadBuild() {
  const plan = ui.road?.plan;
  const cost = plan ? plan.cost : city.roadCost(), afford = city.materials >= cost;
  const build = $("#roadBuild");
  build.disabled = !plan?.ok || !afford;
  build.textContent = !plan ? "Build road" : !plan.ok ? "Can't build here" : (afford ? "Build road · " : "Need ") + cost + " 🧱";
}

$("#roadCancel").addEventListener("click", stopRoad);
$("#roadCurve").addEventListener("click", () => {
  const r = ui.road;
  if (!r?.b) return;
  r.bend = r.bend ? null : { u: 0, v: 0.25 };
  replanRoad();
});
$("#roadBuild").addEventListener("click", () => {
  const r = ui.road;
  if (!r?.b) return;
  if (!city.buildRoad(r.a, r.b, bendPoint(r))) {
    replanRoad();
    return toast("Can't build that road right now");
  }
  stopRoad();
  toast("🚧 Construction crews started your road");
  sfx.play("build");
  buzz(40);
  saveGame();
});

// ---------------------------------------------------------------------------
// Removing a road
// ---------------------------------------------------------------------------
// Tapping a road picks the stretch between two intersections (or a dead end),
// lit up meanwhile (`ui.roadPick`): it can be widened into an avenue (two
// lanes each way) or removed.
const plural = (k, one, many = one + "s") => k + " " + (k === 1 ? one : many);

function openRoadSheet(plan) {
  ui.roadPick = plan;
  const wide = city.planWidening(plan.at);
  const { res, com, ind } = plan.plots, specials = plan.specials.length;
  const knocked = [res && plural(res, "home"), com && plural(com, "business", "businesses"), ind && plural(ind, "factory", "factories"), specials && plural(specials, "special"), plan.stations && plural(plan.stations, "station")].filter(Boolean);
  let html =
    "<div class='stat-grid'><div class='stat'><b>" + fmt(plan.length) + "</b><span>📏 Length</span></div>" +
    "<div class='stat'><b>" + plan.lots.length + "</b><span>🏠 Lots</span></div>" +
    "<div class='stat'><b>" + plan.buildings.length + "</b><span>🏗️ Buildings</span></div>" +
    "<div class='stat'><b>" + (plan.avenue ? 2 : 1) + "</b><span>🚗 Lanes each way</span></div></div>";
  if (!plan.avenue) {
    const afford = city.materials >= wide.cost;
    html += "<div class='card'><h3>🛣️ Make it an avenue</h3><p>Two lanes each way, so twice the cars get through and fewer get stuck. Cars turning left keep to the inner lane. It costs the same 🧱 as building the road new" +
      (wide.paved ? ", and paves over " + plural(wide.paved, "empty lot") + " on the inside of a bend" : "") + ".</p>" +
      (wide.ok ? "" : "<p class='muted'>🔒 " + wide.reason + ".</p>") +
      "<button id='widenRoad' class='gold big'" + (wide.ok && afford ? "" : " disabled") + ">" + (afford ? "Widen it · " : "Need ") + fmt(wide.cost) + " 🧱</button></div>";
  }
  if (!plan.ok) html += "<p class='muted'>❌ " + plan.reason + ".</p>";
  else {
    html += "<p>" + (knocked.length
      ? "🚜 Bulldozes " + knocked.join(", ") + ". Buildings and specials go back in your 🎒 bag to place again; upgrades give back half what they cost, and stations half their price."
      : "🚜 Nothing is built along it yet.") + " Its lots go with it.</p>" +
      "<button id='removeRoad' class='ghost big' style='color:#fca5a5'>🚜 Remove this road · get " + fmt(plan.materials) + " 🧱" + (plan.coins ? " + " + fmt(plan.coins) + " 💰" : "") + " back</button>";
  }
  html += "<p class='muted'>A road can go as long as the rest of town stays joined up. You get half of what it would cost to build again.</p>";
  openSheet(plan.avenue ? "🛣️ Avenue" : "🛣️ Street", html, (body) => {
    body.querySelector("#widenRoad")?.addEventListener("click", () => widenRoad(wide));
    body.querySelector("#removeRoad")?.addEventListener("click", () => {
      if (plan.buildings.length && !confirm("Remove this road and bulldoze " + plural(plan.buildings.length, "building") + "?")) return;
      removeRoad(plan);
    });
  }, () => (ui.roadPick = null));
}

function widenRoad(plan) {
  if (!city.widenRoad(plan.at)) return toast("Can't widen that road right now");
  closeSheet();
  afterRoadsChanged();
  floater(plan.at, "🛣️ Avenue!", "#fde68a");
  toast("🛣️ It's an avenue now: two lanes each way");
  sfx.play("build");
  buzz(40);
  saveGame();
}

function removeRoad(plan) {
  const done = city.removeRoad(plan.at);
  if (!done) return toast("Can't remove that road right now");
  closeSheet();
  afterRoadsChanged();
  floater(plan.at, "🚜 +" + fmt(done.materials) + " 🧱" + (done.coins ? " +" + fmt(done.coins) + " 💰" : ""), "#fde68a");
  toast(done.buildings.length ? "🚜 Road removed · " + plural(done.buildings.length, "building") + " back in your 🎒 bag" : "🚜 Road removed");
  sfx.play("build");
  buzz(40);
  saveGame();
}

// After roads change, every vehicle lays its lane line out again from where it
// is (its lanes and the intersections ahead may be different now). Residents
// whose way, or whose stop, went with a removed road go home; the collector
// and fire & police hop onto the nearest road and carry on.
function afterRoadsChanged() {
  const g = city.layout.graph;
  const broken = (v) => v.nodes.some((p, i) => i > 0 && !g.getSegment(v.nodes[i - 1], p));
  for (const v of [...ui.cars, ...ui.responders, ...(ui.collector ? ui.collector.trucks : [])]) {
    for (const j of [...v.grants]) j.leave(v);
    v.jWait = null;
  }
  for (const car of ui.cars) {
    if (!broken(car) && !(car.stops || []).some((l) => l.gone)) continue;
    car.state = "done";
    if (ui.follow === car) ui.follow = null;
  }
  ui.cars = ui.cars.filter((car) => !car.done);
  if (ui.collector) for (const lot of ui.collector.pool) if (lot.gone) ui.collector.pool.delete(lot);
  for (const v of [...ui.cars, ...ui.responders, ...(ui.collector ? ui.collector.trucks : [])]) {
    // the road it's on, else the nearest one
    let best = null, bestD = Infinity, toward = null;
    for (let i = 1; i < v.nodes.length; i++) {
      const s = g.getSegment(v.nodes[i - 1], v.nodes[i]), d = s ? s.distanceToPoint(v) : Infinity;
      if (d < bestD) [best, bestD, toward] = [s, d, v.nodes[i]];
    }
    if (bestD > ROAD_W) {
      toward = null;
      for (const s of g.segments) {
        const d = s.distanceToPoint(v);
        if (d < bestD) [best, bestD] = [s, d];
      }
    }
    const speed = v.speed;
    v.spawn(best, best.projectPoint(v).point, toward);
    v.speed = speed;
  }
}

function startPlacing(id) {
  closeSheet();
  stopRoad();
  ui.placing = id;
  placeText();
  $("#placeBanner").hidden = false;
  if (!isPlot(id)) return;
  // Frame the empty lots so it's clear where it can go.
  const open = city.openLots();
  if (!open.length) return;
  const b = boundsOf(open.map((l) => l.center));
  const pad = LOT_DEPTH;
  const zoom = clamp(Math.max((b.maxX - b.minX + pad * 2) / viewport.width, (b.maxY - b.minY + pad * 2) / (viewport.height * 0.7), 1.3), viewport.minZoom, MAP_ZOOM);
  ui.focus = { at: new Point(-(b.minX + b.maxX) / 2, -(b.minY + b.maxY) / 2), zoom };
}
function placeText() {
  const id = ui.placing;
  $("#placeText").textContent = isPlot(id)
    ? "Tap a lot for your " + PLOTS[id].icon + " " + PLOTS[id].name.toLowerCase() + (city.plots[PLOTS[id].kind] > 1 ? " · " + city.plots[PLOTS[id].kind] + " left" : "")
    : "Tap where your " + SPECIALS[id].icon + " " + SPECIALS[id].name + " goes";
}
function stopPlacing() {
  ui.placing = null;
  ui.placeStation = null;
  ui.moving = null;
  $("#placeBanner").hidden = true;
}

// Moving a building: tap an empty lot to move it there, or another building to swap them.
function lotLabel(lot) {
  if (lot.kind === "svc") return SERVICES[lot.special].icon + " " + SERVICES[lot.special].name.toLowerCase();
  if (lot.kind === "special") return SPECIALS[lot.special].icon + " " + SPECIALS[lot.special].name;
  return buildingName(lot);
}
function startMoving(lot) {
  closeSheet();
  stopRoad();
  stopPlacing();
  ui.moving = lot;
  ui.selected = lot;
  $("#placeText").textContent = "Tap where your " + lotLabel(lot) + " goes";
  $("#placeBanner").hidden = false;
}
function moveTo(lot) {
  const from = ui.moving;
  if (!city.lots.includes(from)) return stopPlacing(); // a different town was loaded
  if (!lot) return toast("Tap an empty lot, or a building to swap with");
  if (lot === from) return stopPlacing();
  if (lot.building > 0) return toast("That lot is under construction");
  if (lot.incident) return toast("Deal with the emergency there first");
  const swap = !!lot.kind;
  if (!city.moveBuilding(from, lot)) return toast("Can't move that right now");
  floater(lot, swap ? "🔁 Swapped!" : "🚚 Moved!", "#bbf7d0");
  sfx.play("build");
  buzz(30);
  ui.selected = lot;
  stopPlacing();
  saveGame();
}
$("#placeCancel").addEventListener("click", stopPlacing);

// ---------------------------------------------------------------------------
// Social: share your town as a link, visit other towns
// ---------------------------------------------------------------------------
function shareLink() {
  const base = location.href.split("#")[0];
  return base + "#visit=" + city.toShareCode();
}

$("#socialBtn").addEventListener("click", () => openSocial());

function townStatsCard() {
  const age = Math.max(1, Math.round((Date.now() - city.createdAt) / 86400000));
  return "<div class='card'><h3>" + TIERS[city.tier].icon + " " + esc(city.name) +
    "</h3><div class='stat-grid'>" +
    "<div class='stat'><b>" + fmt(city.pop) + "</b><span>👥 people</span></div>" +
    "<div class='stat'><b>" + city.stats.scans + "</b><span>📷 codes scanned</span></div>" +
    "<div class='stat'><b>" + city.roadCount + "</b><span>🛣️ roads</span></div>" +
    "<div class='stat'><b>" + age + "</b><span>📅 days old</span></div></div>" +
    "<p class='muted' id='rankLine'>" + MAP_TYPES[city.map].icon + " " + MAP_TYPES[city.map].name + " · seed #" + city.seed + " – no other town in the world has this land and these roads.</p></div>";
}

function townRows(towns, { rankFrom = 1, removable = false } = {}) {
  if (!towns.length) return "<p class='muted' style='text-align:center'>Nobody here yet.</p>";
  return "<div class='list'>" + towns.map((t, i) => {
    const me = online.user && t.id === online.user.id;
    return "<div class='item-row town-row" + (me ? " me" : "") + "'>" +
      "<div class='rank'>" + (rankFrom ? "#" + (rankFrom + i) : TIERS[t.tier] ? TIERS[t.tier].icon : "🏘️") + "</div>" +
      "<div class='grow'><b>" + esc(t.city_name || "Unnamed") + "</b><small>" + fmt(t.pop) + " 👥 · " + t.roads + " 🛣️</small></div>" +
      (me ? "<span class='muted'>you</span>" : "<button class='small' data-visit='" + esc(t.handle) + "'>👀</button>") +
      (removable ? "<button class='small ghost' data-unfollow='" + esc(t.id) + "' aria-label='Remove friend'>✕</button>" : "") +
      "</div>";
  }).join("") + "</div>";
}

function openSocial(tab = "top") {
  if (visit) return;
  let html = townStatsCard() + "<div class='btn-col'><button id='shareBtn' class='primary big'>📤 Share my town</button></div>";
  if (!online.enabled) {
    html += visitByLinkCard() + "<p class='muted' style='text-align:center'>🏆 Leaderboards &amp; friends turn on once the game is online.</p>";
  } else if (!online.ready) {
    html += "<p class='muted' style='text-align:center'>📡 Can't reach the server right now – leaderboards will be back when you're online.</p>" + visitByLinkCard();
  } else {
    if (!online.handle) {
      html += city.pop < LEADERBOARD_MIN_POP
        ? "<p class='muted' style='text-align:center'>🏆 Your town joins the leaderboard at " + LEADERBOARD_MIN_POP + " people (Village).</p>"
        : "<p class='muted' style='text-align:center'>🏆 Joining the leaderboard as <b>" + esc(city.name) + "</b>…</p>";
      syncOnline(true);
    }
    html += "<div class='tabs'><button data-tab='top' class='" + (tab === "top" ? "on" : "") + "'>🏆 Top towns</button>" +
      "<button data-tab='friends' class='" + (tab === "friends" ? "on" : "") + "'>👫 Friends</button></div>" +
      "<div id='tabBody'><p class='muted' style='text-align:center'>Loading…</p></div>" + visitByLinkCard();
  }
  if (online.ready) html += accountCard();

  openSheet("🌐 Social", html, (body) => {
    body.querySelector("#shareBtn").addEventListener("click", shareTown);
    const go = body.querySelector("#visitGo");
    if (go) go.addEventListener("click", () => {
      const v = body.querySelector("#visitInput").value.trim();
      if (!v) return;
      if (v.includes("town=")) return visitHandle(v.split("town=")[1]).then((ok) => ok && closeSheet());
      if (v.includes("visit=") || v.length > 40) {
        if (startVisit(v.includes("visit=") ? v.split("visit=")[1] : v)) closeSheet();
        return;
      }
      visitHandle(v).then((ok) => ok && closeSheet());
    });
    body.addEventListener("click", (e) => {
      const b = e.target.closest("[data-visit],[data-unfollow],[data-tab]");
      if (!b) return;
      if (b.dataset.tab) return openSocial(b.dataset.tab);
      if (b.dataset.visit) return visitHandle(b.dataset.visit).then((ok) => ok && closeSheet());
      online.unfollow(b.dataset.unfollow).then(() => openSocial("friends"));
    });
    if (online.ready) fillTab(body, tab);
    mountAccount(body);
  });
}

function visitByLinkCard() {
  return "<div class='card'><h3>👀 Visit a town</h3><p class='muted'>Type a town's name or paste a town link.</p>" +
    "<div class='row'><input type='text' id='visitInput' class='grow' autocapitalize='off' autocomplete='off' spellcheck='false' placeholder='Town name or link' />" +
    "<button id='visitGo'>Go</button></div></div>";
}

async function fillTab(body, tab) {
  const el = body.querySelector("#tabBody");
  try {
    if (tab === "top") {
      const [towns, rank] = await Promise.all([online.leaderboard(), online.myRank(city.pop)]);
      if (rank) body.querySelector("#rankLine").textContent = "🏆 #" + rank + " in the world · seed #" + city.seed;
      el.innerHTML = townRows(towns);
    } else {
      const towns = await online.friends();
      el.innerHTML =
        "<div class='row'><input type='text' id='followInput' class='grow' autocapitalize='off' autocomplete='off' spellcheck='false' placeholder='Add a friend&#39;s town by name' />" +
        "<button id='followGo' class='primary'>Add</button></div>" + townRows(towns, { rankFrom: 0, removable: true });
      el.querySelector("#followGo").addEventListener("click", async () => {
        const err = await online.follow(el.querySelector("#followInput").value);
        if (err) toast(err);
        else {
          toast("👫 Friend added!");
          openSocial("friends");
        }
      });
    }
  } catch (e) {
    console.warn(e);
    el.innerHTML = "<p class='muted' style='text-align:center'>📡 Couldn't load that right now.</p>";
  }
}

function accountCard() {
  if (online.email) {
    return "<div class='card'><h3>☁️ Cloud save on</h3><p class='muted'>Signed in as " + esc(online.email) + ". Your town is backed up and you can open it on any phone.</p>" +
      "<div class='btn-col'><button id='signOutBtn' class='ghost'>Sign out</button></div></div>";
  }
  if (online.pendingEmail) {
    return "<div class='card'><h3>📬 Check your email</h3><p class='muted'>Use the code or link we sent to " + esc(online.pendingEmail) + " to finish protecting your town.</p>" +
      "<div class='btn-col'><button id='linkEmailBtn' class='ghost'>Enter the code / use a different email</button><button id='signInBtn' class='ghost'>I already have a town</button></div></div>";
  }
  return "<div class='card'><h3>☁️ Protect your town</h3><p class='muted'>Add your email so you never lose your town if you lose or change your phone.</p>" +
    "<div class='btn-col'><button id='linkEmailBtn'>✉️ Add my email</button><button id='signInBtn' class='ghost'>I already have a town</button></div></div>";
}

function mountAccount(body) {
  const on = (id, fn) => {
    const b = body.querySelector(id);
    if (b) b.addEventListener("click", fn);
  };
  on("#linkEmailBtn", () => openEmailFlow("link"));
  on("#signInBtn", () => openEmailFlow("signin"));
  on("#signOutBtn", async () => {
    if (!confirm("Sign out? Your town stays on this phone, but it won't back up until you sign in again.")) return;
    await online.signOut();
    closeSheet();
    toast("Signed out");
  });
}

// Email step by step: address → code. "link" protects this town with an email;
// "signin" brings a town from another phone, browser or the Home Screen app.
function openEmailFlow(mode, email = "") {
  if (!online.ready) return toast("📡 You need to be online for this");
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const intro = mode === "link"
    ? "We'll email you a code. Then you can get this town back on any phone, browser or the Home Screen app."
    : "Use the email you added to your town in the other place" + (standalone ? " (for example in Safari)" : "") + ". We'll email you a code.";
  const title = mode === "link" ? "✉️ Protect your town" : "🔑 I already have a town";
  if (!email) {
    openSheet(title,
      "<p>" + intro + "</p><input type='email' id='efEmail' inputmode='email' autocomplete='email' autocapitalize='off' spellcheck='false' placeholder='you@example.com' />" +
      "<div class='btn-col'><button id='efSend' class='primary big'>Send code</button></div>" +
      (mode === "signin" ? "<p class='muted'>Never added an email? In the other place, open ⚙️ Settings → 💾 Back up my town, then here use ⚙️ Settings → 📂 Restore from backup.</p>" : ""),
      (body) => {
        const send = body.querySelector("#efSend");
        send.addEventListener("click", async () => {
          const value = body.querySelector("#efEmail").value.trim();
          if (!/^\S+@\S+\.\S+$/.test(value)) return toast("That email doesn't look right");
          send.disabled = true;
          if (mode === "link") syncOnline(true);
          const err = mode === "link" ? await online.linkEmail(value) : await online.sendLoginCode(value);
          send.disabled = false;
          if (err) return toast("⚠️ " + (/signups not allowed|not found/i.test(err) ? "No town uses that email yet" : err));
          openEmailFlow(mode, value);
        });
      });
    return;
  }
  openSheet(title,
    "<p>We sent a code to <b>" + esc(email) + "</b>. Type it here:</p>" +
    "<input type='text' id='efCode' inputmode='numeric' autocomplete='one-time-code' maxlength='10' placeholder='123456' />" +
    "<div class='btn-col'><button id='efVerify' class='primary big'>" + (mode === "link" ? "Protect my town" : "Sign in") + "</button>" +
    "<button id='efBack' class='ghost'>Use a different email</button></div>" +
    "<p class='muted'>No code in the email? Tap its link instead – on this same device and browser.</p>",
    (body) => {
      body.querySelector("#efBack").addEventListener("click", () => openEmailFlow(mode));
      const verify = body.querySelector("#efVerify");
      verify.addEventListener("click", async () => {
        const code = body.querySelector("#efCode").value.replace(/\s/g, "");
        if (!code) return;
        verify.disabled = true;
        const err = mode === "link" ? await online.verifyLinkCode(email, code) : await online.verifyLoginCode(email, code);
        verify.disabled = false;
        if (err) return toast("⚠️ " + err);
        closeSheet();
        if (mode === "link") toast("☁️ Your town is protected");
        else await offerCloudTown(true);
      });
    });
}

async function shareTown() {
  const url = online.handle ? location.href.split("#")[0] + "#town=" + online.handle : shareLink();
  const text = "Come visit my town " + city.name + " – population " + Math.floor(city.pop) + "! 🏙️";
  syncOnline(true);
  try {
    if (navigator.share) await navigator.share({ title: city.name, text, url });
    else {
      await navigator.clipboard.writeText(url);
      toast("🔗 Link copied!");
    }
  } catch (e) {
    if (e.name !== "AbortError") prompt("Copy your town link:", url);
  }
}

async function visitHandle(handle) {
  if (!online.ready) {
    toast("📡 You need to be online to visit a town by name");
    return false;
  }
  const town = await online.townByHandle(decodeURIComponent(handle));
  if (!town) {
    toast("🤷 Couldn't find a town called " + decodeURIComponent(handle));
    return false;
  }
  return startVisit(town.share_code);
}

// After signing in, load the account's cloud town if it differs from this phone's.
async function offerCloudTown(ask) {
  const remote = await online.cloudSave().catch(() => null);
  if (!remote || !remote.data) {
    syncOnline(true);
    return;
  }
  const r = remote.data;
  const sameTown = r.createdAt === city.createdAt && r.seed === city.seed;
  if (sameTown && (r.lastSeen || 0) <= (city.lastSeen || 0)) return;
  if (!sameTown && ask && !confirm("Load " + (r.name || "your town") + " (" + remote.pop + " people) from the cloud? The town on this phone (" + city.name + ") will be replaced.")) {
    syncOnline(true);
    return;
  }
  if (!sameTown && !ask) {
    // A different town arrived without the player asking (e.g. a magic link): keep both safe and ask.
    if (!confirm("Your account has the town " + (r.name || "") + " (" + remote.pop + " people). Load it instead of " + city.name + "?")) return;
  }
  try {
    city = City.fromSave(r);
    setRenderer(city);
    ui.cars = [];
    saveGame();
    catchUp();
    viewport.lookAt(city.center());
    toast("☁️ Loaded " + city.name);
  } catch (e) {
    console.warn(e);
    toast("⚠️ Couldn't load the cloud town");
  }
}

function startVisit(code) {
  try {
    const other = City.fromShareCode(decodeURIComponent(code));
    if (visit) visit.renderer.dispose();
    visit = { city: other, renderer: makeRenderer(other, true) };
    ui.cars = [];
    closeSheet();
    stopPlacing();
    $("#visitName").textContent = other.name;
    $("#visitBanner").hidden = false;
    lastShown = {};
    viewport.fitBounds(other.layout.bounds(), 1.1);
    toast("Welcome to " + other.name + "! 👋");
    return true;
  } catch (e) {
    console.warn(e);
    toast("⚠️ That town link doesn't look right");
    return false;
  }
}

function endVisit() {
  if (visit) visit.renderer.dispose();
  visit = null;
  ui.cars = [];
  $("#visitBanner").hidden = true;
  lastShown = {};
  if (/^#(visit|town)=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
  viewport.lookAt(city.center());
}
$("#visitBack").addEventListener("click", endVisit);

// ---------------------------------------------------------------------------
// Settings + hidden extras (tap the version number 5 times)
// ---------------------------------------------------------------------------
$("#cityName").addEventListener("click", () => {
  if (visit) return;
  const name = prompt("Rename your town:", city.name);
  if (name && name.trim()) {
    city.name = name.trim().slice(0, 24);
    saveGame();
    syncOnline(true); // the username follows the town name
  }
});

let versionTaps = 0;
$("#settingsBtn").addEventListener("click", openSettings);
function openSettings() {
  const extras = prefs.extras
    ? "<div class='card extras'><h3>🧪 Extras</h3><div class='btn-col'>" +
      "<button id='xDrive'>🚗 Drive around your town</button>" +
      "<button id='xScan'>⌨️ Type a code (simulate a scan)</button>" +
      "<button id='xFast'>⏩ Fast-forward 10 minutes</button>" +
      "<button id='xSandbox'>🔧 Open the sandbox editor</button>" +
      "<button id='xTrain'>🧠 Train self-driving cars</button>" +
      "</div></div>"
    : "";
  const toggle = (id, label, on, hint = "") =>
    "<label class='toggle-row' for='" + id + "'><span class='grow'>" + label + (hint ? "<small>" + hint + "</small>" : "") + "</span>" +
    "<input type='checkbox' id='" + id + "'" + (on ? " checked" : "") + "><i class='switch'></i></label>";
  const html =
    "<div class='card look-card'><h3>🎨 Look &amp; feel</h3>" +
    toggle("sDayNight", "🌗 Day &amp; night", prefs.dayNight !== false, "The sun follows your clock") +
    toggle("sSounds", "🔊 Sounds", prefs.sounds !== false) +
    (online.enabled ? "<button id='sFeedback' class='primary big' style='margin-top:6px'>💬 Send feedback</button>" : "") +
    "</div>" +
    "<div class='btn-col'>" +
    "<button id='sRename'>✏️ Rename town</button>" +
    "<button id='sExport'>💾 Back up my town</button>" +
    "<button id='sImport'>📂 Restore from backup</button>" +
    "<button id='sHelp'>❔ How to play</button>" +
    "<button id='sNews'>📰 What's new</button>" +
    "<button id='sReset' style='color:#fca5a5'>🗑️ Start a brand new town</button>" +
    "</div>" + extras +
    "<div class='version' id='versionLabel'>Virtual World v" + VERSION + "</div>";
  openSheet("⚙️ Settings", html, (body) => {
    body.querySelector("#sDayNight").addEventListener("change", (e) => {
      prefs.dayNight = e.target.checked;
      savePrefs();
    });
    body.querySelector("#sSounds").addEventListener("change", (e) => {
      prefs.sounds = e.target.checked;
      savePrefs();
      if (prefs.sounds) {
        sfx.unlock();
        sfx.play("coin");
      }
    });
    const fb = body.querySelector("#sFeedback");
    if (fb) fb.addEventListener("click", openFeedback);
    body.querySelector("#sRename").addEventListener("click", () => $("#cityName").click());
    body.querySelector("#sHelp").addEventListener("click", () => {
      closeSheet();
      showWelcome(false);
    });
    body.querySelector("#sNews").addEventListener("click", () => {
      closeSheet();
      showWhatsNew(null, true);
    });
    body.querySelector("#sExport").addEventListener("click", async () => {
      const data = JSON.stringify(city.toSave());
      try {
        await navigator.clipboard.writeText(data);
        toast("📋 Backup copied – paste it somewhere safe");
      } catch {
        prompt("Copy this backup:", data);
      }
    });
    body.querySelector("#sImport").addEventListener("click", () => {
      const data = prompt("Paste your backup:");
      if (!data) return;
      try {
        city = City.fromSave(JSON.parse(data));
        setRenderer(city);
        ui.cars = [];
        saveGame();
        syncOnline(true);
        closeSheet();
        viewport.lookAt(city.center());
        toast("✅ Town restored");
      } catch {
        toast("⚠️ That backup didn't work");
      }
    });
    body.querySelector("#sReset").addEventListener("click", () => {
      if (!confirm("Start over with a brand new town? Your current town will be gone forever.")) return;
      if (!confirm("Really? This can't be undone.")) return;
      closeSheet();
      openMapPicker((map, seed) => {
        city = City.create(seed, map);
        setRenderer(city);
        ui.cars = [];
        saveGame();
        syncOnline(true);
        viewport.zoom = 1.3;
        viewport.lookAt(city.center());
        showWelcome(true);
      }, true);
    });
    body.querySelector("#versionLabel").addEventListener("click", () => {
      if (prefs.extras) return;
      versionTaps++;
      if (versionTaps >= 5) {
        prefs.extras = true;
        savePrefs();
        toast("🧪 Extras unlocked!");
        openSettings();
      } else if (versionTaps >= 2) {
        toast(5 - versionTaps + " more…", 700);
      }
    });
    if (prefs.extras) {
      body.querySelector("#xDrive").addEventListener("click", () => {
        closeSheet();
        startDriving();
      });
      body.querySelector("#xScan").addEventListener("click", () => {
        const t = prompt("Type or paste any code text (a URL, WIFI:…, a barcode number…):");
        if (t) {
          closeSheet();
          handleScan(t, /^\d{8,13}$/.test(t.trim()) ? "ean_13" : "qr_code");
        }
      });
      body.querySelector("#xFast").addEventListener("click", () => {
        const s = city.simulate(600);
        saveGame();
        toast("⏩ +" + s.pop + " 👥, +" + s.coins + " 💰, +" + s.roads + " 🛣️");
      });
      body.querySelector("#xSandbox").addEventListener("click", () => (location.href = "sandbox.html"));
      body.querySelector("#xTrain").addEventListener("click", () => (location.href = "sandbox.html#train"));
    }
  });
}

// ---------------------------------------------------------------------------
// Feedback: a rating and a note. Sent to Supabase
// (the feedback table); kept on the phone and retried if it can't send yet.
// ---------------------------------------------------------------------------
const FEEDBACK_NUDGE = 600; // seconds of play before we ask once

function openFeedback() {
  const pick = { rating: 0 };
  const html =
    "<p>Thanks for playing! We read every message.</p>" +
    "<div class='card'><h3>How's the game so far?</h3><div class='fb-stars'>" +
    [1, 2, 3, 4, 5].map((n) => "<button data-star='" + n + "' aria-label='" + n + " stars'>★</button>").join("") + "</div></div>" +
    "<textarea id='fbText' maxlength='2000' placeholder='Anything else? What you love, what bugs you, ideas…'></textarea>" +
    "<button id='fbSend' class='gold big' style='margin-top:10px' disabled>Send feedback</button>";
  openSheet("💬 Feedback", html, (body) => {
    const send = body.querySelector("#fbSend"), text = body.querySelector("#fbText");
    const update = () => {
      body.querySelectorAll("[data-star]").forEach((b) => b.classList.toggle("on", +b.dataset.star <= pick.rating));
      send.disabled = !pick.rating && !text.value.trim();
    };
    body.querySelectorAll("[data-star]").forEach((b) => b.addEventListener("click", () => {
      pick.rating = +b.dataset.star;
      sfx.play("tap");
      update();
    }));
    text.addEventListener("input", update);
    send.addEventListener("click", () => {
      queueFeedback({
        rating: pick.rating || null,
        message: text.value.trim().slice(0, 2000),
        look: "3d",
        version: VERSION,
        device: navigator.userAgent.slice(0, 200),
        city_name: city.name.slice(0, 24),
        pop: Math.floor(city.pop),
      });
      prefs.feedbackAsked = true;
      savePrefs();
      closeSheet();
      sfx.play("reward");
      toast("💌 Thanks! Your feedback is on its way");
    });
  });
}

function queueFeedback(entry) {
  prefs.feedbackQueue = [...(prefs.feedbackQueue || []), entry].slice(-10);
  savePrefs();
  flushFeedback();
}

let flushingFeedback = false;
async function flushFeedback() {
  if (flushingFeedback || !online.ready || !prefs.feedbackQueue?.length) return;
  flushingFeedback = true;
  try {
    while (prefs.feedbackQueue.length) {
      if (!(await online.sendFeedback(prefs.feedbackQueue[0]))) break;
      prefs.feedbackQueue.shift();
      savePrefs();
    }
  } finally {
    flushingFeedback = false;
  }
}

// After a while playing, ask once what they think.
function trackFeedbackNudge(dt) {
  if (prefs.feedbackAsked || !online.enabled || visit || !$("#modalBackdrop").hidden || !$("#sheet").hidden) return;
  prefs.time3d = (prefs.time3d || 0) + dt; // (named from when there were two looks)
  if (prefs.time3d < FEEDBACK_NUDGE) return;
  prefs.feedbackAsked = true;
  savePrefs();
  showModal({
    icon: "💬",
    title: "How's your town going?",
    body: "You've been playing for a while. Tell us what you think – it takes ten seconds.",
    button: "Give feedback",
    onClose: openFeedback,
    extra: { label: "Maybe later", onClick: () => {} },
  });
}

// ---------------------------------------------------------------------------
// Choosing the land for a new town
// ---------------------------------------------------------------------------
// Every card is a real map: its seed is the town you get if you pick it, so the
// preview shows that town's own coast, river or mountains. 🎲 deals new ones.
const PREVIEW_PX = 150;
const PREVIEW_AREA = 7000; // world units across a preview
function openMapPicker(onPick, cancellable = false) {
  let picks = [], chosen = -1, job = 0;
  const deal = () => {
    picks = MAP_IDS.map((id) => ({ id, seed: randomSeed() }));
    chosen = -1;
    $("#mapCards").innerHTML = picks.map((p, i) => {
      const m = MAP_TYPES[p.id];
      return "<button class='map-card' data-map='" + i + "'><canvas width='" + PREVIEW_PX + "' height='" + PREVIEW_PX + "'></canvas>" +
        "<b>" + m.icon + " " + m.name + "</b><small>" + esc(m.about) + "</small></button>";
    }).join("");
    updateStart();
    // One preview per frame so the picker opens right away.
    const mine = ++job;
    const canvases = $("#mapCards").querySelectorAll("canvas");
    const next = (i) => {
      if (mine !== job || i >= picks.length) return;
      drawMapPreview(canvases[i], picks[i]);
      requestAnimationFrame(() => next(i + 1));
    };
    requestAnimationFrame(() => next(0));
  };
  const updateStart = () => {
    $("#mapCards").querySelectorAll("[data-map]").forEach((b) => b.classList.toggle("on", +b.dataset.map === chosen));
    const btn = $("#mapStart");
    btn.disabled = chosen < 0;
    btn.textContent = chosen < 0 ? "Pick a map" : "Found " + cityNameFromSeed(picks[chosen].seed) + " " + MAP_TYPES[picks[chosen].id].icon;
  };
  const close = () => {
    job++;
    $("#mapPicker").hidden = true;
    $("#mapCards").onclick = $("#mapDeal").onclick = $("#mapStart").onclick = $("#mapCancel").onclick = null;
  };
  $("#mapCards").onclick = (e) => {
    const b = e.target.closest("[data-map]");
    if (!b) return;
    chosen = +b.dataset.map;
    updateStart();
    buzz(15);
  };
  $("#mapDeal").onclick = deal;
  $("#mapStart").onclick = () => {
    if (chosen < 0) return;
    const p = picks[chosen];
    close();
    onPick(p.id, p.seed);
  };
  $("#mapCancel").hidden = !cancellable;
  $("#mapCancel").onclick = close;
  $("#mapPicker").hidden = false;
  deal();
}

// The map around a town's first road, as it will look in the game.
function drawMapPreview(canvas, { id, seed }) {
  const terrain = new Terrain(id, seed);
  const c = canvas.getContext("2d");
  const upp = PREVIEW_AREA / PREVIEW_PX;
  const image = c.createImageData(PREVIEW_PX, PREVIEW_PX);
  paintTerrain(terrain, image, -PREVIEW_AREA / 2, -PREVIEW_AREA / 2, upp, 1);
  c.putImageData(image, 0, 0);
  const road = new CityLayout(seed, null, terrain).graph.segments[0];
  const px = (p) => [p.x / upp + PREVIEW_PX / 2, p.y / upp + PREVIEW_PX / 2];
  c.lineCap = "round";
  c.strokeStyle = "#0f172a";
  c.lineWidth = 7;
  c.beginPath();
  c.moveTo(...px(road.p1));
  c.lineTo(...px(road.p2));
  c.stroke();
  c.strokeStyle = "#e5e7eb";
  c.lineWidth = 3.5;
  c.stroke();
}

function showWelcome(fresh) {
  showModal({
    icon: "🏕️",
    title: fresh ? "Welcome to " + city.name + "!" : "How to play",
    body:
      "<p>Your town is tiny: one road in the middle of nowhere. Help it grow!</p>" +
      "<p style='text-align:left'>📷 <b>Scan QR codes</b> anywhere you see them – menus, posters, parking meters, packaging. Every new code feeds your town.<br>" +
      "🛣️ <b>Materials build roads</b> – you pick where each one goes.<br>" +
      "🏠 <b>New roads bring homes and shops</b>: they land in 🎒 and you pick the lot for each.<br>" +
      "💰 <b>Tap coin bubbles</b> on shops to collect.<br>" +
      "🎁 Claim your <b>daily gift</b> to keep a streak.</p>" +
      "<p class='muted'>No two towns are alike – yours was grown on " + MAP_TYPES[city.map].icon + " " + MAP_TYPES[city.map].name + " seed #" + city.seed + ".</p>",
    button: fresh ? "Let's grow!" : "Got it",
    extra: fresh && online.enabled ? { label: "I already have a town", onClick: () => openEmailFlow("signin") } : null,
  });
}

// Releases newer than `since` (just the latest for players from before this
// existed), at most three. With `all`, the whole list for ⚙️ Settings.
function showWhatsNew(since, all = false) {
  let entries = all ? CHANGELOG : CHANGELOG.filter((e) => compareVersions(e.version, VERSION) <= 0);
  if (!all) entries = since ? entries.filter((e) => compareVersions(e.version, since) > 0).slice(0, 3) : entries.slice(0, 1);
  if (!entries.length) return;
  showModal({
    icon: "📰",
    title: "What's new",
    body: entries.map((e) =>
      "<p class='muted' style='margin-bottom:4px'>v" + esc(e.version) + "</p>" +
      "<ul class='notes'>" + e.notes.map((n) => "<li>" + esc(n) + "</li>").join("") + "</ul>").join(""),
    button: all ? "Close" : "Cool!",
  });
}

// ---------------------------------------------------------------------------
// Hidden extra: drive around your own town
// ---------------------------------------------------------------------------
function startDriving() {
  const seg = city.layout.graph.segments[0];
  const dir = seg.directionVector();
  const p = add(average(seg.p1, seg.p2), scale(perpendicular(dir), ROAD_W / 4));
  const car = new Car(p.x, p.y, 30, 50, "KEYS", headingFromDir(dir), 4, "#2563eb");
  ui.drive = car;
  viewport.zoom = 1.1;
  $("#dpad").hidden = false;
  document.body.classList.add("driving");
  toast("🚗 Drive with the arrows (or WASD)");
}

function stopDriving() {
  if (!ui.drive) return;
  ui.drive.dispose();
  ui.drive = null;
  $("#dpad").hidden = true;
  document.body.classList.remove("driving");
}
$("#driveExit").addEventListener("click", stopDriving);
document.querySelectorAll("#dpad [data-ctl]").forEach((b) => {
  const set = (v) => (e) => {
    e.preventDefault();
    if (ui.drive) ui.drive.controls[b.dataset.ctl] = v;
  };
  b.addEventListener("pointerdown", set(true));
  b.addEventListener("pointerup", set(false));
  b.addEventListener("pointerleave", set(false));
  b.addEventListener("pointercancel", set(false));
});

// ---------------------------------------------------------------------------
// Ambient traffic: more people, more cars
// ---------------------------------------------------------------------------
// The collector: drives past every shop and factory once while the app is open
// and collects their 💰 and 🧱 for you, keeping a 15% cut. Unlocks at Town; at Megalopolis
// two trucks go out, starting on opposite sides of town.
const COLLECTOR_TIER = 2;
const TWO_TRUCK_TIER = 5;
function collectorCard() {
  const c = ui.collector;
  const two = city.tier >= TWO_TRUCK_TIER;
  let body;
  if (city.tier < COLLECTOR_TIER) {
    body = "<p class='muted'>Unlocks when your town reaches " + TIERS[COLLECTOR_TIER].icon + " " + TIERS[COLLECTOR_TIER].name + " (" + TIERS[COLLECTOR_TIER].pop + " people).</p>";
  } else if (c) {
    body = "<p>On the road: " + (c.total - c.pool.size) + " of " + c.total + " stops visited, +" + c.kept + " 💰" + (c.keptGoods ? " +" + c.keptGoods + " 🧱" : "") + " so far.</p>";
  } else {
    body = "<p class='muted'>" + (two ? "Two trucks start on opposite sides of town and drive" : "Drives") +
      " past every shop and factory once, collecting their 💰 and 🧱 for you and keeping " + Math.round(COLLECTOR_CUT * 100) + "% as a fee. Works while the app is open.</p>" +
      (two ? "" : "<p class='muted'>" + TIERS[TWO_TRUCK_TIER].icon + " At " + TIERS[TWO_TRUCK_TIER].name + ", two trucks go out at once.</p>") +
      "<button id='hireBtn' class='gold'>" + (two ? "Hire 2 collectors" : "Hire the collector") + "</button>";
  }
  return "<div class='card'><h3>🚚 Collector</h3>" + body + "</div>";
}

// The two ends of town along its longer side.
function townEnds() {
  const b = city.layout.bounds();
  const mid = new Point((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2);
  return b.maxX - b.minX >= b.maxY - b.minY
    ? [new Point(b.minX, mid.y), new Point(b.maxX, mid.y)]
    : [new Point(mid.x, b.minY), new Point(mid.x, b.maxY)];
}

function hireCollector() {
  const shops = city.lots.filter((l) => l.kind === "com" || l.kind === "ind");
  if (ui.collector || !shops.length || city.tier < COLLECTOR_TIER) return;
  const c = { city, kept: 0, fee: 0, keptGoods: 0, feeGoods: 0, lastStop: performance.now(), pool: new Set(shops), total: shops.length };
  const onCollect = (lot) => {
    c.lastStop = performance.now();
    if (!city.bagReady(lot)) return;
    const goods = lot.kind === "ind";
    const amount = Math.floor(lot.coins);
    const keep = city.collect(lot, COLLECTOR_CUT);
    if (goods) {
      c.keptGoods += keep;
      c.feeGoods += amount - keep;
    } else {
      c.kept += keep;
      c.fee += amount - keep;
    }
    floater(renderer.anchor(lot), "+" + keep + (goods ? " 🧱" : " 💰"));
  };
  const starts = city.tier >= TWO_TRUCK_TIER ? townEnds() : [null];
  c.trucks = starts.map((start) => new CollectorTruck(city.layout.graph, c.pool, onCollect, start));
  ui.collector = c;
  toast(c.trucks.length > 1 ? "🚚🚚 Two collectors are on the way" : "🚚 The collector is on the way");
}

function updateCollector() {
  const c = ui.collector;
  if (!c) return;
  if (c.city !== city) return (ui.collector = null); // a different town was loaded
  if (visit) return; // parked while you're away visiting
  const everyone = [...carsOnRoad(), ...c.trucks];
  for (const t of c.trucks) clearTheWay(t);
  for (const t of c.trucks) t.update(everyone);
  // Done, or stuck for 90 s without reaching a shop: send the bill.
  if (!c.pool.size || performance.now() - c.lastStop > 90000) {
    ui.collector = null;
    saveGame();
    showModal({
      icon: "🚚",
      title: "Collection done",
      body: "<div class='gains'><span class='gain'>+" + c.kept + " 💰</span>" + (c.keptGoods ? "<span class='gain'>+" + c.keptGoods + " 🧱</span>" : "") + "</div><p class='muted'>" +
        (c.trucks.length > 1 ? "The collectors kept " : "The collector kept ") + c.fee + " 💰" + (c.feeGoods ? " and " + c.feeGoods + " 🧱" : "") + " as their fee.</p>",
      button: "Thanks!",
    });
  }
}

// ---------------------------------------------------------------------------
// Fire & police
// ---------------------------------------------------------------------------
const perHour = (rate) => fmt(Math.round(rate * 3600));
const mmss = (sec) => Math.floor(sec / 60) + ":" + String(Math.floor(sec % 60)).padStart(2, "0");

function showSafetyIntro() {
  if (prefs.safetyIntro) return;
  prefs.safetyIntro = true;
  savePrefs();
  showModal({
    icon: "🚒",
    title: "Fire & police unlocked!",
    body: "<p>Your town is big enough for emergencies: 🔥 fires and 🦹 robberies, only while you're playing.</p>" +
      "<p style='text-align:left'>🚒 <b>Fire stations</b> stop buildings burning down.<br>🚓 <b>Police stations</b> stop robbers taking a shop's 💰.<br>" +
      "🛡️ Good coverage raises ✨ appeal. Stations cost upkeep while they run.</p>" +
      "<p class='muted'>Tap 🛡️ at the top to build your first station.</p>",
    button: "Let's build one",
    onClose: openSafety,
  });
}

function incidentCard(inc) {
  const svc = SERVICES[inc.type];
  const fire = inc.type === "fire";
  const status = inc.working > 0
    ? svc.icon + " The " + svc.vehicle + " is on scene – almost done."
    : inc.responder
      ? svc.icon + " A " + svc.vehicle + " is on the way."
      : city.stationFor(inc.lot, inc.type)
        ? svc.icon + " Dispatching a " + svc.vehicle + "…"
        : "No " + svc.name.toLowerCase() + " covers this building" + (city.unpaid ? " that can respond (upkeep unpaid)" : "") + ".";
  return "<div class='card incident'><h3>" + (fire ? "🔥 On fire!" : "🦹 Being robbed!") + "</h3>" +
    "<p>" + (fire ? (inc.lot.level <= 1 ? "It burns down" : "It loses a level") : "The robbers get away with its 💰") + " in <b>" + mmss(Math.max(0, inc.limit - inc.t)) + "</b>.</p>" +
    "<p class='muted'>" + status + "</p>" +
    (inc.working > 0 ? "" : "<button id='crewBtn' class='gold big'>" + (fire ? "🧯 Call a private fire crew" : "🕵️ Hire private security") + " · " + fmt(city.crewCost()) + " 💰</button>") +
    "</div>";
}

// ---------------------------------------------------------------------------
// Intersections and 😊 happiness
// ---------------------------------------------------------------------------
const happyFace = (h) => (h >= 0.7 ? "😊" : h >= 0.4 ? "😐" : "😟");

// The intersection under a tap: the middle of the crossing, not the lots.
function junctionAt(c, world, z) {
  let best = null, bestD = Math.max(55, 18 * z);
  for (const j of c.layout.graph.junctions?.values() || []) {
    const d = distance(j.node, world);
    if (d < bestD) [best, bestD] = [j, d];
  }
  return best;
}

const costLabel = (cost) => fmt(cost.coins) + " 💰 + " + fmt(cost.materials) + " 🧱";
// A control's price, or what comes back when it's a step down.
const changeLabel = (cost) => {
  if (cost.coins >= 0 && cost.materials >= 0) return costLabel(cost);
  return "Get " + fmt(Math.max(0, -cost.coins)) + " 💰 + " + fmt(Math.max(0, -cost.materials)) + " 🧱 back";
};

function openJunctionSheet(j, readOnly = false) {
  const c = readOnly ? visit.city : city;
  const ctl = j.control && CONTROLS[j.control];
  const waiting = Math.round(j.queue * 10) / 10, worst = Math.round(j.worst / 60);
  let html =
    "<p>" + (ctl ? ctl.about : j.implied ? "Where streets meet an avenue, the avenue goes first: cars on the side streets stop and wait for a gap, as at a 2-way stop." : "No signs yet. Drivers slow right down and guess who goes first, and when cars come from two roads at once, everyone hesitates.") + "</p>" +
    "<div class='stat-grid'><div class='stat'><b>" + (j.jammed ? "🔴 Jammed" : j.load > 0.33 ? "🟠 Busy" : "🟢 Flowing") + "</b><span>Traffic here</span></div>" +
    "<div class='stat'><b>" + waiting + "</b><span>Cars waiting (avg)</span></div>" +
    "<div class='stat'><b>" + worst + "s</b><span>Longest wait now</span></div>" +
    "<div class='stat'><b>" + j.arms.length + "</b><span>Roads meet</span></div></div>";
  if (!readOnly) {
    html += "<div class='list'>" + CONTROL_IDS.filter((id) => id !== j.rule).map((id) => {
      const o = CONTROLS[id], cost = c.controlCost(id, j.key);
      const ok = c.coins >= cost.coins && c.materials >= cost.materials;
      return "<div class='item-row'><span class='emoji'>" + o.icon + "</span><div class='grow'><b>" + o.name + "</b><small>" + o.about + "</small></div>" +
        "<button data-control='" + id + "' class='gold'" + (ok ? "" : " disabled") + ">" + changeLabel(cost) + "</button></div>";
    }).join("") + "</div>" +
      (j.control ? "<button id='removeControl' class='ghost big' style='margin-top:8px;color:#fca5a5'>Remove the " + ctl.name.toLowerCase() + " · " + changeLabel(c.controlCost(null, j.key)) + "</button>" : "") +
      "<p class='muted'>Smooth traffic keeps people 😊 happy, gets shoppers to shops and fire trucks and police to emergencies faster. A new control replaces the old one: what you paid counts toward a better one, and a cheaper one gives back half the difference.</p>";
  }
  openSheet((ctl ? ctl.icon + " " + ctl.name : j.implied ? "🛑 Avenue crossing" : "🚦 Intersection"), html, (body) => {
    body.querySelectorAll("[data-control]").forEach((b) => b.addEventListener("click", () => {
      const id = b.dataset.control;
      if (!city.buildControl(j.key, id)) return toast("Not enough coins or materials");
      floater({ x: j.node.x, y: j.node.y }, CONTROLS[id].icon + " " + CONTROLS[id].name + "!", "#fde68a");
      sfx.play("build");
      buzz(40);
      saveGame();
      closeSheet();
    }));
    body.querySelector("#removeControl")?.addEventListener("click", () => {
      const back = c.controlCost(null, j.key);
      if (!confirm("Remove the " + ctl.name.toLowerCase() + "? You get " + fmt(-back.coins) + " 💰 + " + fmt(-back.materials) + " 🧱 back, half its price.")) return;
      city.removeControl(j.key);
      saveGame();
      closeSheet();
    });
  });
}

// What happiness does and what's hurting it, with the worst intersections.
function openHappiness() {
  const h = city.happiness, f = city.happyFactor();
  const worst = [...(city.layout.graph.junctions?.values() || [])].filter((j) => j.load > 0.33).sort((a, b) => b.load - a.load).slice(0, 4);
  const pctSigned = (v) => (v >= 0 ? "+" : "−") + Math.abs(Math.round(v * 100)) + "%";
  const html =
    "<div class='stat-grid'><div class='stat'><b>" + happyFace(h) + " " + Math.round(h * 100) + "%</b><span>Happiness</span></div>" +
    "<div class='stat'><b>" + pctSigned(f - 1) + "</b><span>Growth &amp; taxes</span></div></div>" +
    "<p>Happy people move in faster and pay more taxes: up to +10% at 100%, down to −50% when everyone's fed up.</p>" +
    "<div class='card'><h3>🚗 Traffic</h3><div class='row'><span class='grow'>Time cars spend stuck</span><b>" + Math.round(city.congestion * 100) + "%</b></div>" +
    "<p class='muted'>Up to 20% is normal. Jams at busy intersections slow everyone down: shoppers reach shops less often, and fire trucks, police and the collector take longer.</p>" +
    (worst.length
      ? "<div class='list'>" + worst.map((j) =>
          "<div class='item-row'><span class='emoji'>" + (j.control ? CONTROLS[j.control].icon : "🚗") + "</span><div class='grow'><b>" + (j.jammed ? "Jammed" : "Busy") + " intersection</b>" +
          "<small>" + (j.control ? CONTROLS[j.control].name : "No signs") + " · " + Math.round(j.worst / 60) + "s longest wait</small></div>" +
          "<button class='small' data-junction='" + j.key + "'>👀</button></div>").join("") + "</div>"
      : "<p class='muted'>No busy intersections right now. 🎉</p>") +
    "<p class='muted'>Tap any intersection to add a 🛑 stop sign or 🚦 traffic light. The 🚦 Traffic map view shows them all.</p></div>";
  openSheet("😊 Happiness", html, (body) => {
    body.querySelectorAll("[data-junction]").forEach((b) => b.addEventListener("click", () => {
      const j = worst.find((x) => x.key === b.dataset.junction);
      closeSheet();
      if (!j) return;
      ui.focus = { at: scale(j.node, -1), zoom: Math.min(viewport.zoom, 1.4) };
      openJunctionSheet(j);
    }));
  });
}

// A heads-up the first time an intersection jams (then at most every 5 minutes).
function noticeJams(c) {
  if (visit || c !== city || ui.resting) return;
  const now = performance.now();
  if (ui.jamNoticed && now - ui.jamNoticed < 300000) return;
  const j = [...(c.layout.graph.junctions?.values() || [])].find((x) => x.jammed && !x.control);
  if (!j) return;
  ui.jamNoticed = now;
  toast("🚗 Traffic is jamming at an intersection – tap the 🚗 on the map to add a stop sign or light", 4500);
}

function openSafety() {
  if (city.tierReached < SAFETY_TIER) {
    return openSheet("🛡️ Safety", "<p>Fire &amp; police unlock at " + TIERS[SAFETY_TIER].icon + " " + TIERS[SAFETY_TIER].name + " (" + TIERS[SAFETY_TIER].pop + " people).</p>");
  }
  const sf = city.safety(), need = city.stationsNeeded();
  const income = city.incomeRate(), upkeep = city.upkeepRate();
  const pct = (v) => Math.round(v * 100) + "%";
  const kinds = SERVICE_IDS.map((k) => {
    const svc = SERVICES[k], n = city.stations(k).length;
    return "<div class='item-row'><span class='emoji'>" + svc.icon + "</span><div class='grow'><b>" + svc.name + "s · " + n + "</b>" +
      "<small>Covers " + pct(sf[k]) + " of buildings · about " + need + " cover the whole town</small></div>" +
      "<button data-build='" + k + "' class='gold'" + (city.coins < city.stationCost(k) ? " disabled" : "") + ">Build · " + fmt(city.stationCost(k)) + " 💰</button></div>";
  }).join("");
  const live = city.incidents.map((inc) =>
    "<div class='item-row'><span class='emoji'>" + SERVICES[inc.type].incident + "</span><div class='grow'><b>" + buildingName(inc.lot) + "</b>" +
    "<small>" + (inc.working > 0 || inc.responder ? SERVICES[inc.type].icon + " help is on the way" : mmss(Math.max(0, inc.limit - inc.t)) + " left · not covered") + "</small></div>" +
    "<button class='small' data-goto='" + inc.lot.id + "'>👀</button></div>").join("");
  const html =
    "<div class='stat-grid'><div class='stat'><b>🛡️ " + pct(sf.score) + "</b><span>Safety</span></div>" +
    "<div class='stat'><b>" + (city.safetyAppeal() >= 0 ? "+" : "") + pct(city.safetyAppeal()) + " ✨</b><span>Appeal from safety</span></div></div>" +
    (city.unpaid ? "<div class='card incident'><h3>⚠️ Upkeep unpaid</h3><p>Your stations stopped responding. They're back once you have " + fmt(upkeep * 60) + " 💰.</p></div>" : "") +
    (live ? "<div class='card'><h3>🚨 Happening now</h3><div class='list'>" + live + "</div></div>" : "") +
    "<div class='list'>" + kinds + "</div>" +
    "<div class='card'><h3>💸 Upkeep</h3><div class='row'><span class='grow'>All stations</span><b>" + perHour(upkeep) + " 💰/hour</b></div>" +
    "<div class='row'><span class='grow'>Your income</span><b>" + perHour(income) + " 💰/hour</b></div>" +
    "<p class='muted'>Covering the whole town with both kinds costs about " + Math.round(UPKEEP_SHARE * 100) + "% of your income (" + perHour(city.stationUpkeep()) + " 💰/hour per station). Level 2 reaches farther and responds faster; level 3 adds a second vehicle.</p></div>" +
    "<p class='muted'>Emergencies only happen while you're playing.</p>";
  ui.showCoverage = "fire";
  openSheet("🛡️ Fire & police", html, (body) => {
    body.querySelectorAll("[data-build]").forEach((b) => b.addEventListener("click", () => startStationPlacing(b.dataset.build)));
    body.querySelectorAll("[data-goto]").forEach((b) => b.addEventListener("click", () => {
      const lot = city.lots.find((l) => l.id === +b.dataset.goto);
      closeSheet();
      if (lot) ui.focus = { at: scale(lot.center, -1), zoom: Math.min(viewport.zoom, 1.4) };
    }));
  }, () => (ui.showCoverage = null));
}

function startStationPlacing(kind) {
  closeSheet();
  stopRoad();
  ui.placing = null;
  ui.placeStation = kind;
  $("#placeText").textContent = "Tap a lot for your " + SERVICES[kind].icon + " station";
  $("#placeBanner").hidden = false;
  // Show the whole town (on the flat map if it's big), with each station's reach.
  const b = city.layout.bounds();
  const zoom = clamp(Math.max((b.maxX - b.minX) / viewport.width, (b.maxY - b.minY) / viewport.height) * 1.2, viewport.minZoom, viewport.maxZoom);
  ui.focus = { at: scale(city.center(), -1), zoom };
}

function confirmStation(lot) {
  const kind = ui.placeStation, svc = SERVICES[kind], cost = city.stationCost(kind);
  const reach = city.lots.filter((l) => (l.kind === "res" || l.kind === "com" || l.kind === "ind") && l !== lot && City.covers(lot, l));
  const fresh = reach.filter((l) => !city.stations(kind).some((st) => City.covers(st, l))).length;
  ui.selected = lot;
  const html =
    (lot.kind ? "<p>This tears down the <b>" + buildingName(lot) + "</b> (level " + Math.max(1, lot.effectiveLevel) + ") here." + (lot.level > 1 ? " Its upgrades aren't refunded." : "") + "</p>" : "") +
    "<div class='stat-grid'><div class='stat'><b>" + reach.length + "</b><span>Buildings in reach</span></div>" +
    "<div class='stat'><b>" + fresh + "</b><span>Not covered yet</span></div></div>" +
    "<p class='muted'>Upkeep: about " + perHour(city.stationUpkeep()) + " 💰/hour.</p>" +
    "<button id='stationBtn' class='gold big'" + (city.coins < cost ? " disabled" : "") + ">Build " + svc.icon + " " + svc.name + " · " + fmt(cost) + " 💰</button>" +
    (city.coins < cost ? "<p class='muted' style='text-align:center'>Not enough coins</p>" : "") +
    "<button id='stationNo' class='big' style='margin-top:8px'>Pick another spot</button>";
  // Closing this sheet keeps placing mode on, so another lot can be tried.
  openSheet(svc.icon + " Build here?", html, (body) => {
    body.querySelector("#stationBtn").addEventListener("click", () => {
      if (!city.buildStation(lot, kind)) return toast("Not enough coins");
      floater(lot, svc.icon + " Station coming!", "#fde68a");
      buzz(40);
      stopPlacing();
      saveGame();
      closeSheet();
    });
    body.querySelector("#stationNo").addEventListener("click", closeSheet);
  });
}

function openStationSheet(lot, readOnly) {
  const c = readOnly ? visit.city : city;
  const svc = SERVICES[lot.special], lvl = Math.max(1, lot.effectiveLevel), r = City.response(lvl);
  const reach = c.lots.filter((l) => (l.kind === "res" || l.kind === "com" || l.kind === "ind") && City.covers(lot, l)).length;
  let html = "<p>" + svc.about + "</p>" +
    "<div class='stat-grid'><div class='stat'><b>" + reach + "</b><span>Buildings covered</span></div>" +
    "<div class='stat'><b>" + r.vehicles + "</b><span>" + svc.vehicle + (r.vehicles > 1 ? "s" : "") + "</span></div>" +
    "<div class='stat'><b>" + r.dispatch + "s</b><span>To roll out</span></div>" +
    "<div class='stat'><b>" + (readOnly ? "–" : perHour(city.stationUpkeep())) + "</b><span>💰/hour upkeep</span></div></div>";
  if (!readOnly) {
    if (lot.building > 0) html += "<p class='muted'>🏗️ Opening in " + Math.ceil(lot.building) + " seconds.</p>";
    if (city.unpaid) html += "<p class='muted'>⚠️ Upkeep unpaid – not responding.</p>";
    const up = city.stationUpgradeInfo(lot);
    if (up) {
      const what = lot.level === 1 ? "bigger area" : "2nd " + svc.vehicle;
      html += "<button id='upgradeBtn' class='gold big'" + (up.ok ? "" : " disabled") + ">⬆️ Level " + (lot.level + 1) + ": " + what + ", faster · " + fmt(up.cost) + " 💰</button>" +
        (city.coins < up.cost ? "<p class='muted' style='text-align:center'>Not enough coins</p>" : "");
    } else html += "<p class='muted'>Fully upgraded! 🌟</p>";
    if (city.canMove(lot)) html += MOVE_BUTTON;
    html += "<button id='closeStation' class='ghost big' style='margin-top:8px;color:#fca5a5'>Close this station</button>";
  }
  openSheet(svc.icon + " " + svc.name + " · level " + lvl, html, (body) => {
    hookMove(body, lot);
    const up = body.querySelector("#upgradeBtn");
    if (up) up.addEventListener("click", () => {
      if (!city.upgradeStation(lot)) return;
      floater(lot, "⬆️ Upgrading!", "#fde68a");
      buzz(40);
      saveGame();
      closeSheet();
    });
    const shut = body.querySelector("#closeStation");
    if (shut) shut.addEventListener("click", () => {
      if (!confirm("Close this " + svc.name.toLowerCase() + "? You won't get your coins back.")) return;
      city.closeStation(lot);
      saveGame();
      closeSheet();
    });
  });
}

// Sends vehicles from covering stations to emergencies, and drives them back.
function updateResponders(dt) {
  if (ui.responders.length && ui.responders[0].city !== city) ui.responders = [];
  for (const inc of city.incidents) {
    if (inc.responder || inc.working > 0) continue;
    const station = city.stationFor(inc.lot, inc.type);
    if (!station) {
      inc.wait = 0;
      continue;
    }
    const r = City.response(station.level);
    if (ui.responders.filter((v) => v.station === station).length >= r.vehicles) continue;
    if ((inc.wait = (inc.wait || 0) + dt) < r.dispatch) continue;
    const v = new Responder(city.layout.graph, inc.type, station, inc, r.speed);
    v.city = city;
    inc.responder = v;
    ui.responders.push(v);
  }
  const everyone = [...carsOnRoad(), ...ui.responders, ...(ui.collector ? ui.collector.trucks : [])];
  for (const v of ui.responders) clearTheWay(v);
  for (const v of ui.responders) {
    if (v.station.kind !== "svc") v.state = "done"; // its station closed
    else if ((v.state === "out" || v.state === "working") && v.inc.lot.incident !== v.inc) v.state = "back"; // over without us
    if (v.state === "arrived") {
      v.state = "working";
      v.inc.working = City.response(v.station.level).work;
    }
    v.update(everyone);
  }
  ui.responders = ui.responders.filter((v) => v.state !== "done");
}

// Cars ahead of a fire truck, police car or collector on its way pull over.
function clearTheWay(v) {
  if (!v.rushing || !v.ahead) return;
  for (const car of ui.cars) {
    if (car instanceof Commuter && distance(car, v) < 200 && v.ahead.some((a) => distance(a.p, car) < 30)) car.pullOver();
  }
}

// Up to one car per 6 people, but no more than the roads can hold without
// jamming everywhere (one per 300 units of road in a small town, thinning out
// as the town spreads and trips get longer), and at most MAX_TOWN_CARS so
// phones stay smooth. The count stays the same around the clock, so shop
// visits (and income) do too.
const MAX_TOWN_CARS = 120;
function roadLength(c) {
  const segs = c.layout.graph.segments;
  const v = c.layout.graph.version;
  if (c._roadLen && c._roadLen.v === v) return c._roadLen.len;
  const len = segs.reduce((sum, s) => sum + s.length(), 0);
  c._roadLen = { v, len };
  return len;
}
// The flat map takes over from the 3D view past MAP_ZOOM, and hands back
// when you zoom in again.
function syncMapView(active) {
  const on = viewport.zoom > MAP_ZOOM;
  if (on === !!ui.map && (!on || ui.map.city === active.city)) return;
  ui.map = on ? new MapView(active.city) : null;
  canvas3d.hidden = on;
  viewport.projector = on ? null : lowpoly.projector(viewport);
  document.body.classList.toggle("map-view", on);
  if (on && !ui.mapHinted) {
    ui.mapHinted = true;
    toast("🗺️ Map view – tap anywhere to zoom back in");
  }
}

// Cars pulled over at a stop are out of the way of traffic.
const carsOnRoad = () => ui.cars.filter((car) => !car.parked);

// Everything driving, for intersections and cars to check against.
function roadUsers() {
  const everyone = carsOnRoad();
  if (ui.drive) everyone.push(ui.drive);
  if (ui.collector && !visit) everyone.push(...ui.collector.trucks);
  if (!visit) everyone.push(...ui.responders);
  return everyone;
}

// Once a frame, before anything drives: intersections let waiting cars in.
function stepJunctions(c) {
  const junctions = syncJunctions(c.layout.graph, c.controls);
  if (!junctions.size) return;
  const everyone = roadUsers();
  for (const j of junctions.values()) j.tick(everyone);
}

// Cars only look at cars in their own and the neighboring grid cells.
const GRID = 300;
function neighborhoods(cars) {
  const cells = new Map();
  for (const car of cars) {
    const k = Math.floor(car.x / GRID) + "," + Math.floor(car.y / GRID);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(car);
  }
  return (car) => {
    const cx = Math.floor(car.x / GRID), cy = Math.floor(car.y / GRID), near = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) near.push(...(cells.get(cx + i + "," + (cy + j)) || []));
    return near;
  };
}

function updateTraffic(active, dt) {
  const c = active.city;
  const want = Math.min(MAX_TOWN_CARS, Math.floor(c.pop / 6), Math.floor(roadLength(c) / (300 + 4 * c.roadCount)));
  // Residents finish their trips and go inside; if the town shrinks, cars leave.
  ui.cars = ui.cars.filter((car) => !car.done);
  if (ui.cars.length > want) ui.cars.pop();
  else if (ui.cars.length < want) {
    // One new trip per frame, from a building, unless another car is in the way.
    const trip = planTrip(c.lots, clockHour());
    const car = trip ? new Commuter(c.layout.graph, trip, onStop) : new TownCar(c.layout.graph);
    if (!ui.cars.some((o) => distance(o, car) < 60)) ui.cars.push(car);
  }
  const near = neighborhoods(roadUsers());
  let driving = 0, stuck = 0;
  for (const car of ui.cars) {
    car.update(near(car));
    if (car.state !== "driving") continue;
    driving++;
    if (car.speed < 0.4 && (car.waitingFor || (car.jWait && car.jWait.t > 90))) stuck++;
  }
  // Measure how bad traffic is (it sets 😊 happiness) while the town runs.
  if (!visit && driving >= 3 && Date.now() - c.lastActive < ACTIVE_GRACE) c.sampleTraffic(stuck / driving, dt);
  updateCollector();
  noticeJams(c);
}

// A shopper stopping at a shop spends a little there (more at bigger shops),
// which goes into its 💰 bag.
function onStop(car, lot, why) {
  if (visit || why !== "errand" || lot.kind !== "com" || lot.line === "office" || lot.building > 0 || lot.incident) return;
  const spend = Math.max(1, lot.effectiveLevel);
  lot.coins = Math.min(lot.coins + spend, city.storeCap(lot));
  lot.visits = (lot.visits || 0) + 1;
  if (viewport.zoom < 1.5) floater(car, "🛍️ +" + spend + " 💰", "#fde68a");
}

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
const touch = new TouchCamera(viewport, { onTap, onPan: () => (ui.unrotate = ui.follow = ui.focus = null), onGrab: roadGrab, onDrag: roadDrag, onDrop: () => (ui.roadDrag = null) });
// iOS Home Screen apps can lay the page out shorter than the screen (by the
// status bar's height), leaving a strip at the bottom that nothing can draw
// into. Measure it so the CSS can paint it to match the bottom bar. Safari tabs
// and Android are left alone.
function fitHomeScreenApp() {
  if (navigator.standalone !== true) return;
  const portrait = innerHeight >= innerWidth;
  const full = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
  const gap = clamp(full - innerHeight, 0, 80);
  document.documentElement.style.setProperty("--gap", gap + "px");
  document.documentElement.classList.toggle("ios-gap", gap > 0);
}
fitHomeScreenApp();
window.addEventListener("resize", () => {
  fitHomeScreenApp();
  viewport.resize();
});

let last = performance.now();
let saveTimer = 0;
let barTimer = 0;
function loop(now) {
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  viewport.fit();
  if (ui.follow) {
    const truck = ui.collector && ui.collector.trucks.includes(ui.follow) && !visit;
    if (!truck && !(ui.cars.includes(ui.follow) && !ui.follow.done)) {
      const f = ui.follow;
      if (f instanceof Commuter && f.done && f.leg === f.stops.length - 1) toast("🏁 " + f.name + " made it to " + placeName(f.stops[f.leg]));
      ui.follow = null;
    }
    else {
      viewport.offset = lerp2D(viewport.offset, scale(ui.follow, -1), 0.1);
      viewport.zoom += (Math.min(viewport.zoom, 1.6) - viewport.zoom) * 0.08;
    }
  }
  if (ui.focus) {
    viewport.offset = lerp2D(viewport.offset, ui.focus.at, 0.12);
    viewport.zoom += (ui.focus.zoom - viewport.zoom) * 0.12;
    if (distance(viewport.offset, ui.focus.at) < 2 && Math.abs(viewport.zoom - ui.focus.zoom) < 0.01) ui.focus = null;
  }
  if (ui.unrotate) {
    viewport.angle *= 0.8;
    if (Math.abs(viewport.angle) < 0.005) [viewport.angle, ui.unrotate] = [0, false];
  }

  stepJunctions(visit ? visit.city : city);
  // The town runs while you're here and for 15 minutes after your last tap.
  if (Date.now() - city.lastActive < ACTIVE_GRACE) {
    handleEvents(city.tick(dt));
    if (!visit) {
      handleEvents(city.tickSafety(dt));
      updateResponders(dt);
    }
  } else if (!ui.resting) {
    ui.resting = true;
    saveGame();
  }
  const active = visit || { city, renderer };
  updateTraffic(active, dt);

  if (ui.drive) {
    ui.drive.update(renderer.borders, ui.cars);
    if (ui.drive.damaged) {
      ui.drive.crashTime = (ui.drive.crashTime || 0) + dt;
      if (ui.drive.crashTime > 1.5) {
        stopDriving();
        startDriving();
      }
    }
    viewport.offset = lerp2D(viewport.offset, scale(ui.drive, -1), 0.12);
  }

  for (const f of ui.floaters) f.age += dt;
  ui.floaters = ui.floaters.filter((f) => f.age < f.life);

  touch.update();
  syncMapView(active);
  const coverage = visit ? null : ui.placeStation || (ui.selected && ui.selected.kind === "svc" ? ui.selected.special : null) || ui.showCoverage || (LENS_COVERAGE[ui.lens] ? ui.lens : null);
  if (ui.map) {
    ui.map.draw(ctx, viewport, {
      selected: ui.selected,
      cars: visit ? ui.cars : [...ui.cars, ...ui.responders, ...(ui.collector ? ui.collector.trucks : [])],
      coverage,
    });
  } else {
    active.renderer.draw(ctx, viewport, {
      placing: ui.moving || (ui.placing && isPlot(ui.placing)) ? "empty" : !!(ui.placing || ui.placeStation),
      road: visit ? null : ui.road ? { plan: ui.road.plan, handles: roadHandles() } : ui.roadPick ? { plan: { pts: ui.roadPick.pts, ok: true, lots: ui.roadPick.lots.map((l) => l.poly), width: ui.roadPick.avenue ? AVENUE_W : ROAD_W }, handles: [] } : null,
      selected: ui.selected,
      cars: visit ? ui.cars : [...ui.cars, ...ui.responders, ...(ui.collector ? ui.collector.trucks : [])],
      coverage,
      player: ui.drive,
      floaters: ui.floaters,
      junctions: [...(active.city.layout.graph.junctions?.values() || [])],
      now,
    });
  }

  if ((barTimer += dt) > 0.2) {
    barTimer = 0;
    updateTopbar();
  }
  trackFeedbackNudge(dt);
  if ((saveTimer += dt) > 10) {
    saveTimer = 0;
    savePrefs(); // keeps the play time for the feedback nudge
    saveGame();
    if (now - lastSync > 120000) syncOnline();
  }
  requestAnimationFrame(loop);
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    saveGame();
    syncOnline();
  } else catchUp();
});
window.addEventListener("pagehide", saveGame);

// Any touch or key counts as being here. After 15 minutes without one the town
// rests, even with the app left open.
function markActive() {
  if (!city) return;
  if (ui.resting) {
    ui.resting = false;
    toast("💤 Your town rested while you were away – it's busy again!");
  }
  city.lastActive = Date.now();
}
for (const ev of ["pointerdown", "keydown", "wheel"]) addEventListener(ev, markActive, { capture: true, passive: true });

// Progress made while the app was closed: only up to 15 minutes after your last tap.
function catchUp() {
  if (!city) return; // still choosing a map
  const now = Date.now();
  const away = (now - city.lastSeen) / 1000;
  const worked = Math.max(0, (Math.min(now, city.lastActive + ACTIVE_GRACE) - city.lastSeen) / 1000);
  city.lastActive = now;
  ui.resting = false;
  if (away < 60) return;
  const s = city.simulate(worked);
  city.lastSeen = now;
  saveGame();
  const waiting = (city.plotCount ? "<p class='muted'>🎒 " + city.plotCount + (city.plotCount > 1 ? " buildings are" : " building is") + " waiting for you to pick a lot!</p>" : "") +
    (!city.roadJob && city.materials >= city.roadCost() ? "<p class='muted'>🛣️ You have enough 🧱 for a new road – tap the road bar to draw it!</p>" : "");
  if (s.pop > 0 || s.roads > 0 || s.plots > 0 || waiting) {
    const hours = away / 3600;
    showModal({
      icon: "🌙",
      title: "While you were away…",
      body: "It's been " + (hours >= 1 ? Math.floor(hours) + "h " : "") + Math.floor((away % 3600) / 60) + "m." +
        (worked < away - 60 ? "<p class='muted'>Your town kept working for " + duration(worked * 1000) + " after your last tap, then rested.</p>" : "") +
        "<div class='gains'>" + (s.pop ? "<span class='gain'>+" + s.pop + " 👥</span>" : "") +
        (s.plots ? "<span class='gain'>+" + s.plots + " 🎒</span>" : "") +
        (s.roads ? "<span class='gain'>+" + s.roads + " 🛣️</span>" : "") +
        (s.coins ? "<span class='gain'>+" + fmt(s.coins) + " 💰</span>" : "") + "</div>" +
        (s.upkeep ? "<p class='muted'>Station upkeep: " + fmt(s.upkeep) + " 💰 (included)</p>" : "") + waiting,
      button: "Welcome back!",
    });
  }
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
// A brand new player first picks the land their town grows on.
(async function boot() {
  try {
    await loadLowPoly();
  } catch (e) {
    return showUnsupported(e);
  }
  const saved = readJSON(SAVE_KEY, null);
  if (saved) {
    try {
      city = City.fromSave(saved);
    } catch (e) {
      console.error("Save unreadable", e);
    }
  }
  if (city) return start(false);
  openMapPicker((map, seed) => {
    city = City.create(seed, map);
    start(true);
  });
})();

function start(fresh) {
  try {
    setRenderer(city);
  } catch (e) {
    return showUnsupported(e);
  }
  lowpoly.onQuality((msg) => toast("🧊 " + msg));
  renderLens();
  viewport.lookAt(city.center());
  // a little swoop in when the town opens
  ui.focus = { at: viewport.offset, zoom: viewport.zoom };
  viewport.zoom = Math.min(MAP_ZOOM, viewport.zoom * 2.2);
  if (fresh) {
    saveGame();
    showWelcome(true);
  } else {
    catchUp();
    if (prefs.seenVersion !== VERSION) showWhatsNew(prefs.seenVersion);
    if (city.tierReached >= SAFETY_TIER) showSafetyIntro();
  }
  prefs.seenVersion = VERSION;
  savePrefs();
  const m = location.hash.match(/^#visit=(.+)$/);
  if (m) startVisit(m[1]);
  updateTopbar();

  online.onChange = (event) => {
    if (event === "SIGNED_IN") offerCloudTown(false);
    if (event === "USER_UPDATED" && online.email) toast("☁️ Your town is protected");
  };
  online.start().then((ok) => {
    if (!ok) return;
    const t = location.hash.match(/^#town=([^&]+)/);
    if (t) visitHandle(t[1]).then((found) => found || history.replaceState(null, "", location.pathname + location.search));
    offerCloudTown(false).then(() => syncOnline(true));
    flushFeedback();
  });
  requestAnimationFrame(loop);

  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}
