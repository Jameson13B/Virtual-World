// ---------------------------------------------------------------------------
// City state + economy.
//
//   🧱 materials  -> when you can afford a road, you draw where it goes
//   new roads     -> new empty lots
//   empty lots    -> the town sends the homes 🏠, shops 🏪 or factories 🏭 it
//                    needs to the bag, and the player picks where each goes
//   homes         -> room for people 👥     shops -> jobs + 💰 to collect
//                                            factories -> jobs + 🧱 to collect
//   specials      -> parks, schools, towers… raise ✨ appeal (faster growth)
// ---------------------------------------------------------------------------

const TIERS = [
  { pop: 0, name: "Hamlet", icon: "🏕️" },
  { pop: 10, name: "Village", icon: "🏡", reward: 30 },
  { pop: 40, name: "Town", icon: "🏘️", reward: 60 },
  { pop: 120, name: "City", icon: "🏙️", reward: 120 },
  { pop: 400, name: "Metropolis", icon: "🌆", reward: 250 },
  { pop: 1000, name: "Megalopolis", icon: "🌃", reward: 500 },
  { pop: 2500, name: "Metroplex", icon: "🌉", reward: 2000 },
  { pop: 5000, name: "Capital", icon: "🏛️", reward: 5000 },
  { pop: 10000, name: "Global City", icon: "🌍", reward: 12000 },
];

const SPECIALS = {
  park: { icon: "🌳", name: "Park", rarity: "uncommon", appeal: 0.15, about: "Shady trees, a duck pond and benches for a quiet afternoon." },
  fountain: { icon: "⛲", name: "Fountain", rarity: "uncommon", appeal: 0.12, about: "A stone fountain that never stops splashing. Wishes not guaranteed." },
  carousel: { icon: "🎠", name: "Carousel", rarity: "uncommon", appeal: 0.12, about: "Painted horses going round and round under a striped roof." },
  school: { icon: "🏫", name: "School", rarity: "rare", appeal: 0.3, about: "Brick classrooms, a bell tower and a schoolyard full of noise." },
  clinic: { icon: "🏥", name: "Clinic", rarity: "rare", appeal: 0.3, about: "Doctors on call day and night, with a helipad on the roof." },
  fire: { icon: "🚒", name: "Fire Station", rarity: "rare", appeal: 0.25, station: "fire", about: "The fire truck is washed, parked out front and ready to roll." },
  library: { icon: "📚", name: "Library", rarity: "rare", appeal: 0.25, about: "Marble columns and a million quiet pages behind them." },
  tower: { icon: "🗼", name: "Sky Tower", rarity: "legendary", appeal: 0.6, about: "The tallest thing for miles, with a revolving restaurant at the top." },
  stadium: { icon: "🏟️", name: "Stadium", rarity: "legendary", appeal: 0.8, about: "Floodlights, a perfect pitch and a crowd that never stops doing the wave." },
  wheel: { icon: "🎡", name: "Ferris Wheel", rarity: "legendary", appeal: 0.6, about: "A glittering wheel with the best view of town from the top car." },
};
const SPECIAL_IDS = Object.keys(SPECIALS);

// Fire and police stations (lot kind "svc", with `special` holding which one).
// Each covers every building within its radius. Level 2 widens the circle and
// responds faster; level 3 adds a second vehicle and responds faster still.
const SERVICES = {
  fire: { icon: "🚒", name: "Fire station", vehicle: "fire truck", incident: "🔥", about: "Puts out fires before buildings burn down." },
  police: { icon: "🚓", name: "Police station", vehicle: "police car", incident: "🦹", about: "Stops robberies before shops lose their 💰." },
};
const SERVICE_IDS = Object.keys(SERVICES);
const SERVICE_RADIUS = 1500;
const SERVICE_RADIUS_WIDE = 2100; // level 2 and up
const SAFETY_TIER = 2; // Town: stations unlock and emergencies start
const UPKEEP_SHARE = 0.2; // full level-1 coverage of both kinds costs 20% of income
const INCIDENT_TIME = { fire: 60, police: 120 }; // seconds until a fire burns / robbers escape
const SAFETY_GRACE = 600; // seconds of play before the first emergency
// The town only runs while the player is around, and for this long after their last tap.
const ACTIVE_GRACE = 15 * 60 * 1000;

// Intersection controls (the junction logic is in traffic.js). Each costs a
// few minutes of income plus a share of a road's 🧱. The one already there
// counts toward a better one; a cheaper one, or none, gives back half the
// difference.
const CONTROLS = {
  stop2: { icon: "🛑", name: "2-way stop", minutes: 5, share: 0.05, min: 50, about: "The main road keeps moving; cars on the side roads stop and wait for a gap." },
  stop4: { icon: "✋", name: "4-way stop", minutes: 10, share: 0.1, min: 100, about: "Everyone stops, then cars take turns in the order they arrived. Fair when every road is busy." },
  light: { icon: "🚦", name: "Traffic light", minutes: 20, share: 0.2, min: 250, about: "The main road and the side roads take turns on green. Moves the most cars." },
};
const CONTROL_IDS = Object.keys(CONTROLS);

// Every home starts as a cottage and picks its line on its first upgrade:
// houses stay small but make the town nicer (up to +30% ✨ when every home is a
// villa), while townhouses and apartments pack people in. Shops and offices
// are picked when they're placed and work the same, except that only shops get
// shoppers. Factories have one line.
const LINES = {
  house: { kind: "res", icon: "🏡", names: ["", "Cottage", "House", "Villa"], people: [0, 6, 10, 14], cost: [0, 100, 400] },
  apt: { kind: "res", icon: "🏘️", names: ["", "Cottage", "Townhouses", "Apartments"], people: [0, 6, 14, 30], cost: [0, 200, 800] },
  shop: { kind: "com", icon: "🏪", names: ["", "Corner shop", "Market", "Mall"] },
  office: { kind: "com", icon: "🏢", names: ["", "Small office", "Office block", "Office tower"] },
};
const HOUSE_APPEAL = 0.3;
// A finished home or business can switch to the other line at the same level.
const SWITCH_TO = { house: "apt", apt: "house", shop: "office", office: "shop" };
// Share-code letters per kind and line, by level. Homes and shops from before
// lines keep their letters: townhouses and apartments, and the office tower.
const LOT_CHARS = { "res:": "a", "res:apt": "abc", "res:house": "ade", "com:shop": "ABS", "com:office": "ONC", "ind:": "xyz" };
const LOT_CODES = {};
for (const [key, chars] of Object.entries(LOT_CHARS)) {
  const [kind, line] = key.split(":");
  [...chars].forEach((ch, i) => (LOT_CODES[ch] ||= { kind, line: line || null, level: i + 1 }));
}

// Factories start appearing at Town, as about 1 in 4 of the job buildings.
const INDUSTRY_TIER = 2;
// Widening streets into avenues (two lanes each way) unlocks at City.
const AVENUE_TIER = 3;
const INDUSTRY_SHARE = 0.25;

