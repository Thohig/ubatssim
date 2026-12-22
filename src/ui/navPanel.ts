/**
 * The navigation panel: the chart (north up, centred on the boat) and the
 * passive sonar (a waterfall of bearings over time). Opened with Karta / K
 * and Sonar / H. Drawn on a 2D canvas at ~10 Hz while open; its size is kept
 * by a ResizeObserver (never read during the update).
 *
 *  Chart: depth shading sampled from the sea bed the physics uses (so what
 *  the chart shows is what the boat can hit), the track, the buoy, the
 *  lighthouses, sonar bearing lines, vessels in sight from a raised
 *  periscope or the bridge, radar echoes (green crosses) and the last
 *  ping's echoes (rings). "Radar" in the head turns the radar on and off.
 *  Ahead of the boat: where it is in 1, 2 and 3 minutes (with the turn and
 *  the current, forecast.ts), the ordered course (dashed) and the distance
 *  a stop takes (a red bar). A tap or a drag on the chart orders the course
 *  to that point; let go outside the chart, or Esc, orders nothing.
 *  Sonar: bearing relative to the bow across, time downwards (newest at
 *  the top), brighter for a stronger signal; the contacts and the boat's
 *  own noise below. "Ping" in the head sends
 *  one ping with the active sonar.
 *
 * The pure helpers (`chartScales`, `depthColor`, `chartPoint`) are tested.
 */
import type { BoatView } from '../control/boatView';
import type { Lighthouse } from '../control/areas';
import { strength } from '../control/sonar';
import { cavitationSpeed } from '../sim/acoustics';
import { AREAS, type AreaId } from '../sim/config/areas';
import { heightFunction, seabedDepth } from '../sim/terrain';
import { getLang, shown, tr } from '../i18n/lang';
import { areaCourses } from '../control/courses';
import { h } from './dom';
import { FORECAST, forecastTrack, stoppingDistance } from './forecast';
import { bindDrag } from './helm/drag';

export type NavMode = 'chart' | 'sonar';

export interface NavContext {
  ctrl: BoatView;
  waypoint: [number, number] | null;
  /** The course the boat is on (its gates are numbered on the chart). */
  course?: { id: string; gate: number } | null;
  lighthouses: readonly Lighthouse[];
  /** The other submarines the player can see (in the shared world), and whether a bot steers each. */
  others?: readonly { name: string; bot: boolean; position: readonly [number, number, number] }[];
}

/** An other submarine's label on the chart: its name and who steers it. */
export function otherSubLabel(o: { name: string; bot: boolean }): string {
  return `${o.name} (${o.bot ? tr`bot` : tr`spelare`})`;
}

/** Half the chart's width [m] at each zoom step. */
export const chartScales = [750, 2000, 5000, 12000] as const;

/** Chart colour for a sea bed depth [m] (negative = land). */
export function depthColor(depth: number): string {
  if (depth < 0) return '#6b6450';
  if (depth < 10) return '#7fb7c9';
  if (depth < 30) return '#4f8fae';
  if (depth < 60) return '#356f92';
  if (depth < 120) return '#245677';
  if (depth < 250) return '#183f5c';
  return '#0f2c44';
}

/** Canvas point [px] for a position [north, east] on a chart centred on `centre`, `half` metres to the edge. */
export function chartPoint(p: [number, number], centre: [number, number], half: number, w: number, hgt: number): [number, number] {
  const s = Math.min(w, hgt) / 2 / half;
  return [w / 2 + (p[1] - centre[1]) * s, hgt / 2 - (p[0] - centre[0]) * s];
}

const DEG = Math.PI / 180;

/** A label's box on the chart [px]: left, top (of the text), width, height. */
export type LabelBox = { x: number; y: number; w: number; h: number };

/**
 * Where a label of size w × h wanted at (x, y) (its baseline) goes so that it does not overlap one already
 * placed: moved down a row at a time, at most a few rows. Adds its box to `placed` and returns the baseline y.
 * Sonar bearings and ships close together wrote on top of each other ("S1skebåten Maja").
 */
