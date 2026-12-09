// ---------------------------------------------------------------------------
// City layout: the road network and the building lots along it.
//
// Roads grow one at a time, wherever the player draws them. Every road is kept
// in a log (`roads`), and replaying the log rebuilds the town exactly, lots and
// all, so a shared city looks the same on another phone. Only +,-,*,/ and sqrt are used for
// geometry here because those give identical results on every device
// (unlike sin/cos/hypot). The terrain (terrain.js) follows the same rule, as
// roads and lots stay on dry, buildable land.
// ---------------------------------------------------------------------------

const ROAD_W = 100;
// An avenue (two lanes each way) takes up the gap between a street and its
// lots, so widening a street leaves the lots along it where they are.
const AVENUE_W = 136;
const roadWidth = (seg) => (seg?.lanes === 2 ? AVENUE_W : ROAD_W);
const LOT_DEPTH = 120;
const LOT_GAP = 20;
const NODE_MARGIN = 72; // lots keep this far from junctions so roads can branch
const ROAD_GAP = 230; // min distance between unrelated roads (fits a row of lots)
const MIN_ROAD = 300;
const MAX_LAND = 1000; // most of a road that can run over land (bridges and tunnels come on top)
const SPLIT_MARGIN = 120; // a road joining another partway along keeps this far from its ends
const BEND_COS = 0.86; // the sharpest bend between two pieces of a curve (about 30°)
const BEND_MARGIN = LOT_GAP / 2; // lots run up close to the bends of a curve

function hashInts(...nums) {
  let h = 0x811c9dc5;
  for (const n of nums) {
    h = Math.imul(h ^ (n | 0), 0x01000193);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
    h ^= h >>> 12;
  }
  return h >>> 0;
}

