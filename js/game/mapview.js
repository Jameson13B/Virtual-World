// ---------------------------------------------------------------------------
// The flat map: what the 3D look turns into when you zoom out past its
// farthest view. Terrain, roads, and lots colored by zone, so the whole town
// and the land around it fit on one screen. Tap anywhere to fly back in.
// ---------------------------------------------------------------------------
"use strict";

const MAP_COLORS = { res: "#22c55e", apt: "#0f766e", com: "#3b82f6", office: "#6366f1", ind: "#f59e0b", special: "#d946ef", svc: "#ef4444" };
const MAP_VEHICLES = { fire: "#dc2626", police: "#2563eb", collector: "#facc15" };
const MAP_COVERAGE = { fire: "239,68,68", police: "59,130,246" };
// Terrain is painted into square tiles of MAP_TILE_PX pixels, each at the
// detail that fits the zoom (world units per pixel); phones keep at most
// MAP_MAX_TILES of them.
const MAP_TILE_PX = 192;
const MAP_TILE_UPP = [8, 16, 32, 64];
const MAP_MAX_TILES = 120;

// Text and emoji stay upright when the map is rotated: draws `text` at world
// (x, y), shifted `dy` pixels-in-world straight up the screen.
function uprightText(ctx, text, x, y, dy = 0, stroke = false) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-(ctx.viewAngle || 0));
  if (stroke) ctx.strokeText(text, 0, dy);
  ctx.fillText(text, 0, dy);
  ctx.restore();
}

class MapView {
  constructor(city) {
    this.city = city;
    this.tiles = new Map();
  }

  // ---- terrain ----
  #tile(lod, tx, ty, deadline) {
    const key = lod + ":" + tx + "," + ty;
    let tile = this.tiles.get(key);
    if (tile) {
      this.tiles.delete(key); // most recently used goes last
    } else {
      if (performance.now() > deadline) return null;
      // One pixel of padding on every side keeps tile edges seamless when smoothed.
      const upp = MAP_TILE_UPP[lod], size = MAP_TILE_PX * upp;
      tile = document.createElement("canvas");
      tile.width = tile.height = MAP_TILE_PX + 2;
      const tctx = tile.getContext("2d");
      const image = tctx.createImageData(MAP_TILE_PX + 2, MAP_TILE_PX + 2);
      paintTerrain(this.city.terrain, image, tx * size - upp, ty * size - upp, upp, 3);
      tctx.putImageData(image, 0, 0);
      if (this.tiles.size >= MAP_MAX_TILES) this.tiles.delete(this.tiles.keys().next().value);
    }
    this.tiles.set(key, tile);
    return tile;
  }

  // Paints new tiles for at most ~8 ms a frame; until the sharp ones are
  // ready, the next coarser ones stand in for them.
  #drawTerrain(ctx, view, z) {
    const deadline = performance.now() + 8;
    let lod = MAP_TILE_UPP.findIndex((upp) => upp >= z);
    if (lod < 0) lod = MAP_TILE_UPP.length - 1;
    const tilesIn = (lod) => {
      const size = MAP_TILE_PX * MAP_TILE_UPP[lod], out = [];
      for (let tx = Math.floor(view.minX / size); tx * size <= view.maxX; tx++) {
        for (let ty = Math.floor(view.minY / size); ty * size <= view.maxY; ty++) out.push({ lod, tx, ty, size });
      }
      return out;
    };
    const paint = (list) => {
      for (const t of list) {
        const tile = this.#tile(t.lod, t.tx, t.ty, deadline);
        // drawn one screen pixel bigger so no hairline gaps show between tiles
        if (tile) ctx.drawImage(tile, 1, 1, MAP_TILE_PX, MAP_TILE_PX, t.tx * t.size, t.ty * t.size, t.size + z, t.size + z);
      }
    };
    const sharp = tilesIn(lod);
    if (lod + 1 < MAP_TILE_UPP.length && sharp.some((t) => !this.tiles.has(lod + ":" + t.tx + "," + t.ty))) paint(tilesIn(lod + 1));
    paint(sharp);
  }

  // `coverage`: "fire" or "police" to circle each of those stations' reach.
  draw(ctx, viewport, { selected = null, cars = [], coverage = null } = {}) {
    const city = this.city, z = viewport.zoom;
    viewport.reset(city.terrain.flat ? "#3f8f3a" : "#1c5c96");
    const view = viewport.getVisibleBounds();
    if (!city.terrain.flat) this.#drawTerrain(ctx, view, z);

    // Lots: built ones in their zone's color, empty ones pale.
    for (const lot of city.lots) {
      const pts = lot.poly.points;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
      ctx.globalAlpha = lot.kind && lot.building <= 0 ? 1 : 0.45;
      ctx.fillStyle = MAP_COLORS[lot.line] || MAP_COLORS[lot.kind] || "#e5e7eb";
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    if (MAP_COVERAGE[coverage]) {
      const rgb = MAP_COVERAGE[coverage];
      for (const lot of city.lots) {
        if (lot.kind !== "svc" || lot.special !== coverage) continue;
        ctx.beginPath();
        ctx.arc(lot.center.x, lot.center.y, City.reach(lot), 0, Math.PI * 2);
        ctx.fillStyle = "rgba(" + rgb + ",0.18)";
        ctx.fill();
        ctx.lineWidth = 2.5 * z;
        ctx.strokeStyle = "rgba(" + rgb + ",0.9)";
        ctx.stroke();
      }
    }

    // Roads, at least a few pixels wide however far out; the one being built dashed.
    const roads = city.layout.graph.segments;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#f8fafc";
    for (const avenues of [false, true]) {
      ctx.beginPath();
      for (const s of roads) {
        if ((s.lanes === 2) !== avenues) continue;
        ctx.moveTo(s.p1.x, s.p1.y);
        ctx.lineTo(s.p2.x, s.p2.y);
      }
      ctx.lineWidth = Math.max((avenues ? AVENUE_W : ROAD_W) * 0.6, (avenues ? 4.5 : 3) * z);
      ctx.stroke();
    }
    const job = city.roadJob;
    if (job) {
      ctx.beginPath();
      ctx.moveTo(job.pts[0].x, job.pts[0].y);
      for (const p of job.pts.slice(1)) ctx.lineTo(p.x, p.y);
      ctx.setLineDash([8 * z, 6 * z]);
      ctx.strokeStyle = "rgba(248,250,252,0.7)";
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (selected && selected.poly) {
      const pts = selected.poly.points;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
      ctx.lineWidth = 3 * z;
      ctx.strokeStyle = "#fff";
      ctx.stroke();
    }

    // Cars as dots; fire trucks, police and the collector bigger and in color.
    for (const car of cars) {
      if (car.parked) continue;
      const kind = car instanceof Responder ? car.kind : car instanceof CollectorTruck ? "collector" : null;
      ctx.beginPath();
      ctx.arc(car.x, car.y, (kind ? 5 : 1.6) * z, 0, Math.PI * 2);
      ctx.fillStyle = kind ? MAP_VEHICLES[kind] : "#1e293b";
      ctx.fill();
      if (kind) {
        ctx.lineWidth = 1.5 * z;
        ctx.strokeStyle = "#fff";
        ctx.stroke();
      }
    }

    // Emergencies stand out from across the map.
    ctx.font = 20 * z + "px serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const lot of city.lots) {
      if (lot.incident) uprightText(ctx, SERVICES[lot.incident.type]?.incident || "⚠️", lot.center.x, lot.center.y);
    }
  }
}