export function placeLabel(placed: LabelBox[], x: number, y: number, w: number, h = 12): number {
  let top = y - h + 2;
  for (let i = 0; i < 6 && placed.some((p) => x < p.x + p.w && p.x < x + w && top < p.y + p.h && p.y < top + h); i++) top += h;
  placed.push({ x, y: top, w, h });
  return top + h - 2;
}
const KN = 1852 / 3600;
/**
 * Samples across the depth shading (each direction). 216 instead of 72: a cell was ~50 m at the smallest scale and
 * the skerries were blocks (from the Swift port, milestone 11).
 */
export const CHART_GRID = 216;

/**
 * The sea bed depths [m] (negative = land) in a grid `grid` × `grid` over a square of side `span` [m] centred on
 * (north, east), row by row from the north and column by column from the west, at the cells' middles.
 *
 * Read from the area's height function, of which the physics' 4 m grid (`areaGround`) is built: the colours
 * differ only where a depth is within a fraction of a metre of a boundary, and a large chart would otherwise
 * fill thousands of the grid's cells.
 */
export function chartDepths(area: AreaId, north: number, east: number, span: number, grid: number, rows: [number, number] = [0, grid], out: Float64Array = new Float64Array(grid * grid)): Float64Array {
  const h = area === 'westCoast' ? null : heightFunction(AREAS[area].terrain);
  const depth = h ? (n: number, e: number) => -h(n, e) : seabedDepth;
  for (let i = rows[0]; i < Math.min(grid, rows[1]); i++) {
    const n = north + span / 2 - ((i + 0.5) / grid) * span;
    for (let j = 0; j < grid; j++) out[i * grid + j] = depth(n, east - span / 2 + ((j + 0.5) / grid) * span);
  }
  return out;
}

/**
 * Rows of the shading sampled per drawn frame while a new one is made (`chartDepths` takes ~0.1–0.2 ms a row on a
 * laptop, several times that on a phone); the old shading is drawn meanwhile. The whole grid at once was a jolt of
 * 10–40 ms every time the boat had moved a tenth of the view.
 */
export const CHART_ROWS_PER_FRAME = 12;

/** `depthColor` as RGB bytes, for filling ImageData. */
function depthRgb(depth: number): [number, number, number] {
  const c = depthColor(depth);
  return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
}

/** The shading as a small canvas, one pixel per sample (the chart scales it up smoothed). */
function shadingCanvas(depths: ArrayLike<number>): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = CHART_GRID;
  off.height = CHART_GRID;
  const og = off.getContext('2d');
  if (og) {
    const img = og.createImageData(CHART_GRID, CHART_GRID);
    for (let k = 0; k < depths.length; k++) {
      const [r, g, b] = depthRgb(depths[k]!);
      img.data[4 * k] = r;
      img.data[4 * k + 1] = g;
      img.data[4 * k + 2] = b;
      img.data[4 * k + 3] = 255;
    }
    og.putImageData(img, 0, 0);
  }
  return off;
}
/** Vessels are seen from the periscope or the bridge within this range [m]. */
const SIGHT = 8000;

export interface NavPanel {
  readonly mode: NavMode | null;
  toggle(mode: NavMode): void;
  close(): void;
  /** Call ~10 times a second; draws only while open. */
  update(ctx: NavContext): void;
}

/** What the buttons in the head do: one ping, and the radar on or off. */
export interface NavActions {
  ping(): void;
  radar(): void;
  /** A tap on the chart: the course to that point [°]. */
  course(heading: number): void;
}

/** A tap this near the boat [px] gives no course. */
const TOO_NEAR = 14;

/** The course [°, whole] from the middle of a chart of w × h px to a point on it (fractions), or null too near the boat. */
export function chartCourse(fx: number, fy: number, w: number, hgt: number): number | null {
  const e = (fx - 0.5) * w;
  const n = (0.5 - fy) * hgt;
  if (Math.hypot(e, n) < TOO_NEAR) return null;
  return Math.round(((Math.atan2(e, n) * 180) / Math.PI + 360) % 360) % 360;
}

/** Seconds a ping's echoes stay on the chart. */
const ECHO_LIFE = 60;