const NAME_PARTS = {
  start: ["Oak", "Maple", "River", "Stone", "Clear", "Ash", "Pine", "Willow", "Bright", "Fox", "Elder", "Silver", "Cedar", "Amber", "Hollow", "North", "Rose", "Iron", "Moss", "Gold", "Lark", "Wren", "Cobble", "Sun", "Frost"],
  end: ["field", "brook", "haven", "ford", "dale", "wood", "ridge", "port", "ton", "ville", "bury", "stead", "mere", "hill", "crest", "vale", "wick", "gate", "moor", "fall"],
};

function cityNameFromSeed(seed) {
  const rng = createRNG(hashInts(seed, 99));
  return NAME_PARTS.start[Math.floor(rng() * NAME_PARTS.start.length)] +
    NAME_PARTS.end[Math.floor(rng() * NAME_PARTS.end.length)];
}

function todayKey(d = new Date()) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

const MARKET_HOURS = 6;
function marketPeriod(d = new Date()) {
  return todayKey(d) + "/" + Math.floor(d.getHours() / MARKET_HOURS);
}

const randomSeed = () => (Math.random() * 4294967296) >>> 0;

class City {
  #way = null; // the lots the road being built will pave over
  constructor({ seed, name, graph = null, map = "classic" }) {
    this.seed = seed;
    this.name = name || cityNameFromSeed(seed);
    this.terrain = new Terrain(map, seed);
    this.map = this.terrain.type;
    this.layout = new CityLayout(seed, graph, this.terrain);
    this.version = 0; // bumps whenever geometry changes (for the renderer)

    this.materials = 0;
    this.coins = 0;
    this.pop = 0;
    this.roadJob = null;
    this.roadReady = false; // told the player there's enough 🧱 for a road
    this.inventory = [];
    this.plots = { res: 0, com: 0, ind: 0 }; // buildings in the bag, waiting for a lot
    this.scanned = {};
    this.daily = { last: null, streak: 0 };
    this.market = { day: null, bought: 0 }; // materials bought this restock (`day` is the restock key)
    this.tierReached = 0;
    this.stats = { scans: 0, kinds: {}, collected: 0 };
    this.createdAt = Date.now();
    this.lastSeen = Date.now();
    this.lastActive = Date.now(); // last time the player touched the game
    this.safetyGrace = SAFETY_GRACE;
    this.incidents = []; // live emergencies (never saved: they only happen while playing)
    this.unpaid = false; // couldn't pay station upkeep, so the stations stopped responding
    this.controls = {}; // intersection (junctionKey) → control type
    this.congestion = 0; // share of driving time spent stuck in traffic, smoothed (0…1)
  }

  // A brand new city: one road, one house, one shop, middle of nowhere. `map`
  // is one of MAP_IDS; towns from before map types are "classic".
  static create(seed = randomSeed(), map = "classic") {
    const city = new City({ seed, map });
    const lots = city.layout.lots;
    const home = lots[0];
    const shop = lots.find((l) => l.center.x * home.center.x + l.center.y * home.center.y < 0 && l !== home) || lots[1];
    if (home) Object.assign(home, { kind: "res", level: 1 });
    if (shop) Object.assign(shop, { kind: "com", line: "shop", level: 1, coins: 5 });
    city.pop = 3;
    city.coins = 10;
    city.materials = 10;
    return city;
  }

  // ---- derived values ----------------------------------------------------
  get lots() {
    return this.layout.lots;
  }

  get plotCount() {
    return this.plots.res + this.plots.com + this.plots.ind;
  }

  // Empty lots with nothing being built on them.
  openLots() {
    return this.lots.filter((l) => !l.kind && l.building <= 0 && !this.inRoadWay(l));
  }

  // Whether the road being built will pave over this (empty) lot, so nothing
  // can go on it meanwhile.
  inRoadWay(lot) {
    const job = this.roadJob;
    if (!job) return false;
    if (this.#way?.job !== job) this.#way = { job, lots: new Set(this.layout.lotsInWay(job.pts)) };
    return this.#way.lots.has(lot);
  }

  get capacity() {
    let c = 0;
    for (const l of this.lots) if (l.kind === "res") c += City.residents(l);
    return c;
  }

  // How many people a home holds at `level`. A cottage (no line yet) holds 6.
  static residents(lot, level = lot.effectiveLevel) {
    return LINES[lot.line]?.people?.[level] ?? level * 6;
  }

  // Houses make a town nicer to live in: up to HOUSE_APPEAL when every home is a villa.
  houseAppeal() {
    let homes = 0, nice = 0;
    for (const l of this.lots) {
      if (l.kind !== "res" || l.effectiveLevel < 1) continue;
      homes++;
      if (l.line === "house") nice += l.effectiveLevel - 1;
    }
    return homes ? (HOUSE_APPEAL * nice) / (2 * homes) : 0;
  }

  get jobs() {
    let j = 0;
    for (const l of this.lots) if (l.kind === "com" || l.kind === "ind") j += l.effectiveLevel * 5;
    return j;
  }

  get appeal() {
    let a = 1;
    for (const l of this.lots) {
      if (l.kind === "special" && l.building <= 0) a += SPECIALS[l.special]?.appeal || 0;
    }
    return Math.max(0.5, a + this.houseAppeal() + this.safetyAppeal());
  }

  // ---- 😊 happiness -----------------------------------------------------------
  // How people feel about living here. For now it's all traffic: up to 20% of
  // driving time stuck is normal, and by 70% everyone's fed up.
  get happiness() {
    return clamp(1 - (this.congestion - 0.2) / 0.5, 0, 1);
  }

  // Happy towns grow faster and pay more taxes: ×1.1 at 100%, ×0.5 at 0%.
  happyFactor() {
    return 0.5 + 0.6 * this.happiness;
  }

  // The game measures traffic while it runs: `stuck` is the share of driving
  // cars stuck right now; it's smoothed over about a minute.
  sampleTraffic(stuck, dt) {
    this.congestion += (clamp(stuck, 0, 1) - this.congestion) * Math.min(1, dt / 60);
  }

  // ---- intersections ------------------------------------------------------------
  #controlPrice(type) {
    const c = CONTROLS[type];
    if (!c) return { coins: 0, materials: 0 };
    return {
      coins: Math.round(Math.max(c.min, this.incomeRate() * 60 * c.minutes) / 10) * 10,
      materials: Math.max(1, Math.round(this.roadCost() * c.share)),
    };
  }

  // What changing intersection `key` to `type` (null: no control) costs, at
  // today's prices. Negative amounts are given back.
  controlCost(type, key = null) {
    const now = this.#controlPrice(key && this.controls[key]), next = this.#controlPrice(type);
    const diff = (d, step) => (d >= 0 ? d : -Math.floor(-d / 2 / step) * step);
    return { coins: diff(next.coins - now.coins, 10), materials: diff(next.materials - now.materials, 1) };
  }