// 53-bit string hash (cyrb53)
function hashString(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

function rectAround(a, b, halfWidth) {
  const n = scale(perpendicular(normalize(subtract(b, a))), halfWidth);
  return new Polygon([add(a, n), add(b, n), subtract(b, n), subtract(a, n)]);
}

// The strip around a road that lots stay out of.
function roadRect(seg) {
  return rectAround(seg.p1, seg.p2, Math.max(ROAD_W / 2 + LOT_GAP / 2, roadWidth(seg) / 2 + 1));
}

function segmentDistance(s1, s2) {
  if (getIntersection(s1.p1, s1.p2, s2.p1, s2.p2)) return 0;
  return Math.min(
    s1.distanceToPoint(s2.p1), s1.distanceToPoint(s2.p2),
    s2.distanceToPoint(s1.p1), s2.distanceToPoint(s1.p2)
  );
}

class Lot {
  constructor(id, poly, segIndex) {
    this.id = id;
    this.poly = poly;
    this.segIndex = segIndex;
    this.center = average(average(poly.points[0], poly.points[1]), average(poly.points[2], poly.points[3]));
    // game state
    this.kind = null; // null | "res" | "com" | "ind" | "special"
    this.level = 0;
    this.building = 0; // seconds of construction left
    this.coins = 0;
    this.special = null;
    this.line = null; // which kind of home or business (LINES in city.js)
    this.freeSwitch = false; // built before lines, so its first switch is free
  }

  get effectiveLevel() {
    return this.building > 0 ? this.level - 1 : this.level;
  }
}

class CityLayout {
  constructor(seed, graphInfo = null, terrain = new Terrain("classic", seed)) {
    this.seed = seed;
    this.terrain = terrain;
    this.allLots = []; // every lot ever made, in order (saves index into this)
    this.lots = []; // the ones still there: a road through town paves over a few
    this.roadRects = [];
    // Every road built, in order, as [x0, y0, x1, y1, …] (a curve has more
    // points), every stretch removed, as { rm: [x, y] } (a point on it), and
    // every stretch widened into an avenue, as { up: [x, y] }.
    this.roads = [];
    if (graphInfo?.roads) {
      // Replay the roads in order, so lots come out exactly as during play.
      this.graph = new Graph();
      for (const r of graphInfo.roads) {
        if (r.rm) this.#remove(this.stretchAt(new Point(r.rm[0], r.rm[1])), r);
        else if (r.up) this.#widen(this.stretchAt(new Point(r.up[0], r.up[1])), r);
        else this.#build(r);
      }
    } else if (graphInfo) {
      // Towns from before the road log: one straight road per segment.
      const saved = Graph.load(graphInfo);
      this.graph = new Graph(saved.points, []);
      for (const seg of saved.segments) {
        this.#attach(seg);
        this.roads.push([seg.p1.x, seg.p1.y, seg.p2.x, seg.p2.y]);
      }
    } else {
      this.graph = new Graph();
      this.#found();
    }
  }

  #found() {
    const rng = createRNG(hashInts(this.seed, 1));
    let dir = normalize(new Point(rng() * 2 - 1, (rng() * 2 - 1) * 0.5));
    if (magnitude(dir) === 0) dir = new Point(1, 0);
    const half = 230 + Math.floor(rng() * 60);
    this.#build([Math.round(-dir.x * half), Math.round(-dir.y * half), Math.round(dir.x * half), Math.round(dir.y * half)]);
  }

  // Lays one road, [x0, y0, x1, y1, …], as a segment per piece. An end that
  // lands partway along another road splits it there. Returns the new lots.
  #build(flat) {
    const pts = [];
    for (let i = 0; i + 1 < flat.length; i += 2) pts.push(new Point(flat[i], flat[i + 1]));
    const last = pts.length - 1;
    const nodes = pts.map((p, i) => (i === 0 || i === last ? this.#node(p) : this.#newPoint(p)));
    const before = this.allLots.length;
    for (let i = 1; i <= last; i++) this.#attach(new Segment(nodes[i - 1], nodes[i]), i === 1 ? NODE_MARGIN : BEND_MARGIN, i === last ? NODE_MARGIN : BEND_MARGIN);
    this.roads.push(flat.slice());
    return this.allLots.slice(before).filter((l) => !l.gone);
  }

  #node(p) {
    const node = this.graph.containsPoint(p) || this.#newPoint(p);
    if (!this.degree(node)) {
      const seg = this.graph.segments.find((s) => s.distanceToPoint(node) < 1.5);
      if (seg) this.#split(seg, node);
    }
    return node;
  }

  // Makes `p` a junction partway along `seg`. The first half keeps the
  // segment's place (lots refer to segments by index) and the second goes last.
  #split(seg, p) {
    const g = this.graph, i = g.segments.indexOf(seg), at = seg.projectPoint(p).offset;
    g.segments[i] = Object.assign(new Segment(seg.p1, p), { lanes: seg.lanes });
    g.segments.push(Object.assign(new Segment(p, seg.p2), { lanes: seg.lanes }));
    g.changed();
    for (const lot of this.allLots) if (lot.segIndex === i && seg.projectPoint(lot.center).offset > at) lot.segIndex = g.segments.length - 1;
  }

  #attach(seg, startMargin = NODE_MARGIN, endMargin = NODE_MARGIN) {
    this.graph.addSegment(seg);
    const rect = roadRect(seg);
    this.roadRects.push(rect);
    // A road cut through town paves over the (empty) lots in its way.
    const paved = this.#lotsIn(rect);
    for (const lot of paved) lot.gone = true;
    if (paved.length) this.lots = this.allLots.filter((l) => !l.gone);
    this.#lotsFor(seg, this.graph.segments.length - 1, startMargin, endMargin);
  }

  // The lots a road through `pts` would pave over.
  lotsInWay(pts) {
    const found = new Set();
    for (let i = 1; i < pts.length; i++) {
      for (const lot of this.#lotsIn(rectAround(pts[i - 1], pts[i], ROAD_W / 2 + LOT_GAP / 2))) found.add(lot);
    }
    return [...found];
  }

  #lotsIn(rect) {
    return this.lots.filter((lot) => boundsOverlap(lot.poly.bounds, rect.bounds) && (lot.poly.intersectsPoly(rect) || rect.containsPoint(lot.center)));
  }

  degree(p) {
    return this.graph.getSegmentsWithPoint(p).length;
  }

  // Roads built less roads removed (never below 1: prices count from there).
  get roadCount() {
    let n = 0;
    for (const r of this.roads) n += r.rm ? -1 : r.up ? 0 : 1;
    return Math.max(1, n);
  }

  incidentDirs(p) {
    return this.graph.getSegmentsWithPoint(p).map((s) => normalize(subtract(s.p1 === p ? s.p2 : s.p1, p)));
  }

  // Lays out a road from a to b, bending through `bend` if given, and checks
  // it can be built. `a` must be on a road (a junction, or partway along one);
  // `b` may be on a road or out on open ground. The returned plan has the
  // road's points, whether it's `ok` (else a `reason`), how long it is, how
  // much of it is tunnel and bridge, and the lots it would open.
  planRoad(a, b, bend = null) {
    a = new Point(Math.round(a.x), Math.round(a.y));
    b = new Point(Math.round(b.x), Math.round(b.y));
    const plan = { pts: [a, b], ok: false, reason: null, length: distance(a, b), tunnel: 0, bridge: 0, curved: false, lots: [], paved: 0 };
    const fail = (reason) => ((plan.reason = reason), plan);
    const A = this.#end(a), B = this.#end(b);
    if (!A) return fail("Start it on one of your roads");
    if (A.full || B?.full) return fail("That junction already has 4 roads");
    if (A.nearEnd || B?.nearEnd) return fail("Too close to a junction – join right at it");
    if (B && A.touches.some((s) => B.touches.includes(s))) return fail("Those are already joined");
    if (!B && !this.terrain.buildable(b.x, b.y)) return fail("It can't end in water or on a mountain");

    if (bend) {
      const pts = this.#curve(a, b, bend);
      if (!pts) return fail("That bend is too tight");
      plan.pts = pts;
      plan.curved = pts.length > 2;
    }
    const pts = plan.pts, n = pts.length;
    plan.length = 0;
    for (let i = 1; i < n; i++) {
      plan.length += distance(pts[i - 1], pts[i]);
      plan.tunnel += this.terrain.tunnelLength(pts[i - 1], pts[i]);
      plan.bridge += this.terrain.bridgeLength(pts[i - 1], pts[i]);
    }
    plan.tunnel = Math.round(plan.tunnel);
    plan.bridge = Math.round(plan.bridge);
    if (plan.length < MIN_ROAD) return fail("Too short – make it longer");
    if (plan.tunnel > TUNNEL_MAX) return fail("Tunnel too long – at most " + TUNNEL_MAX.toLocaleString());
    if (plan.bridge > BRIDGE_MAX) return fail("Bridge too long – at most " + BRIDGE_MAX.toLocaleString());
    if (plan.length - plan.tunnel - plan.bridge > MAX_LAND) return fail("Too long – at most " + MAX_LAND.toLocaleString() + " over land");

    const out = normalize(subtract(pts[1], a)), back = normalize(subtract(pts[n - 2], b));
    if (A.dirs.some((d) => dot(d, out) > 0.5) || B?.dirs.some((d) => dot(d, back) > 0.5)) return fail("Too sharp an angle with the road it meets");

    // Roads may meet where this one starts and ends, but never cross, and
    // stay clear of each other elsewhere.
    const near = new Set([...A.touches, ...(B ? B.touches : [])]);
    const atEnd = (x) => distance(x, a) < 2 || (B && distance(x, b) < 2);
    for (let i = 1; i < n; i++) {
      const piece = new Segment(pts[i - 1], pts[i]);
      for (const s of this.graph.segments) {
        const x = getIntersection(piece.p1, piece.p2, s.p1, s.p2);
        if (x && !(near.has(s) && atEnd(x))) return fail("Roads can't cross – end it on the other road to join them");
        if (!near.has(s) && segmentDistance(piece, s) < ROAD_GAP) return fail("Too close to another road");
      }
    }

    // It may pave over empty lots, never over buildings.
    const way = this.lotsInWay(pts);
    if (way.some((l) => l.kind || l.building > 0)) return fail("A building is in the way");
    plan.paved = way.length;
    plan.ok = true;
    plan.lots = this.previewLots(pts);
    return plan;
  }

  // What a road end at p meets: a junction or road end (`node`), a point
  // partway along a road (`seg`), or null for open ground. `dirs` are the ways
  // the roads there already go, `touches` the segments it joins.
  #end(p) {
    const node = this.graph.containsPoint(p);
    if (node && this.degree(node)) {
      const touches = this.graph.getSegmentsWithPoint(node);
      return { node, touches, dirs: this.incidentDirs(node), full: touches.length >= 4 };
    }
    const seg = this.graph.segments.find((s) => s.distanceToPoint(p) < 1.5);
    if (!seg) return null;
    const d = seg.directionVector();
    return { seg, touches: [seg], dirs: [d, scale(d, -1)], nearEnd: Math.min(distance(seg.p1, p), distance(seg.p2, p)) < SPLIT_MARGIN };
  }

  // A curve from a to b through `bend` (at its middle), as whole-unit points
  // with no bend sharper than BEND_COS. Null if it can't be done.
  #curve(a, b, bend) {
    const c = new Point(2 * bend.x - (a.x + b.x) / 2, 2 * bend.y - (a.y + b.y) / 2);
    for (let n = 2; n <= 12; n++) {
      const pts = [a];
      for (let i = 1; i < n; i++) {
        const t = i / n, u = 1 - t;
        pts.push(new Point(Math.round(u * u * a.x + 2 * u * t * c.x + t * t * b.x), Math.round(u * u * a.y + 2 * u * t * c.y + t * t * b.y)));
      }
      pts.push(b);
      let ok = true;
      for (let i = 1; i < n && ok; i++) {
        if (distance(pts[i - 1], pts[i]) < 60) return null;
        ok = dot(normalize(subtract(pts[i], pts[i - 1])), normalize(subtract(pts[i + 1], pts[i]))) >= BEND_COS;
      }
      if (ok) return pts;
    }
    return null;
  }

  // The lots a road through `pts` would open, without keeping the road.
  previewLots(pts) {
    const g = this.graph;
    const before = {
      segments: g.segments.slice(), points: g.points.length, version: g.version, rects: this.roadRects.length,
      lots: this.allLots.length, live: this.lots.slice(), roads: this.roads.length, segIndex: this.allLots.map((l) => l.segIndex),
    };
    const lots = this.#build(pts.flatMap((p) => [p.x, p.y])).map((l) => l.poly);
    g.segments.length = 0;
    g.segments.push(...before.segments);
    g.points.length = before.points;
    g.version = before.version;
    this.roadRects.length = before.rects;
    this.allLots.length = before.lots;
    before.segIndex.forEach((s, i) => (this.allLots[i].segIndex = s));
    for (const lot of before.live) lot.gone = false;
    this.lots = before.live;
    this.roads.length = before.roads;
    return lots;
  }

  // Builds a road through `pts` (from planRoad). Returns the new lots.
  addRoad(pts) {
    return this.#build(pts.flatMap((p) => [p.x, p.y]));
  }

  // ---- removing roads ---------------------------------------------------------
  // A stretch is the road between two junctions (or dead ends): the segment
  // nearest `p` within `reach`, plus the ones it runs on into through bends.
  // `pts` runs from one end to the other. Null if there's no road there.
  stretchAt(p, reach = 1.5) {
    let seg = null, bestD = reach;
    for (const s of this.graph.segments) {
      const d = s.distanceToPoint(p);
      if (d < bestD) [seg, bestD] = [s, d];
    }
    if (!seg) return null;
    const segs = [seg];
    const along = (node, from) => {
      const out = [node];
      while (this.degree(node) === 2) {
        const next = this.graph.getSegmentsWithPoint(node).find((s) => s !== from);
        if (segs.includes(next)) break; // all the way round a loop
        segs.push(next);
        node = next.p1 === node ? next.p2 : next.p1;
        from = next;
        out.push(node);
      }
      return out;
    };
    const back = along(seg.p1, seg), ahead = along(seg.p2, seg);
    return { segs, pts: [...back.reverse(), ...ahead] };
  }

  // The lots along a stretch.
  lotsOn(stretch) {
    const idx = new Set(stretch.segs.map((s) => this.graph.segments.indexOf(s)));
    return this.lots.filter((l) => idx.has(l.segIndex));
  }

  // Why a stretch can't be removed, or null if it can: something has to be
  // left, and every road still joined up.
  removeProblem(stretch) {
    const left = this.graph.segments.filter((s) => !stretch.segs.includes(s));
    if (!left.length) return "That's your only road";
    const next = new Map();
    for (const s of left) {
      for (const [a, b] of [[s.p1, s.p2], [s.p2, s.p1]]) {
        if (!next.has(a)) next.set(a, []);
        next.get(a).push(b);
      }
    }
    const seen = new Set([left[0].p1]), todo = [left[0].p1];
    while (todo.length) {
      for (const q of next.get(todo.pop())) if (!seen.has(q)) seen.add(q), todo.push(q);
    }
    return seen.size < next.size ? "Removing it would cut off part of town" : null;
  }

  // Removes a stretch (see stretchAt) and its lots, which must be empty by
  // now. Lots along the roads it left can then fill the gap it leaves.
  removeRoad(stretch) {
    const mid = average(stretch.segs[0].p1, stretch.segs[0].p2);
    this.#remove(stretch, { rm: [mid.x, mid.y] });
  }

  #remove(stretch, entry) {
    this.roads.push(entry);
    if (!stretch) return;
    const g = this.graph, kept = [], index = new Map();
    g.segments.forEach((s, i) => {
      if (stretch.segs.includes(s)) return;
      index.set(i, kept.length);
      kept.push(s);
    });
    for (const lot of this.allLots) {
      const i = index.get(lot.segIndex);
      if (i === undefined) [lot.gone, lot.segIndex] = [true, -1];
      else lot.segIndex = i;
    }
    g.segments.length = 0;
    g.segments.push(...kept);
    for (const p of stretch.pts) {
      const i = g.points.indexOf(p);
      if (i >= 0 && !this.degree(p)) g.points.splice(i, 1);
    }
    g.changed();
    this.lots = this.allLots.filter((l) => !l.gone);
    this.roadRects = g.segments.map(roadRect);
    const near = new Set([stretch.pts[0], stretch.pts[stretch.pts.length - 1]].flatMap((p) => g.getSegmentsWithPoint(p)));
    for (const s of near) this.#lotsFor(s, g.segments.indexOf(s), NODE_MARGIN, NODE_MARGIN);
  }

  // ---- avenues -------------------------------------------------------------------
  // The lots an avenue along a stretch would pave over (usually none: only
  // ones tucked into the inside of a bend).
  lotsInWidening(stretch) {
    const found = new Set();
    for (const s of stretch.segs) for (const lot of this.#lotsIn(roadRect({ p1: s.p1, p2: s.p2, lanes: 2 }))) found.add(lot);
    return [...found];
  }

  // Widens a stretch into an avenue. Lots in the way must be empty by now.
  widenRoad(stretch) {
    const mid = average(stretch.segs[0].p1, stretch.segs[0].p2);
    this.#widen(stretch, { up: [mid.x, mid.y] });
  }

  #widen(stretch, entry) {
    this.roads.push(entry);
    if (!stretch) return;
    for (const lot of this.lotsInWidening(stretch)) lot.gone = true;
    for (const s of stretch.segs) s.lanes = 2;
    this.lots = this.allLots.filter((l) => !l.gone);
    this.roadRects = this.graph.segments.map(roadRect);
    this.graph.changed();
  }

  #newPoint(p) {
    const point = new Point(p.x, p.y);
    this.graph.addPoint(point);
    return point;
  }

  #lotsFor(seg, index, startMargin, endMargin) {
    const rng = createRNG(hashInts(this.seed, 31, index));
    const a = seg.p1;
    const len = distance(seg.p1, seg.p2);
    const d = normalize(subtract(seg.p2, seg.p1));
    const n = perpendicular(d);
    const offset = ROAD_W / 2 + LOT_GAP + LOT_DEPTH / 2;
    const hd = LOT_DEPTH / 2;

    for (const side of [1, -1]) {
      let t = startMargin;
      while (true) {
        let L = 105 + rng() * 60;
        if (t + L > len - endMargin) {
          L = len - endMargin - t;
          if (L < 90) break;
        }
        const q1 = add(add(a, scale(d, t)), scale(n, side * offset));
        const q2 = add(q1, scale(d, L));
        const poly = new Polygon([
          add(q1, scale(n, -hd)), add(q1, scale(n, hd)),
          add(q2, scale(n, hd)), add(q2, scale(n, -hd)),
        ]);
        if (this.#lotFits(poly)) {
          const lot = new Lot(this.allLots.length, poly, index);
          this.allLots.push(lot);
          this.lots.push(lot);
        }
        t += L + LOT_GAP;
      }
    }
  }

  #lotFits(poly) {
    if (!this.terrain.lotFits(poly)) return false;
    const center = average(poly.points[0], poly.points[2]);
    for (const rect of this.roadRects) {
      if (!boundsOverlap(rect.bounds, poly.bounds)) continue;
      if (rect.intersectsPoly(poly) || rect.containsPoint(center)) return false;
    }
    for (const p of this.graph.points) {
      if (poly.boundsDistance(p) < ROAD_W / 2 + LOT_GAP && poly.distanceToPoint(p) < ROAD_W / 2 + LOT_GAP / 2) return false;
    }
    for (const lot of this.lots) {
      if (!boundsOverlap(lot.poly.bounds, poly.bounds, LOT_GAP)) continue;
      if (lot.poly.intersectsPoly(poly) || lot.poly.containsPoint(center) || poly.containsPoint(lot.center)) return false;
      if (lot.poly.distanceToPoly(poly) < LOT_GAP * 0.5) return false;
    }
    return true;
  }

  bounds() {
    const b = boundsOf(this.graph.points.length ? this.graph.points : [new Point(0, 0)]);
    const pad = ROAD_W / 2 + LOT_GAP + LOT_DEPTH;
    return { minX: b.minX - pad, minY: b.minY - pad, maxX: b.maxX + pad, maxY: b.maxY + pad };
  }
}