export function createNavPanel(root: HTMLElement, actions?: NavActions): NavPanel {
  let mode: NavMode | null = null;
  let zoom = 1;
  let size = { w: 0, h: 0 };
  let track: [number, number][] = [];
  let trackCtrl: BoatView | null = null;
  let shading: { key: string; area: AreaId; half: number; cn: number; ce: number; span: number; canvas: HTMLCanvasElement } | null = null;
  /** A shading being sampled, a few rows per frame (`CHART_ROWS_PER_FRAME`). */
  let pendingShading: { key: string; area: AreaId; cn: number; ce: number; span: number; row: number; depths: Float64Array } | null = null;

  const tab = (m: NavMode, label: string) => {
    const b = h('button', { type: 'button', class: 'helm-tab', role: 'tab', 'data-nav': m }, label);
    b.addEventListener('click', () => set(m));
    return b;
  };
  const tabs = { chart: tab('chart', tr`Sjökort`), sonar: tab('sonar', tr`Sonar`) };
  const zoomOut = h('button', { type: 'button', class: 'helm-tab', title: tr`Visa större område`, 'aria-label': tr`Zooma ut` }, '−');
  const zoomIn = h('button', { type: 'button', class: 'helm-tab', title: tr`Visa mindre område`, 'aria-label': tr`Zooma in` }, '+');
  zoomOut.addEventListener('click', () => (zoom = Math.min(chartScales.length - 1, zoom + 1)));
  zoomIn.addEventListener('click', () => (zoom = Math.max(0, zoom - 1)));
  const zoomBox = h('span', { class: 'nav-zoom' }, zoomOut, zoomIn);
  const pingBtn = h('button', { type: 'button', class: 'helm-tab nav-action', title: tr`En ping med den aktiva sonaren (A). Ger avståndet till kontakterna.` }, tr`Ping`);
  pingBtn.addEventListener('click', () => actions?.ping());
  const radarBtn = h('button', { type: 'button', class: 'helm-tab nav-action', title: tr`Radarn: sänd eller tyst (X). Hissar radarmasten.` }, tr`Radar`);
  radarBtn.addEventListener('click', () => actions?.radar());
  const close = h('button', { type: 'button', class: 'helm-panel-close', 'aria-label': tr`Stäng` }, '✕');
  close.addEventListener('click', () => set(null));
  const canvas = h('canvas', { class: 'nav-canvas' });
  const info = h('div', { class: 'nav-info' });
  // A tap or a drag on the chart: the course there. Not while the player has the rudder in hand, as the
  // compass band is away then: a tap must not give the rudder back to the crew unseen.
  let coursePreview: number | null = null;
  let canSteer = false;
  bindDrag(
    canvas,
    (fx, fy) => chartCourse(fx, fy, size.w, size.h),
    (v) => (coursePreview = v),
    (heading) => actions?.course(heading),
    { along: 'both', enabled: () => mode === 'chart' && !!actions && canSteer },
  );
  root.replaceChildren(h('div', { class: 'helm-panel-head' }, h('div', { class: 'helm-tabs', role: 'tablist' }, tabs.chart, tabs.sonar), radarBtn, pingBtn, zoomBox, close), canvas, info);
  root.hidden = true;
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver((e) => {
      const r = e[0]?.contentRect;
      if (r) size = { w: r.width, h: r.height };
    }).observe(canvas);
  }

  function set(m: NavMode | null): void {
    mode = m;
    root.hidden = m === null;
    root.dataset.mode = m ?? '';
    tabs.chart.classList.toggle('on', m === 'chart');
    tabs.sonar.classList.toggle('on', m === 'sonar');
    zoomBox.hidden = m !== 'chart';
    radarBtn.hidden = m !== 'chart' || !actions;
    pingBtn.hidden = m !== 'sonar' || !actions;
    document.body.classList.toggle('nav-open', m !== null);
  }

  /** Lines of text; a [class, text] pair is styled. */
  const setInfo = (lines: (string | [string, string])[]) => {
    const key = JSON.stringify(lines);
    if (info.dataset.key === key) return;
    info.dataset.key = key;
    info.replaceChildren(
      ...lines.map((l) => {
        if (typeof l === 'string') return h('div', null, l);
        return h('div', { class: l[0] }, l[1]);
      }),
    );
  };
  function context2d(): CanvasRenderingContext2D | null {
    let g: CanvasRenderingContext2D | null;
    try {
      g = canvas.getContext('2d');
    } catch {
      return null;
    }
    if (!g || size.w === 0 || size.h === 0) return null;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(size.w * dpr);
    const hh = Math.round(size.h * dpr);
    if (canvas.width !== w || canvas.height !== hh) {
      canvas.width = w;
      canvas.height = hh;
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size.w, size.h);
    return g;
  }

  function drawChart(ctx: NavContext): void {
    const c = ctx.ctrl;
    const sim = c.sim;
    const pos: [number, number] = [sim.y[0]!, sim.y[1]!];
    const half = chartScales[zoom]!;
    const g = context2d();
    const { w, h: H } = size;
    if (g) {
      // Depth shading, sampled again when the boat has moved a tenth of the view or the scale changed.
      const step = half / 10;
      const cn = Math.round(pos[0] / step) * step;
      const ce = Math.round(pos[1] / step) * step;
      const key = `${c.sim.areaId} ${half} ${cn} ${ce}`;
      const span = half * 2.4; // a margin around the view
      if (shading?.key !== key && pendingShading?.key !== key) {
        pendingShading = { key, area: sim.areaId, cn, ce, span, row: 0, depths: new Float64Array(CHART_GRID * CHART_GRID) };
      }
      const job = pendingShading;
      if (job) {
        // The first shading (or a new scale) at once, later ones a few rows per frame.
        const rows = shading && shading.half === half && shading.area === job.area ? CHART_ROWS_PER_FRAME : CHART_GRID;
        chartDepths(job.area, job.cn, job.ce, job.span, CHART_GRID, [job.row, job.row + rows], job.depths);
        job.row += rows;
        if (job.row >= CHART_GRID) {
          pendingShading = null;
          shading = { key: job.key, area: job.area, half, cn: job.cn, ce: job.ce, span: job.span, canvas: shadingCanvas(job.depths) };
        }
      }
      if (shading) {
        const [x0, y0] = chartPoint([shading.cn + shading.span / 2, shading.ce - shading.span / 2], pos, half, w, H);
        const [x1, y1] = chartPoint([shading.cn - shading.span / 2, shading.ce + shading.span / 2], pos, half, w, H);
        g.imageSmoothingEnabled = true;
        g.drawImage(shading.canvas, x0, y0, x1 - x0, y1 - y0);
      }

      const pt = (p: [number, number]) => chartPoint(p, pos, half, w, H);
      // Track.
      if (track.length > 1) {
        g.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        g.lineWidth = 1.5;
        g.beginPath();
        track.forEach((p, i) => {
          const [x, y] = pt(p);
          if (i === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        });
        g.stroke();
      }
      // Sonar bearings: lines from the boat towards each contact.
      const [bx, by] = pt(pos);
      g.lineWidth = 1;
      g.font = '11px system-ui, sans-serif';
      const labels: LabelBox[] = [];
      for (const k of c.sonar.contacts) {
        const a = k.bearing * DEG;
        const len = Math.hypot(w, H);
        const ex = bx + Math.sin(a) * len;
        const ey = by - Math.cos(a) * len;
        g.strokeStyle = k.classified === 'örlogsfartyg' ? 'rgba(255, 107, 107, 0.8)' : k.bio && k.classified ? 'rgba(120, 210, 190, 0.6)' : 'rgba(255, 179, 71, 0.7)';
        g.setLineDash([4, 4]);
        g.beginPath();
        g.moveTo(bx, by);
        g.lineTo(ex, ey);
        g.stroke();
        g.setLineDash([]);
        const lx = bx + Math.sin(a) * Math.min(w, H) * 0.42;
        const ly = by - Math.cos(a) * Math.min(w, H) * 0.42;
        g.fillStyle = '#ffd08a';
        g.fillText(k.label, lx + 3, placeLabel(labels, lx + 3, ly - 3, g.measureText(k.label).width));
      }
      // Radar echoes: green crosses.
      g.strokeStyle = '#6be3a1';
      g.lineWidth = 2;
      for (const e of c.radar.echoes) {
        const a = e.bearing * DEG;
        const [x, y] = pt([pos[0] + e.range * Math.cos(a), pos[1] + e.range * Math.sin(a)]);
        g.beginPath();
        g.moveTo(x - 5, y);
        g.lineTo(x + 5, y);
        g.moveTo(x, y - 5);
        g.lineTo(x, y + 5);
        g.stroke();
      }
      g.lineWidth = 1;
      // The last ping's echoes: rings where they came from, fading.
      const age = sim.t - c.sonar.lastPing;
      if (age < ECHO_LIFE) {
        g.strokeStyle = `rgba(95, 211, 255, ${1 - age / ECHO_LIFE})`;
        for (const e of c.sonar.echoes) {
          const a = e.bearing * DEG;
          const [x, y] = pt([pos[0] + e.range * Math.cos(a), pos[1] + e.range * Math.sin(a)]);
          g.beginPath();
          g.arc(x, y, 7, 0, 2 * Math.PI);
          g.stroke();
          if (e.label) {
            g.fillStyle = '#5fd3ff';
            g.fillText(e.label, x + 9, y + 4);
          }
        }
      }
      // Lighthouses.
      for (const l of ctx.lighthouses) {
        const [x, y] = pt(l.position);
        g.fillStyle = l.color === 'red' ? '#ff6b6b' : l.color === 'green' ? '#6be3a1' : '#ffffff';
        g.beginPath();
        g.arc(x, y, 3.5, 0, 2 * Math.PI);
        g.fill();
      }
      // Vessels in sight from a raised periscope or the bridge.
      const t = sim.telemetry();
      const lookout = c.bridgeManned || (t.periscope > 0.99 && t.periscopeHeadDepth < 0);
      if (lookout) {
        for (const k of c.world.contacts(c.sim)) {
          if (k.range > SIGHT) continue;
          const [x, y] = pt([k.vessel.state.north, k.vessel.state.east]);
          g.fillStyle = '#ffd08a';
          g.fillRect(x - 3, y - 3, 6, 6);
          const name = shown(k.vessel.def.name);
          g.fillText(name, x + 5, placeLabel(labels, x + 5, y - 4, g.measureText(name).width));
        }
      }
      // The other submarines in sight, with who steers them.
      for (const o of ctx.others ?? []) {
        const [x, y] = pt([o.position[0], o.position[1]]);
        const label = otherSubLabel(o);
        g.fillStyle = o.bot ? '#c9b8ff' : '#8affc1';
        g.beginPath();
        g.arc(x, y, 4, 0, 2 * Math.PI);
        g.fill();
        g.fillText(label, x + 6, placeLabel(labels, x + 6, y - 4, g.measureText(label).width));
      }
      // The courses' gates: rings, the course's name at its first gate, and the gates of the course the boat is on numbered.
      for (const c of areaCourses(ctx.ctrl.sim.areaId)) {
        const on = ctx.course?.id === c.id;
        g.strokeStyle = g.fillStyle = on ? '#ffd166' : 'rgba(255, 209, 102, 0.55)';
        g.lineWidth = on ? 1.5 : 1;
        c.gates.forEach((gate, i) => {
          const [x, y] = pt(gate.at);
          if (x < -20 || x > w + 20 || y < -20 || y > H + 20) return;
          g.beginPath();
          g.arc(x, y, on && i === ctx.course!.gate ? 6 : 3.5, 0, 2 * Math.PI);
          g.stroke();
          const label = i === 0 ? shown(c.title) : on ? String(i + 1) : '';
          if (label) g.fillText(label, x + 6, placeLabel(labels, x + 6, y - 4, g.measureText(label).width));
        });
      }
      // The buoy, or an arrow at the edge towards it.
      if (ctx.waypoint) {
        let [x, y] = pt(ctx.waypoint);
        const m = 10;
        if (x < m || x > w - m || y < m || y > H - m) {
          const a = Math.atan2(x - w / 2, -(y - H / 2));
          const r = Math.min(w, H) / 2 - m;
          x = w / 2 + Math.sin(a) * r;
          y = H / 2 - Math.cos(a) * r;
          g.fillStyle = '#ffd166';
          g.beginPath();
          g.moveTo(x + Math.sin(a) * 8, y - Math.cos(a) * 8);
          g.lineTo(x + Math.sin(a + 2.4) * 7, y - Math.cos(a + 2.4) * 7);
          g.lineTo(x + Math.sin(a - 2.4) * 7, y - Math.cos(a - 2.4) * 7);
          g.closePath();
          g.fill();
        }
        g.fillStyle = '#ffd166';
        g.strokeStyle = '#000';
        g.beginPath();
        g.arc(x, y, 5, 0, 2 * Math.PI);
        g.fill();
        g.stroke();
      }
      // The ordered course (dashed), and the one under the finger with its figure.
      const hd = t.heading;
      const ray = (course: number, len: number, color: string, from = 12): [number, number] => {
        const a = course * DEG;
        g.strokeStyle = color;
        g.lineWidth = 1.5;
        g.setLineDash([6, 4]);
        g.beginPath();
        g.moveTo(bx + Math.sin(a) * from, by - Math.cos(a) * from);
        g.lineTo(bx + Math.sin(a) * len, by - Math.cos(a) * len);
        g.stroke();
        g.setLineDash([]);
        return [bx + Math.sin(a) * len, by - Math.cos(a) * len];
      };
      canSteer = c.ap.heading;
      const ordered = c.ap.heading ? (c.ascent.headingGoal() ?? c.setpoints.heading) : null;
      const reach = Math.min(w, H) * 0.36;
      if (coursePreview !== null) {
        const [x, y] = ray(coursePreview, reach, '#ffd166');
        g.fillStyle = '#ffd166';
        g.fillText(`${String(coursePreview).padStart(3, '0')}°`, x + 4, y - 4);
      } else if (ordered !== null && (Math.abs(t.u) > 0.3 || Math.abs(((ordered - hd / DEG + 540) % 360) - 180) > 2)) ray(ordered, reach, 'rgba(95, 211, 255, 0.55)');
      // Where the boat is in 1, 2 and 3 minutes, unless it hardly moves on this scale.
      const crew = c.crewSpeed();
      const goalKnots = crew ? crew.knots : c.ap.speed ? c.setpoints.speed : null;
      const ahead = forecastTrack({
        at: pos,
        heading: hd,
        course: ordered,
        turnRate: t.r,
        speed: t.u,
        goalSpeed: goalKnots === null ? null : goalKnots * KN,
        current: [t.current[0], t.current[1]],
        depth: t.depth,
      });
      const [ex, ey] = pt(ahead[ahead.length - 1]!.at);
      if (Math.hypot(ex - bx, ey - by) > 10) {
        g.strokeStyle = g.fillStyle = '#8fe3ff';
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(bx, by);
        for (const p of ahead) g.lineTo(...pt(p.at));
        g.stroke();
        for (const p of ahead) {
          if (!(FORECAST.marks as readonly number[]).includes(p.t)) continue;
          const [x, y] = pt(p.at);
          g.beginPath();
          g.arc(x, y, 3, 0, 2 * Math.PI);
          g.fill();
          if (Math.hypot(ex - bx, ey - by) > 40) g.fillText(String(p.t / 60), x + 6, y + 4);
        }
      }
      // The distance a stop takes: a bar across the heading.
      const stopPx = (stoppingDistance(t.u / KN) * Math.min(w, H)) / 2 / half;
      if (stopPx > 8) {
        const sx = bx + Math.sin(hd) * stopPx;
        const sy = by - Math.cos(hd) * stopPx;
        g.strokeStyle = '#ff6b6b';
        g.lineWidth = 2.5;
        g.beginPath();
        g.moveTo(sx - Math.cos(hd) * 7, sy - Math.sin(hd) * 7);
        g.lineTo(sx + Math.cos(hd) * 7, sy + Math.sin(hd) * 7);
        g.stroke();
      }
      g.lineWidth = 1;
      // The boat: a triangle along the heading.
      g.fillStyle = '#5fd3ff';
      g.beginPath();
      g.moveTo(bx + Math.sin(hd) * 9, by - Math.cos(hd) * 9);
      g.lineTo(bx + Math.sin(hd + 2.5) * 6, by - Math.cos(hd + 2.5) * 6);
      g.lineTo(bx + Math.sin(hd - 2.5) * 6, by - Math.cos(hd - 2.5) * 6);
      g.closePath();
      g.fill();
      // North and the scale.
      g.fillStyle = '#ffffff';
      g.font = 'bold 12px system-ui, sans-serif';
      g.fillText('N ↑', 8, 16);
      const bar = half / 2;
      const px = (Math.min(w, H) / 2 / half) * bar;
      g.fillRect(8, H - 12, px, 2);
      g.font = '11px system-ui, sans-serif';
      g.fillText(bar >= 1000 ? `${bar / 1000} km` : `${bar} m`, 8, H - 16);
    }
    const t = sim.telemetry();
    const stop = Math.round(stoppingDistance(t.u / KN) / 10) * 10;
    const lines: (string | [string, string])[] = [tr`Djup under kölen ${Math.max(0, t.leastUnderKeel).toFixed(0)} m · botten ${Math.max(0, t.seabedDepth).toFixed(0)} m`];
    if (ctx.waypoint) {
      const dn = ctx.waypoint[0] - pos[0];
      const de = ctx.waypoint[1] - pos[1];
      lines.push(tr`Bojen: ${Math.round(Math.hypot(dn, de))} m, bäring ${String(Math.round(((Math.atan2(de, dn) / DEG) + 360) % 360) % 360).padStart(3, '0')}°`);
    }
    // Whole sentences: a lone "uppe" stands for something else in the crew's lines.
    const silent = t.radar > 0.99 ? (t.radarHeadDepth < 0 ? tr`Radarn tyst, masten uppe.` : tr`Radarn tyst, masten uppe, under vattnet.`) : t.radar > 0.01 ? tr`Radarn tyst, masten rör sig.` : tr`Radarn tyst, masten nere.`;
    lines.push(c.radar.active ? tr`Radarn sänder (${c.radar.echoes.length} ekon).` : silent);
    if (stop > 0) lines.push(tr`Stoppsträcka ${stop} m (rött). Blått: läget om 1, 2 och 3 minuter.`);
    if (c.ap.heading) lines.push(tr`Tryck på kortet för att ge kursen dit.`);
    lines.push(tr`Streckat: bäringar från sonaren. Rutor: fartyg i sikte. Kryss: radarekon. Ringar: ekon från pingen.`);
    setInfo(lines);
  }

  function drawSonar(ctx: NavContext): void {
    const c = ctx.ctrl;
    const s = c.sonar;
    const g = context2d();
    const { w, h: H } = size;
    if (g) {
      const top = 16;
      g.fillStyle = '#04121b';
      g.fillRect(0, top, w, H - top);
      const x = (rel: number) => ((rel + 180) / 360) * w;
      // The bow and the beams.
      g.strokeStyle = 'rgba(127, 163, 179, 0.35)';
      g.fillStyle = '#7fa3b3';
      g.font = '10px system-ui, sans-serif';
      g.textAlign = 'center';
      for (const [rel, label] of [[-180, ''], [-90, tr`BB`], [0, tr`För`], [90, tr`SB`], [180, '']] as const) {
        g.beginPath();
        g.moveTo(x(rel), top);
        g.lineTo(x(rel), H);
        g.stroke();
        if (label) g.fillText(label, x(rel), 11);
      }
      // The waterfall: newest at the top, one row per second.
      const rows = s.history.length;
      const rowH = Math.max(1, (H - top) / 180);
      for (let i = 0; i < rows; i++) {
        const sample = s.history[rows - 1 - i]!;
        const y = top + i * rowH;
        for (const m of sample.marks) {
          const a = Math.min(1, 0.25 + m.excess / 40);
          g.fillStyle = `rgba(107, 227, 161, ${a})`;
          g.fillRect(x(m.relative) - 2, y, 4, Math.ceil(rowH));
        }
      }
      // Labels at the newest bearing of each contact.
      const heading = c.sim.kinematics().heading / DEG;
      g.fillStyle = '#ffd08a';
      // Contacts close in bearing get their labels on rows below each other, not on top of each other.
      const placed: { x: number; row: number; half: number }[] = [];
      const labels = s.contacts
        .map((k) => ({ label: k.label, x: x(((((k.bearing - heading + 180) % 360) + 360) % 360) - 180), half: g.measureText(k.label).width / 2 + 2 }))
        .sort((a, b) => a.x - b.x);
      for (const l of labels) {
        let row = 0;
        while (placed.some((p) => p.row === row && Math.abs(p.x - l.x) < p.half + l.half)) row++;
        placed.push({ x: l.x, row, half: l.half });
        g.fillText(l.label, l.x, top + 12 + row * 12);
      }
      g.textAlign = 'left';
    }
    const t = c.sim.telemetry();
    const kn = Math.abs(t.u) / KN;
    const loud = s.ownLevel > 135 ? tr`hög` : s.ownLevel > 120 ? tr`medel` : tr`låg`;
    const reasons = [
      kn > cavitationSpeed(t.depth) ? tr`kavitation` : '',
      t.dieselRunning ? tr`dieslarna` : '',
      t.snorkel > 0.99 && t.snorkelHeadDepth < 0 ? tr`snorkeln syns` : '',
      t.periscope > 0.99 && t.periscopeHeadDepth < 0 ? tr`periskopet syns` : '',
    ].filter(Boolean);
    const lines: (string | [string, string])[] = [];
    lines.push(`${tr`Egen ljudnivå:`} ${loud}${reasons.length ? ` (${reasons.join(', ')})` : ''}`);
    if (s.contacts.length === 0) lines.push(tr`Inga kontakter.`);
    for (const k of s.contacts) {
      const text = `${k.label} · ${String(Math.round(k.bearing) % 360).padStart(3, '0')}° · ${shown(strength(k.excess))}${k.classified ? (k.bio ? tr` · biologisk, ${k.classified}` : k.blades ? tr` · ${k.classified}, ${k.blades} blad, ${k.rpm} rpm` : tr` · ${k.classified}, ingen propeller`) : tr` · klassas …`}`;
      lines.push(text);
    }
    const age = c.sim.t - s.lastPing;
    if (age < ECHO_LIFE) {
      const echoes = s.echoes.map((e) => `${e.label ?? (e.what ? tr`eko (${e.what})` : tr`eko`)} ${String(Math.round(e.bearing) % 360).padStart(3, '0')}° ${getLang() === 'sv' ? (e.range / 1000).toFixed(1).replace('.', ',') : (e.range / 1000).toFixed(1)} km`);
      lines.push(['nav-warn', `${tr`Ping för ${Math.round(age)} s sedan:`} ${echoes.length ? echoes.join(', ') : tr`inget eko`}.`]);
    }
    const wait = s.pingWait();
    lines.push(wait > 0 ? tr`Pingen är klar om ${Math.ceil(wait)} s.` : tr`Ping (A) ger avstånd till kontakterna.`);
    setInfo(lines);
  }

  return {
    get mode() {
      return mode;
    },
    toggle(m: NavMode) {
      set(mode === m ? null : m);
    },
    close() {
      set(null);
    },
    update(ctx: NavContext) {
      // The track is kept while the panel is closed too.
      const sim = ctx.ctrl.sim;
      if (trackCtrl !== ctx.ctrl) {
        trackCtrl = ctx.ctrl;
        track = [];
        shading = null;
        pendingShading = null;
      }
      const p: [number, number] = [sim.y[0]!, sim.y[1]!];
      const last = track[track.length - 1];
      if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 25) {
        track.push(p);
        if (track.length > 3000) track.shift();
      }
      const on = ctx.ctrl.radar.transmitting;
      if (radarBtn.classList.contains('on') !== on) {
        radarBtn.classList.toggle('on', on);
        radarBtn.textContent = on ? tr`Radar sänder` : tr`Radar`;
      }
      if (mode === 'chart') drawChart(ctx);
      else if (mode === 'sonar') drawSonar(ctx);
    },
  };
}