  // Puts a control on the intersection `key` (replacing any other).
  buildControl(key, type) {
    if (!CONTROLS[type] || this.controls[key] === type) return false;
    const cost = this.controlCost(type, key);
    if (this.coins < cost.coins || this.materials < cost.materials) return false;
    this.coins -= cost.coins;
    this.materials -= cost.materials;
    this.controls[key] = type;
    return true;
  }

  removeControl(key) {
    if (!this.controls[key]) return false;
    const back = this.controlCost(null, key);
    this.coins -= back.coins;
    this.materials -= back.materials;
    delete this.controls[key];
    return true;
  }

  // ---- fire & police -------------------------------------------------------
  // From Town, good coverage adds up to +25% appeal. From City, poor coverage
  // also costs up to 15%.
  safetyAppeal() {
    const t = this.tierReached;
    if (t < SAFETY_TIER) return 0;
    const s = this.safety().score;
    return t > SAFETY_TIER ? 0.4 * s - 0.15 : 0.25 * s;
  }

  stations(kind = null) {
    return this.lots.filter((l) => l.kind === "svc" && (!kind || l.special === kind));
  }

  // Stations that are built, paid for and so actually respond.
  #working(kind) {
    return this.unpaid ? [] : this.stations(kind).filter((l) => l.building <= 0);
  }

  // How far a station reaches. Any other lot (say, one picked for a new
  // station) gets the level-1 radius.
  static reach(lot) {
    return lot.kind === "svc" && lot.effectiveLevel >= 2 ? SERVICE_RADIUS_WIDE : SERVICE_RADIUS;
  }

  static covers(station, lot) {
    const dx = station.center.x - lot.center.x, dy = station.center.y - lot.center.y, r = City.reach(station);
    return dx * dx + dy * dy <= r * r;
  }

  // Share of homes, shops and factories each service covers, cached for a
  // couple of seconds (appeal asks for it every frame).
  safety() {
    const now = Date.now();
    if (this._safety && now - this._safety.at < 2000) return this._safety;
    const lots = this.lots.filter((l) => l.kind === "res" || l.kind === "com" || l.kind === "ind");
    const share = (kind) => {
      const st = this.#working(kind);
      if (!lots.length) return st.length ? 1 : 0;
      return lots.filter((l) => st.some((s) => City.covers(s, l))).length / lots.length;
    };
    const fire = share("fire"), police = share("police");
    this._safety = { at: now, fire, police, score: (fire + police) / 2 };
    return this._safety;
  }

  #invalidateSafety() {
    this._safety = null;
    this._needed = null;
  }

  // About how many stations of one kind it takes to cover the whole town
  // (a greedy cover over building lots), refreshed every 30 s.
  stationsNeeded() {
    const now = Date.now();
    if (this._needed && now - this._needed.at < 30000) return this._needed.n;
    const lots = this.lots.filter((l) => l.kind && l.kind !== "special" && l.kind !== "svc");
    const near = lots.map((a) => lots.filter((b) => City.covers(a, b)));
    const left = new Set(lots);
    let n = 0;
    while (left.size) {
      let best = null, bestK = 0;
      near.forEach((list) => {
        let k = 0;
        for (const l of list) if (left.has(l)) k++;
        if (k > bestK) [best, bestK] = [list, k];
      });
      for (const l of best) left.delete(l);
      n++;
    }
    this._needed = { at: now, n: Math.max(1, n) };
    return this._needed.n;
  }

  // Coins per second from taxes plus what every shop earns.
  incomeRate() {
    let shops = 0;
    for (const l of this.lots) if (l.kind === "com" && l.building <= 0) shops += l.level;
    return this.pop * 0.003 * this.happyFactor() + shops * 0.03 * this.appealBase();
  }

  appealBase() {
    let a = 1;
    for (const l of this.lots) if (l.kind === "special" && l.building <= 0) a += SPECIALS[l.special]?.appeal || 0;
    return a + this.houseAppeal();
  }

  // 💰 per second for one station, whatever its level: covering the whole town
  // with level-1 stations of both kinds costs UPKEEP_SHARE of income.
  stationUpkeep() {
    return (this.incomeRate() * UPKEEP_SHARE) / 2 / this.stationsNeeded();
  }

  upkeepRate() {
    return this.stations().length * this.stationUpkeep();
  }

  // Ten minutes of income in a town one station covers, less per station as
  // the town needs more (covering a town that needs 9 costs about 30 minutes,
  // not 90). Each station of that kind you already have adds half again of
  // that spread over what the town needs, so the price only climbs steeply
  // once you have more than it takes to cover everything.
  stationCost(kind) {
    const need = this.stationsNeeded();
    const base = Math.max(100, (this.incomeRate() * 600) / Math.sqrt(need));
    return Math.round((base * (1 + (0.5 * this.stations(kind).length) / need)) / 10) * 10;
  }

  // Level 2 costs 20 minutes of income, level 3 costs 45, a little less in
  // towns that need more than 4 stations to cover (about 3/4 at 16).
  stationUpgradeInfo(lot) {
    if (lot.kind !== "svc" || lot.level >= 3) return null;
    const minutes = (lot.level === 1 ? 20 : 45) * Math.min(1, (4 / this.stationsNeeded()) ** 0.2);
    const cost = Math.round(Math.max(lot.level === 1 ? 200 : 500, this.incomeRate() * 60 * minutes) / 10) * 10;
    return { cost, ok: this.coins >= cost && lot.building <= 0 };
  }

  // How a station of this level responds: vehicles out at once, seconds to
  // dispatch and on scene, and how fast its vehicles drive.
  static response(level) {
    return { vehicles: level >= 3 ? 2 : 1, dispatch: [0, 6, 3, 1][level], work: [0, 4, 3, 2][level], speed: [0, 3, 3.6, 4.2][level] };
  }

  // Builds a station on an empty lot or in place of a home, shop or factory.
  buildStation(lot, kind, { free = false, level = 1 } = {}) {
    if (!lot || lot.kind === "special" || lot.kind === "svc" || this.inRoadWay(lot)) return false;
    const cost = free ? 0 : this.stationCost(kind);
    if (this.coins < cost) return false;
    if (lot.kind === "com" || lot.kind === "ind") this.#payOut(lot);
    this.#clearIncident(lot);
    this.coins -= cost;
    Object.assign(lot, { kind: "svc", special: kind, line: null, freeSwitch: false, level, building: 12, coins: 0 });
    this.#invalidateSafety();
    return true;
  }

  upgradeStation(lot) {
    const info = this.stationUpgradeInfo(lot);
    if (!info || !info.ok) return false;
    this.coins -= info.cost;
    lot.level++;
    lot.building = 8;
    this.#invalidateSafety();
    return true;
  }

  // Closes a station for good (no refund). The lot is empty again.
  closeStation(lot) {
    if (!lot || lot.kind !== "svc") return false;
    Object.assign(lot, { kind: null, special: null, line: null, freeSwitch: false, level: 0, building: 0, coins: 0 });
    this.#invalidateSafety();
    return true;
  }

  // The nearest working station of a kind that covers `lot`, or null.
  stationFor(lot, kind) {
    let best = null, bestD = Infinity;
    for (const s of this.#working(kind)) {
      const d = distance(s.center, lot.center);
      if (d <= City.reach(s) && d < bestD) [best, bestD] = [s, d];
    }
    return best;
  }

  // Emergencies, only while the player is in the game. About one every 3
  // minutes for a 40-building town, every minute for 450 buildings.
  tickSafety(dt, rand = Math.random) {
    const events = [];
    if (this.tierReached < SAFETY_TIER) return events;
    if (this.safetyGrace > 0) {
      this.safetyGrace -= dt;
      return events;
    }
    const lots = this.lots.filter((l) => (l.kind === "res" || l.kind === "com" || l.kind === "ind") && l.building <= 0 && !l.incident);
    if (lots.length && rand() < dt * 0.0008 * Math.sqrt(lots.length)) {
      const shops = lots.filter((l) => l.kind !== "res");
      const type = shops.length && rand() < 0.5 ? "police" : "fire";
      const pool = type === "police" ? shops : lots;
      const lot = pool[Math.floor(rand() * pool.length)];
      const inc = { lot, type, t: 0, limit: INCIDENT_TIME[type], working: 0, responder: null };
      lot.incident = inc;
      this.incidents.push(inc);
      events.push({ type: "incident", inc });
    }
    for (const inc of [...this.incidents]) {
      if (inc.lot.incident !== inc) {
        this.incidents.splice(this.incidents.indexOf(inc), 1);
        continue;
      }
      if (inc.working > 0) {
        if ((inc.working -= dt) <= 0) events.push(this.resolve(inc, "station"));
        continue;
      }
      if ((inc.t += dt) >= inc.limit) events.push(this.#expire(inc));
    }
    return events;
  }

  // The fire burns: the building drops a level, and a level-1 building is
  // gone. Or the robbers get away with everything the shop was holding.
  #expire(inc) {
    const lot = inc.lot;
    this.#clearIncident(lot);
    if (inc.type === "fire") {
      const name = lot.kind;
      if (lot.level <= 1) Object.assign(lot, { kind: null, line: null, freeSwitch: false, level: 0, building: 0, coins: 0 });
      else {
        lot.level--;
        if (lot.kind === "res" && lot.level === 1) Object.assign(lot, { line: null, freeSwitch: false }); // back to a cottage
        lot.coins = Math.min(lot.coins, this.storeCap(lot));
      }
      this.#invalidateSafety();
      return { type: "burned", inc, lost: !lot.kind, was: name };
    }
    const stolen = Math.floor(lot.coins);
    lot.coins = 0;
    return { type: "robbed", inc, stolen };
  }

  resolve(inc, by) {
    this.#clearIncident(inc.lot);
    this.stats.saved = (this.stats.saved || 0) + 1;
    return { type: "resolved", inc, by };
  }

  #clearIncident(lot) {
    const inc = lot.incident;
    if (!inc) return;
    lot.incident = null;
    const i = this.incidents.indexOf(inc);
    if (i >= 0) this.incidents.splice(i, 1);
  }

  // Paying a private crew to handle an emergency right now: 5 minutes of income.
  crewCost() {
    return Math.round(Math.max(30, this.incomeRate() * 300) / 5) * 5;
  }

  callCrew(inc) {
    const cost = this.crewCost();
    if (this.coins < cost || inc.lot.incident !== inc) return null;
    this.coins -= cost;
    return this.resolve(inc, "crew");
  }

  get tier() {
    let t = 0;
    TIERS.forEach((tier, i) => {
      if (this.pop >= tier.pop) t = i;
    });
    return t;
  }

  get roadCount() {
    return this.layout.roadCount;
  }

  // The usual price of the next road, with `n` roads built so far.
  static roadPrice(n) {
    return Math.round(20 + 12 * Math.pow(Math.max(0, n - 1), 1.4));
  }

  roadCost() {
    return City.roadPrice(this.roadCount);
  }

  // What a planned road costs: the usual price, plus more for every bit of
  // land past the first 600, of tunnel past the first 400 and of bridge past
  // the first 600 (a 1000 road over land costs 1.5×, a 1500 tunnel or bridge
  // about 2×), and a fifth more for a curve.
  roadPlanCost(plan, base = this.roadCost()) {
    const land = plan.length - plan.tunnel - plan.bridge;
    const extra = Math.max(0, land - 600) / 800 + Math.max(0, plan.tunnel - 400) / 1000 + Math.max(0, plan.bridge - 600) / 900 + (plan.curved ? 0.2 : 0);
    return Math.round(base * (1 + extra));
  }

  // A road from a to b (bending through `bend`), checked and priced. See
  // CityLayout.planRoad.
  planRoad(a, b, bend = null) {
    const plan = this.layout.planRoad(a, b, bend);
    plan.cost = this.roadPlanCost(plan);
    return plan;
  }

  // How much scans and the daily gift are multiplied by. Tied to the road cost
  // so a typical scan stays worth about a third of a road at any town size.
  rewardScale() {
    return Math.max(1 + Math.max(0, this.roadCount - 1) * 0.08, this.roadCost() / 80);
  }

  roadDuration() {
    return Math.min(60, 12 + this.roadCount * 1.5);
  }

  // 🧱 per second for each factory level. All level-1 factories together make
  // about a third of a road per hour (fewer than 3 make less), and upgrading
  // them all raises that to a full road per hour.
  factoryRate() {
    let n = 0;
    for (const l of this.lots) if (l.kind === "ind") n++;
    return this.roadCost() / 3 / 3600 / Math.max(3, n);
  }

  // A cottage's first upgrade picks its line (`line`); without one, this is
  // the cheaper house.
  upgradeInfo(lot, line = lot.line) {
    if (!["res", "com", "ind"].includes(lot.kind) || lot.level >= 3) return null;
    if (lot.kind === "res" && lot.level === 1) line ||= "house";
    const cost = (lot.kind === "res" && LINES[line]?.cost?.[lot.level]) || (lot.level === 1 ? 150 : 600);
    const needPop = lot.level === 1 ? 40 : 120;
    return { cost, needPop, line, ok: this.coins >= cost && this.pop >= needPop && lot.building <= 0 };
  }

  center() {
    const b = this.layout.bounds();
    return new Point((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2);
  }

  // ---- simulation ---------------------------------------------------------
  tick(dt, rand = Math.random) {
    const events = [];
    this.goodsRate = this.factoryRate();

    // Roads are only built where the player draws them. Materials keep piling
    // up until then.
    if (this.roadJob) {
      this.roadJob.t += dt;
      if (this.roadJob.t >= this.roadJob.duration) {
        const lots = this.layout.addRoad(this.roadJob.pts);
        this.roadJob = null;
        this.version++;
        events.push({ type: "road", lots: lots.length });
      }
    }
    const ready = !this.roadJob && this.materials >= this.roadCost();
    if (ready && !this.roadReady) events.push({ type: "roadReady" });
    this.roadReady = ready;

    const appeal = this.appeal;
    const empties = [];
    for (const lot of this.lots) {
      if (lot.building > 0) {
        lot.building -= dt;
        if (lot.building <= 0) {
          lot.building = 0;
          if (lot.kind === "svc") this.#invalidateSafety();
          events.push({ type: "built", lot });
        }
        continue;
      }
      if (lot.incident && lot.incident.type === "police") {
        // robbers in the shop: nothing earned until they're gone
      } else if (lot.kind === "com") {
        lot.coins = Math.min(lot.coins + lot.level * 0.03 * appeal * dt, this.storeCap(lot));
      } else if (lot.kind === "ind") {
        lot.coins = Math.min(lot.coins + lot.level * this.goodsRate * dt, this.storeCap(lot)); // 🧱, stored in `coins`
      } else if (!lot.kind) {
        empties.push(lot);
      }
    }

    // The town decides what its empty lots need (about one building per 50 s
    // per lot, faster with appeal) and sends it to the bag for the player to
    // place. There's never more in the bag than empty lots to put it on.
    let open = empties.length - this.plotCount;
    let expected = dt * 0.02 * appeal * Math.max(0, open);
    while (expected > 0 && open > 0) {
      if (rand() < Math.min(1, expected)) {
        const kind = this.#demand();
        if (!kind) break;
        this.plots[kind]++;
        open--;
        events.push({ type: "plot", kind });
      }
      expected -= 1;
    }

    // People move in while there's housing, a little faster in bigger, nicer
    // towns (but not so fast that new homes fill in seconds); taxes trickle in.
    const cap = this.capacity, happy = this.happyFactor();
    if (this.pop < cap) this.pop = Math.min(cap, this.pop + dt * 0.024 * Math.sqrt(appeal) * happy * (1 + cap * 0.001));
    else this.pop = Math.max(cap, this.pop - dt * 0.5);
    this.coins += dt * this.pop * 0.003 * happy;

    // Station upkeep. Without the coins for it, stations stop responding until
    // there's a minute of upkeep in the bank again.
    const rate = this.upkeepRate(), upkeep = rate * dt;
    if (upkeep > 0) {
      const unpaid = this.unpaid ? this.coins < rate * 60 : this.coins < upkeep;
      if (!unpaid) this.coins -= upkeep;
      if (unpaid !== this.unpaid) {
        this.unpaid = unpaid;
        this.#invalidateSafety();
        events.push({ type: unpaid ? "unpaid" : "paid" });
      }
    } else this.unpaid = false;

    const tier = this.tier;
    if (tier > this.tierReached) {
      for (let t = this.tierReached + 1; t <= tier; t++) {
        this.materials += TIERS[t].reward || 0;
        events.push({ type: "tier", tier: t });
        if (t === SAFETY_TIER) events.push({ type: "safetyUnlocked" });
      }
      this.tierReached = tier;
    }
    return events;
  }

  // Homes vs shops is decided by demand: homes need jobs nearby, shops need
  // customers. Buildings waiting in the bag count as if they were built.
  #demand() {
    let cap = this.plots.res * 6, jobs = (this.plots.com + this.plots.ind) * 5;
    for (const l of this.lots) {
      if (l.kind === "res") cap += City.residents(l, Math.max(1, l.level));
      if (l.kind === "com" || l.kind === "ind") jobs += Math.max(1, l.level) * 5;
    }
    // Each job supports 2.2 residents and each resident wants 0.6 jobs. Because
    // 2.2 × 0.6 > 1, homes and shops keep leapfrogging instead of stalling.
    const resDemand = jobs * 2.2 + 10 - cap;
    const comDemand = this.pop * 0.6 + 3 - jobs;
    if (resDemand <= 0 && comDemand <= 0) return null;
    return resDemand >= comDemand ? "res" : this.#wantsFactory() ? "ind" : "com";
  }

  #wantsFactory() {
    if (this.tierReached < INDUSTRY_TIER) return false;
    let shops = this.plots.com, factories = this.plots.ind;
    for (const l of this.lots) {
      if (l.kind === "com") shops++;
      else if (l.kind === "ind") factories++;
    }
    return factories < (shops + factories + 1) * INDUSTRY_SHARE;
  }

  // Fast-forwards time (offline progress). Returns a summary of what changed.
  simulate(seconds) {
    const before = { pop: this.pop, coins: this.coins, roads: this.roadCount, plots: this.plotCount };
    const upkeep = this.upkeepRate() * seconds;
    const step = seconds > 3600 ? 2 : 1;
    for (let s = 0; s < seconds; s += step) this.tick(step);
    return {
      pop: Math.floor(this.pop) - Math.floor(before.pop),
      coins: Math.floor(this.coins - before.coins),
      roads: this.roadCount - before.roads,
      plots: Math.max(0, this.plotCount - before.plots),
      upkeep: Math.floor(upkeep),
    };
  }

  // ---- player actions -----------------------------------------------------
  // Starts building a road the player drew (see planRoad). Longer roads take
  // a little longer. Returns the plan, or null if it can't be built.
  buildRoad(a, b, bend = null) {
    if (this.roadJob) return null;
    const plan = this.planRoad(a, b, bend);
    if (!plan.ok || this.materials < plan.cost) return null;
    this.materials -= plan.cost;
    this.roadJob = { pts: plan.pts.map((p) => ({ x: p.x, y: p.y })), t: 0, duration: Math.round(this.roadDuration() * clamp(plan.length / 600, 1, 2)) };
    this.roadReady = false;
    this.version++;
    return plan;
  }

  // What removing the stretch of road under `p` (see CityLayout.stretchAt)
  // would do. Everything on it is bulldozed: homes, shops and factories go
  // back in the bag with half of what their upgrades cost, specials go back in
  // the bag, stations give back half their price, and what shops and factories
  // held is collected. The road itself gives back half of what it would cost
  // to build again. Null if there's no road there.
  planRemoval(p, reach = 1.5) {
    const stretch = this.layout.stretchAt(p, reach);
    if (!stretch) return null;
    const pts = stretch.pts, lots = this.layout.lotsOn(stretch), road = this.#measure(pts);
    const avenue = stretch.segs.every((s) => s.lanes === 2);
    const plan = {
      stretch, pts, lots, avenue, at: average(stretch.segs[0].p1, stretch.segs[0].p2), length: Math.round(road.length),
      // (an avenue gives back half of its widening too)
      materials: Math.round(this.roadPlanCost(road, City.roadPrice(this.roadCount - 1)) / 2) * (avenue ? 2 : 1), coins: 0,
      buildings: lots.filter((l) => l.kind), plots: { res: 0, com: 0, ind: 0 }, specials: [], stations: 0,
    };
    for (const lot of plan.buildings) {
      const back = this.#refund(lot);
      plan.coins += back.coins;
      plan.materials += back.materials;
      if (back.plot) plan.plots[back.plot]++;
      if (back.special) plan.specials.push(back.special);
      if (lot.kind === "svc") plan.stations++;
    }
    plan.reason = this.layout.removeProblem(stretch) || (this.#joinsRoadJob(stretch) ? "The road being built joins it – wait for it to finish" : null);
    plan.ok = !plan.reason;
    return plan;
  }

  // A stretch's length, how much of it is tunnel and bridge, and whether it
  // bends, for pricing it like a road (see roadPlanCost).
  #measure(pts) {
    const road = { length: 0, tunnel: 0, bridge: 0, curved: false };
    for (let i = 1; i < pts.length; i++) {
      road.length += distance(pts[i - 1], pts[i]);
      road.tunnel += this.terrain.tunnelLength(pts[i - 1], pts[i]);
      road.bridge += this.terrain.bridgeLength(pts[i - 1], pts[i]);
      if (i > 1 && dot(normalize(subtract(pts[i - 1], pts[i - 2])), normalize(subtract(pts[i], pts[i - 1]))) < 0.99) road.curved = true;
    }
    return road;
  }

  // What widening the stretch of road under `p` into an avenue costs: the
  // same 🧱 as building it new. Empty lots in the way are paved over (a
  // building in the way stops it). Null if there's no road there.
  planWidening(p, reach = 1.5) {
    const stretch = this.layout.stretchAt(p, reach);
    if (!stretch) return null;
    const way = this.layout.lotsInWidening(stretch);
    const plan = { stretch, at: average(stretch.segs[0].p1, stretch.segs[0].p2), cost: this.roadPlanCost(this.#measure(stretch.pts)), paved: way.length };
    const tier = TIERS[AVENUE_TIER];
    plan.reason = this.tierReached < AVENUE_TIER ? "Avenues unlock at " + tier.icon + " " + tier.name + " (" + tier.pop + " people)"
      : stretch.segs.every((s) => s.lanes === 2) ? "It's already an avenue"
      : way.some((l) => l.kind || l.building > 0) ? "A building is in the way"
      : way.some((l) => this.inRoadWay(l)) ? "The road being built is in the way"
      : null;
    plan.ok = !plan.reason;
    return plan;
  }

  // Widens the stretch of road under `p` into an avenue (see planWidening).
  // Returns the plan carried out, or null.
  widenRoad(p) {
    const plan = this.planWidening(p);
    if (!plan?.ok || this.materials < plan.cost) return null;
    this.materials -= plan.cost;
    this.layout.widenRoad(plan.stretch);
    this.version++;
    return plan;
  }

  // Whether the road under way starts or ends on this stretch (other than at
  // a junction that stays).
  #joinsRoadJob(stretch) {
    const job = this.roadJob;
    if (!job) return false;
    const ends = [stretch.pts[0], stretch.pts[stretch.pts.length - 1]];
    return [job.pts[0], job.pts[job.pts.length - 1]].some((e) => {
      if (!stretch.segs.some((s) => s.distanceToPoint(e) < 1.5)) return false;
      return !ends.some((n) => n.equals(e) && this.layout.degree(n) > 1);
    });
  }

  // What comes back for the building on a lot when its road goes.
  #refund(lot) {
    const back = { coins: 0, materials: 0, plot: null, special: null };
    if (lot.kind === "res" || lot.kind === "com" || lot.kind === "ind") {
      back.plot = lot.kind;
      const cost = (lot.kind === "res" && LINES[lot.line]?.cost) || [0, 150, 600];
      let paid = 0;
      for (let l = 1; l < lot.level; l++) paid += cost[l] || 0;
      back.coins = Math.floor(paid / 2 / 10) * 10;
      if (lot.kind === "ind") back.materials = Math.floor(lot.coins);
      else back.coins += Math.floor(lot.coins);
    } else if (lot.kind === "special") back.special = lot.special;
    else if (lot.kind === "svc") back.coins = Math.round(this.stationCost(lot.special) / 2 / 10) * 10;
    return back;
  }

  // Removes the stretch of road under `p` (see planRemoval) and everything on
  // it. Intersections that are no longer intersections lose their signs, with
  // half their price back. Returns the plan carried out, or null.
  removeRoad(p) {
    const plan = this.planRemoval(p);
    if (!plan?.ok) return null;
    for (const lot of plan.buildings) {
      const back = this.#refund(lot);
      this.#clearIncident(lot);
      if (back.plot) this.plots[back.plot]++;
      if (back.special) this.inventory.push(back.special);
      Object.assign(lot, { kind: null, special: null, line: null, freeSwitch: false, level: 0, building: 0, coins: 0 });
    }
    this.coins += plan.coins;
    this.materials += plan.materials;
    this.layout.removeRoad(plan.stretch);
    for (const end of [plan.pts[0], plan.pts[plan.pts.length - 1]]) {
      const key = Math.round(end.x) + "," + Math.round(end.y);
      if (!this.controls[key] || this.layout.degree(end) >= 3) continue;
      const back = this.controlCost(null, key);
      plan.coins -= back.coins;
      plan.materials -= back.materials;
      this.removeControl(key);
    }
    this.#invalidateSafety();
    this.version++;
    return plan;
  }

  // Builds a home, shop or factory from the bag on an empty lot. A business
  // goes up as a shop or an office (`line`).
  placeBuilding(lot, kind, line = null, rand = Math.random) {
    if (!lot || lot.kind || lot.building > 0 || this.inRoadWay(lot) || !(this.plots[kind] > 0)) return false;
    this.plots[kind]--;
    line = kind === "com" ? (line === "office" ? "office" : "shop") : null;
    Object.assign(lot, { kind, special: null, line, freeSwitch: false, level: 1, building: 10 + rand() * 10, coins: 0 });
    return true;
  }

  // Puts every building in the bag on a random empty lot, each business the
  // same as the nearest one. Returns how many.
  placeAll(rand = Math.random) {
    const open = this.openLots();
    let n = 0;
    for (const kind of ["res", "com", "ind"]) {
      while (this.plots[kind] > 0 && open.length) {
        const lot = open.splice(Math.floor(rand() * open.length), 1)[0];
        if (this.placeBuilding(lot, kind, kind === "com" ? this.#nearestLine(lot, kind) : null, rand)) n++;
      }
    }
    return n;
  }

  #nearestLine(lot, kind) {
    let best = null, bestD = Infinity;
    for (const l of this.lots) {
      if (l === lot || l.kind !== kind || !l.line) continue;
      const d = distance(l.center, lot.center);
      if (d < bestD) [best, bestD] = [l.line, d];
    }
    return best;
  }

  // A shop holds up to 30 coins per level and fills in ~1000 s / appeal. A
  // factory holds 30 minutes of its 🧱. The 💰 bag / 📦 crate appears (and can
  // be collected) once it's at least a quarter full.
  storeCap(lot) {
    if (lot.kind === "ind") return lot.level * (this.goodsRate ?? this.factoryRate()) * 1800;
    return 30 * lot.level;
  }

  bagReady(lot) {
    return (lot.kind === "com" || lot.kind === "ind") && lot.building <= 0 && !lot.incident && lot.coins >= Math.max(1, this.storeCap(lot) * 0.25);
  }

  // Collects a shop's 💰 or a factory's 🧱, minus `cut` (the collector's fee).
  // Returns how much the town kept.
  collect(lot, cut = 0) {
    if (!this.bagReady(lot)) return 0;
    return this.#payOut(lot, cut);
  }

  #payOut(lot, cut = 0) {
    const amount = Math.floor(lot.coins);
    const kept = Math.round(amount * (1 - cut));
    lot.coins -= amount;
    if (lot.kind === "ind") {
      this.materials += kept;
    } else {
      this.coins += kept;
      this.stats.collected += kept;
    }
    return kept;
  }

  // Switching a home's line pays the difference in upgrade costs, or gives
  // back half of it (like intersection controls). Shops and offices earn the
  // same, so switching those costs half of what went into upgrades (at least
  // 50). Buildings from before lines switch once for free.
  switchInfo(lot) {
    const to = SWITCH_TO[lot.line];
    if (!to || lot.building > 0 || lot.incident || lot.level < (lot.kind === "res" ? 2 : 1)) return null;
    const paid = (line) => [0, 0, ...(LINES[line].cost || [0, 150, 600]).slice(1)].slice(0, lot.level + 1).reduce((a, b) => a + b, 0);
    let cost;
    if (lot.freeSwitch) cost = 0;
    else if (lot.kind === "res") {
      const d = paid(to) - paid(lot.line);
      cost = d >= 0 ? d : -Math.floor(-d / 2 / 10) * 10;
    } else cost = Math.max(50, paid(lot.line) / 2);
    return { to, cost, free: lot.freeSwitch, ok: this.coins >= cost };
  }

  switchLine(lot) {
    const info = this.switchInfo(lot);
    if (!info || !info.ok) return false;
    this.coins -= info.cost;
    Object.assign(lot, { line: info.to, freeSwitch: false });
    return true;
  }

  upgrade(lot, line) {
    const info = this.upgradeInfo(lot, line);
    if (!info || !info.ok) return false;
    if (lot.kind === "res" && lot.level === 1) {
      if (LINES[line]?.kind !== "res") return false;
      lot.line = line;
    }
    this.coins -= info.cost;
    lot.level++;
    lot.building = 8 + lot.level * 4;
    return true;
  }

  // Specials go on an empty lot or replace a home, shop or factory. Whatever a
  // shop or factory was holding is collected first.
  placeSpecial(lot, id) {
    const i = this.inventory.indexOf(id);
    if (i < 0 || !lot || lot.kind === "special" || lot.kind === "svc" || this.inRoadWay(lot)) return false;
    if (SPECIALS[id].station) {
      if (!this.buildStation(lot, SPECIALS[id].station, { free: true, level: 2 })) return false;
      this.inventory.splice(i, 1);
      return true;
    }
    if (lot.kind === "com" || lot.kind === "ind") this.#payOut(lot);
    this.#clearIncident(lot);
    this.inventory.splice(i, 1);
    Object.assign(lot, { kind: "special", special: id, line: null, freeSwitch: false, level: 1, building: 6, coins: 0 });
    return true;
  }

  // What a special sells for: a few minutes of income and a little 🧱,
  // more for rarer ones.
  sellValue(id) {
    const m = { uncommon: 1, rare: 2, legendary: 4 }[SPECIALS[id].rarity] || 1;
    return {
      coins: Math.round((Math.max(50, this.incomeRate() * 300) * m) / 10) * 10,
      materials: Math.max(1, Math.round(this.roadCost() * 0.1 * m)),
    };
  }

  // Sells a special from the bag, or a placed one (`lot`), which empties its lot.
  sellSpecial(id, lot = null) {
    if (lot) {
      if (lot.kind !== "special" || lot.special !== id) return null;
      Object.assign(lot, { kind: null, special: null, line: null, freeSwitch: false, level: 0, building: 0, coins: 0 });
    } else {
      const i = this.inventory.indexOf(id);
      if (i < 0) return null;
      this.inventory.splice(i, 1);
    }
    const v = this.sellValue(id);
    this.coins += v.coins;
    this.materials += v.materials;
    return v;
  }

  // Puts a placed special back in the bag. The lot is empty again, ready for
  // whatever the town needs next.
  removeSpecial(lot) {
    if (!lot || lot.kind !== "special") return false;
    this.inventory.push(lot.special);
    Object.assign(lot, { kind: null, special: null, line: null, freeSwitch: false, level: 0, building: 0, coins: 0 });
    return true;
  }

  // Moves a finished building to an empty lot, or swaps it with the building
  // there. Levels and anything stored inside go along. Free, so the player can
  // rearrange their town however they like.
  canMove(lot) {
    return !!lot && !!lot.kind && lot.building <= 0 && !lot.incident;
  }

  moveBuilding(from, to) {
    if (!this.canMove(from) || !to || to === from || to.building > 0 || to.incident || this.inRoadWay(to)) return false;
    const fields = ["kind", "special", "line", "freeSwitch", "level", "building", "coins", "visits"];
    const a = {}, b = {};
    for (const f of fields) [a[f], b[f]] = [from[f], to[f]];
    Object.assign(from, b);
    Object.assign(to, a);
    if (from.kind === "svc" || to.kind === "svc") this.#invalidateSafety();
    return true;
  }

  // The market restocks every 6 hours (midnight, 6am, noon, 6pm) with half a
  // road's worth of materials, so coins speed a town up – more for players who
  // check in often – without letting taxes snowball it on their own.
  marketStock(now = new Date()) {
    const total = Math.max(10, Math.round((this.roadCost() * 0.5) / 10) * 10);
    const bought = this.market.day === marketPeriod(now) ? this.market.bought : 0;
    const next = new Date(now);
    next.setHours(Math.floor(now.getHours() / MARKET_HOURS) * MARKET_HOURS + MARKET_HOURS, 0, 0, 0);
    return { total, left: Math.max(0, total - bought), restockIn: next - now };
  }

  buyMaterials(amount, price) {
    if (this.coins < price || amount > this.marketStock().left) return false;
    const period = marketPeriod();
    if (this.market.day !== period) this.market = { day: period, bought: 0 };
    this.market.bought += amount;
    this.coins -= price;
    this.materials += amount;
    return true;
  }

  dailyStatus() {
    const today = todayKey();
    if (this.daily.last === today) return { available: false, streak: this.daily.streak };
    const y = new Date();
    y.setDate(y.getDate() - 1);
    const streak = this.daily.last === todayKey(y) ? this.daily.streak + 1 : 1;
    return { available: true, streak, materials: Math.round((15 + 5 * Math.min(streak - 1, 7)) * this.rewardScale()), coins: 20 };
  }

  claimDaily() {
    const s = this.dailyStatus();
    if (!s.available) return null;
    this.daily = { last: todayKey(), streak: s.streak };
    this.materials += s.materials;
    this.coins += s.coins;
    return s;
  }

  applyReward(r) {
    this.materials += r.materials;
    this.coins += r.coins;
    if (r.pop) this.pop = Math.min(Math.max(this.pop, this.capacity), this.pop + r.pop);
    if (r.item) this.inventory.push(r.item);
    this.scanned[r.key] = { at: Date.now(), kind: r.kind, icon: r.icon };
    this.stats.scans++;
    this.stats.kinds[r.kind] = (this.stats.kinds[r.kind] || 0) + 1;
  }

  // ---- persistence --------------------------------------------------------
  toSave() {
    return {
      v: 1,
      seed: this.seed,
      map: this.map,
      name: this.name,
      graph: { ...this.layout.graph.toJSON(), roads: this.layout.roads },
      lots: this.layout.allLots.map((l) => [l.kind || 0, l.level, +l.building.toFixed(1), +l.coins.toFixed(2), l.special || 0, l.line || 0, l.freeSwitch ? 1 : 0]),
      materials: this.materials,
      coins: this.coins,
      pop: this.pop,
      roadJob: this.roadJob,
      inventory: this.inventory,
      plots: this.plots,
      scanned: this.scanned,
      daily: this.daily,
      market: this.market,
      tierReached: this.tierReached,
      stats: this.stats,
      createdAt: this.createdAt,
      lastSeen: Date.now(),
      lastActive: this.lastActive,
      safetyGrace: this.safetyGrace,
      controls: this.controls,
      congestion: this.congestion,
    };
  }

  static fromSave(data) {
    const city = new City({ seed: data.seed, name: data.name, graph: data.graph, map: data.map });
    (data.lots || []).forEach((s, i) => {
      const lot = city.layout.allLots[i];
      if (!lot) return;
      lot.kind = s[0] || null;
      lot.level = s[1];
      lot.building = s[2];
      lot.coins = s[3];
      lot.special = s[4] || null;
      lot.line = s[5] || null;
      lot.freeSwitch = !!s[6];
    });
    for (const k of ["materials", "coins", "pop", "roadJob", "inventory", "plots", "scanned", "daily", "market", "tierReached", "stats", "createdAt", "lastSeen", "lastActive", "safetyGrace", "controls", "congestion"]) {
      if (data[k] !== undefined) city[k] = data[k];
    }
    if (data.lastActive === undefined) city.lastActive = city.lastSeen;
    // Roads under way from before curves went straight from a to b.
    if (city.roadJob && !city.roadJob.pts) city.roadJob = { pts: [city.roadJob.a, city.roadJob.b], t: city.roadJob.t, duration: city.roadJob.duration };
    city.roadReady = !city.roadJob && city.materials >= city.roadCost();
    city.plots = { res: 0, com: 0, ind: 0, ...city.plots };
    for (const lot of city.lots) {
      // Fire Station drops placed before stations existed become level-2 stations.
      if (lot.kind === "special" && SPECIALS[lot.special]?.station) Object.assign(lot, { kind: "svc", special: SPECIALS[lot.special].station, level: 2 });
      // Homes and shops from before lines keep their look (townhouses and
      // apartments are the apartment line, the office tower is an office), and
      // since nobody picked that, they can switch once for free.
      if (lot.kind === "res" && lot.level >= 2 && !lot.line) Object.assign(lot, { line: "apt", freeSwitch: true });
      if (lot.kind === "com" && !lot.line) Object.assign(lot, { line: lot.level >= 3 ? "office" : "shop", freeSwitch: true });
    }
    return city;
  }

  // Compact code for sharing/visiting. Includes the road graph itself so it
  // rebuilds identically regardless of app version.
  toShareCode() {
    const g = this.layout.graph;
    const index = new Map(g.points.map((p, i) => [p, i]));
    const lotChars = this.layout.allLots.map((l) => {
      if (!l.kind || l.effectiveLevel < 1) return ".";
      if (l.kind === "res" && l.effectiveLevel === 1) return "a";
      const chars = LOT_CHARS[l.kind + ":" + (l.line || "")];
      if (chars) return chars[l.effectiveLevel - 1];
      if (l.kind === "svc") return (l.special === "fire" ? "FGH" : "PQR")[l.effectiveLevel - 1];
      return String(Math.max(0, SPECIAL_IDS.indexOf(l.special)));
    }).join("");
    const data = {
      v: 1,
      n: this.name,
      s: this.seed,
      m: this.map,
      p: g.points.flatMap((p) => [p.x, p.y]),
      e: g.segments.flatMap((s) => [index.get(s.p1), index.get(s.p2)]),
      l: lotChars,
      u: Math.floor(this.pop),
      c: this.createdAt,
      j: this.controls,
      r: this.layout.roads,
    };
    const json = JSON.stringify(data);
    return btoa(unescape(encodeURIComponent(json))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  static fromShareCode(code) {
    const b64 = code.trim().replace(/-/g, "+").replace(/_/g, "/");
    const data = JSON.parse(decodeURIComponent(escape(atob(b64))));
    const pts = [];
    for (let i = 0; i < data.p.length; i += 2) pts.push({ x: data.p[i], y: data.p[i + 1] });
    const segs = [];
    for (let i = 0; i < data.e.length; i += 2) segs.push({ p1: pts[data.e[i]], p2: pts[data.e[i + 1]] });
    const city = new City({ seed: data.s, name: data.n, graph: { points: pts, segments: segs, roads: data.r }, map: data.m });
    [...data.l].forEach((ch, i) => {
      const lot = city.layout.allLots[i];
      if (!lot || ch === ".") return;
      if (LOT_CODES[ch]) Object.assign(lot, LOT_CODES[ch]);
      else if ("FGH".includes(ch)) Object.assign(lot, { kind: "svc", special: "fire", level: "FGH".indexOf(ch) + 1 });
      else if ("PQR".includes(ch)) Object.assign(lot, { kind: "svc", special: "police", level: "PQR".indexOf(ch) + 1 });
      else Object.assign(lot, { kind: "special", level: 1, special: SPECIAL_IDS[+ch] || "park" });
    });
    city.pop = data.u || 0;
    city.createdAt = data.c || Date.now();
    city.controls = data.j || {};
    return city;
  }
}
