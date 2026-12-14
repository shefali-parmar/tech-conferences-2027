import './style.css';
import { geoGraticule10, geoNaturalEarth1, geoPath } from 'd3-geo';
import { select, type Selection } from 'd3-selection';
import { zoom, zoomIdentity, type ZoomTransform } from 'd3-zoom';
import { feature, mesh } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import worldData from 'world-atlas/countries-110m.json';
import rawConferences from './data/conferences.json';

// ---------- Data ----------

const TOPICS = ['AI', 'Cloud', 'Security', 'Web/JS', 'Dev tools', 'General'] as const;
type Topic = (typeof TOPICS)[number];

interface Conference {
  id: number;
  name: string;
  website: string;
  description: string;
  start: string;
  end: string;
  city: string;
  country: string;
  lat: number;
  lon: number;
  topic: Topic;
  source: string;
}

interface City {
  key: string;
  city: string;
  country: string;
  lat: number;
  lon: number;
  events: Conference[];
}

function isTopic(value: string): value is Topic {
  return (TOPICS as readonly string[]).includes(value);
}

const conferences: Conference[] = rawConferences
  .filter((c) => isTopic(c.topic))
  .map((c, id) => ({ ...c, id, topic: c.topic as Topic }))
  .sort((a, b) => a.start.localeCompare(b.start));

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

const toDate = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
const fmtDay = (d: Date): string =>
  d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** "Jan 6–9" or "Feb 28 – Mar 3" */
function formatRange(c: Conference): string {
  const s = toDate(c.start);
  const e = toDate(c.end);
  if (c.start === c.end) return fmtDay(s);
  if (s.getUTCMonth() === e.getUTCMonth()) return `${fmtDay(s)}–${e.getUTCDate()}`;
  return `${fmtDay(s)} – ${fmtDay(e)}`;
}

/** True if the event runs on any day in the given month (0–11). */
function inMonth(c: Conference, month: number): boolean {
  return toDate(c.start).getUTCMonth() <= month && month <= toDate(c.end).getUTCMonth();
}

// ---------- State ----------

const state = {
  query: '',
  month: -1,
  topics: new Set<Topic>(),
  cityKey: null as string | null,
  eventId: null as number | null,
};

function matches(): Conference[] {
  const q = state.query.trim().toLowerCase();
  return conferences.filter((c) => {
    if (state.topics.size > 0 && !state.topics.has(c.topic)) return false;
    if (state.month >= 0 && !inMonth(c, state.month)) return false;
    if (q && !`${c.name} ${c.city} ${c.country}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

function groupByCity(list: Conference[]): City[] {
  const map = new Map<string, City>();
  for (const c of list) {
    const key = `${c.city}|${c.country}`;
    let city = map.get(key);
    if (!city) {
      city = { key, city: c.city, country: c.country, lat: c.lat, lon: c.lon, events: [] };
      map.set(key, city);
    }
    city.events.push(c);
  }
  return [...map.values()];
}

// ---------- DOM helpers ----------

function $<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
}

/** Create an element; text always goes in via textContent. */
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className?: string, text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function link(href: string, label: string): HTMLAnchorElement {
  const a = el('a', undefined, label);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

const svgEl = $<HTMLElement>('map') as unknown as SVGSVGElement;
const mapWrap = svgEl.parentElement as HTMLElement;
const tip = $<HTMLDivElement>('tip');
const card = $<HTMLElement>('card');
const listEl = $<HTMLOListElement>('list');

// ---------- Map ----------

const world = worldData as unknown as Topology<{ countries: GeometryCollection }>;
const land = feature(world, world.objects.countries);
const borders = mesh(world, world.objects.countries, (a, b) => a !== b);
const graticule = geoGraticule10();

const projection = geoNaturalEarth1();
const path = geoPath(projection);

const svg = select(svgEl);
const worldG = svg.append('g');
const sphereP = worldG.append('path').attr('class', 'sphere');
const graticuleP = worldG.append('path').attr('class', 'graticule');
const landP = worldG.append('path').attr('class', 'land');
const bordersP = worldG.append('path').attr('class', 'borders');
const pinsG = svg.append('g');

let transform: ZoomTransform = zoomIdentity;
let width = 0;
let height = 0;
/** Smallest zoom: 1 on wide screens; on tall ones (phones), the world fills the height. */
let minK = 1;

/** The starting view: the whole map, scaled up to fill the box's height if needed. */
function homeTransform(): ZoomTransform {
  return zoomIdentity.translate(width / 2, height / 2).scale(minK).translate(-width / 2, -height / 2);
}

const zoomer = zoom<SVGSVGElement, unknown>()
  .scaleExtent([1, 14])
  .on('zoom', (event: { transform: ZoomTransform }) => {
    transform = event.transform;
    worldG.attr('transform', transform.toString());
    positionPins();
    hideTip();
  });
svg.call(zoomer).on('dblclick.zoom', null);

function layout(): void {
  const rect = svgEl.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;
  width = rect.width;
  height = rect.height;
  projection.fitExtent([[8, 8], [width - 8, height - 8]], { type: 'Sphere' });
  sphereP.attr('d', path({ type: 'Sphere' }) ?? '');
  graticuleP.attr('d', path(graticule) ?? '');
  landP.attr('d', path(land) ?? '');
  bordersP.attr('d', path(borders) ?? '');
  const [[, top], [, bottom]] = path.bounds({ type: 'Sphere' });
  minK = Math.max(1, (height - 16) / (bottom - top));
  zoomer
    .extent([[0, 0], [width, height]])
    .translateExtent([[0, 0], [width, height]])
    .scaleExtent([minK, 14 * minK]);
  if (transform.k < minK) svg.call(zoomer.transform, homeTransform());
  positionPins();
}

type PinSel = Selection<SVGGElement, City, SVGGElement, unknown>;
let pins: PinSel = pinsG.selectAll<SVGGElement, City>('g.pin');

function project(c: City): [number, number] {
  const p = projection([c.lon, c.lat]) ?? [0, 0];
  return transform.apply(p);
}

function positionPins(): void {
  pins.attr('transform', (d) => {
    const [x, y] = project(d);
    return `translate(${x},${y})`;
  });
}

function renderPins(cities: City[]): void {
  pins = pinsG
    .selectAll<SVGGElement, City>('g.pin')
    .data(cities, (d) => d.key)
    .join((enter) => {
      const g = enter.append('g').attr('class', 'pin').attr('tabindex', 0).attr('role', 'button');
      g.append('circle').attr('class', 'hit').attr('r', 22);
      g.append('circle').attr('class', 'dot');
      g.append('text').attr('class', 'count').attr('dy', '0.35em');
      return g;
    });

  pins
    .attr('aria-label', (d) => `${d.city}: ${d.events.length} conference${d.events.length > 1 ? 's' : ''}`)
    .classed('selected', (d) => d.key === state.cityKey)
    .on('click', (_e: MouseEvent, d) => selectCity(d.key, null, false))
    .on('keydown', (e: KeyboardEvent, d) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        selectCity(d.key, null, false);
      }
    })
    .on('pointerenter', (e: PointerEvent, d) => {
      if (e.pointerType === 'mouse') showTip(d);
    })
    .on('pointerleave', hideTip);
  pins.select<SVGCircleElement>('circle.dot').attr('r', (d) => (d.events.length > 1 ? 11 : 8));
  pins.select<SVGTextElement>('text.count').text((d) => (d.events.length > 1 ? String(d.events.length) : ''));

  // Keep the selected pin on top.
  pins.filter((d) => d.key === state.cityKey).raise();
  positionPins();
}

function showTip(c: City): void {
  const [x, y] = project(c);
  tip.textContent = `${c.city}, ${c.country} · ${c.events.length} conference${c.events.length > 1 ? 's' : ''}`;
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
  tip.hidden = false;
}
function hideTip(): void {
  tip.hidden = true;
}

function zoomToCity(c: City): void {
  const [px, py] = projection([c.lon, c.lat]) ?? [0, 0];
  const k = Math.max(transform.k, 4 * minK);
  const next = zoomIdentity.translate(width / 2, height / 2).scale(k).translate(-px, -py);
  svg.call(zoomer.transform, next);
}

$<HTMLButtonElement>('zoom-in').addEventListener('click', () => svg.call(zoomer.scaleBy, 1.6));
$<HTMLButtonElement>('zoom-out').addEventListener('click', () => svg.call(zoomer.scaleBy, 1 / 1.6));
$<HTMLButtonElement>('zoom-reset').addEventListener('click', () => svg.call(zoomer.transform, homeTransform()));

// ---------- Details card ----------

function renderCard(cities: City[]): void {
  const city = cities.find((c) => c.key === state.cityKey);
  if (!city) {
    card.hidden = true;
    return;
  }
  $('card-title').textContent = city.city;
  $('card-sub').textContent =
    `${city.country} · ${city.events.length} conference${city.events.length > 1 ? 's' : ''}`;

  const ul = $<HTMLUListElement>('card-list');
  ul.replaceChildren(
    ...city.events.map((c) => {
      const li = el('li', c.id === state.eventId ? 'current' : undefined);
      li.append(el('h3', undefined, c.name));
      const meta = el('p', 'meta', `${formatRange(c)}, 2027 `);
      meta.append(el('span', 'tag', c.topic));
      li.append(meta, el('p', 'desc', c.description));
      const links = el('div', 'links');
      if (c.website) links.append(link(c.website, 'Official site ↗'));
      links.append(link(c.source, 'Source ↗'));
      li.append(links);
      return li;
    }),
  );
  card.hidden = false;
}

function closeCard(): void {
  state.cityKey = null;
  state.eventId = null;
  render();
}
$<HTMLButtonElement>('card-close').addEventListener('click', closeCard);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !card.hidden) closeCard();
});

// ---------- List ----------

function renderList(list: Conference[]): void {
  listEl.replaceChildren(
    ...list.map((c) => {
      const li = el('li');
      const btn = el('button');
      btn.type = 'button';
      btn.setAttribute('aria-current', String(c.id === state.eventId));
      btn.append(el('span', 'when', formatRange(c)), el('span', 'name', c.name));
      const where = el('span', 'where', `${c.city}, ${c.country}`);
      where.append(el('span', 'tag', c.topic));
      btn.append(where);
      btn.addEventListener('click', () => selectCity(`${c.city}|${c.country}`, c.id, true));
      li.append(btn);
      return li;
    }),
  );
  const total = conferences.length;
  $('count').textContent = list.length === total
    ? `All ${total} conferences`
    : `Showing ${list.length} of ${total} conferences`;
  $('empty').hidden = list.length > 0;
}

// ---------- Filters ----------

const qInput = $<HTMLInputElement>('q');
const monthSel = $<HTMLSelectElement>('month');
const chipsEl = $<HTMLDivElement>('chips');

MONTHS.forEach((m, i) => {
  const opt = el('option', undefined, m);
  opt.value = String(i);
  monthSel.append(opt);
});

const allChip = el('button', 'chip', 'All topics');
allChip.type = 'button';
allChip.addEventListener('click', () => {
  state.topics.clear();
  render();
});
const topicChips = TOPICS.map((t) => {
  const b = el('button', 'chip', t);
  b.type = 'button';
  b.addEventListener('click', () => {
    if (state.topics.has(t)) state.topics.delete(t);
    else state.topics.add(t);
    render();
  });
  return b;
});
chipsEl.append(allChip, ...topicChips);

qInput.addEventListener('input', () => {
  state.query = qInput.value;
  render();
});
monthSel.addEventListener('change', () => {
  state.month = Number(monthSel.value);
  render();
});
$<HTMLButtonElement>('clear').addEventListener('click', () => {
  state.query = '';
  state.month = -1;
  state.topics.clear();
  qInput.value = '';
  monthSel.value = '-1';
  render();
});

function renderChips(): void {
  allChip.setAttribute('aria-pressed', String(state.topics.size === 0));
  topicChips.forEach((b, i) => b.setAttribute('aria-pressed', String(state.topics.has(TOPICS[i]))));
}

// ---------- Wiring ----------

function selectCity(key: string, eventId: number | null, zoomTo: boolean): void {
  state.cityKey = key;
  state.eventId = eventId;
  hideTip();
  const cities = render();
  const city = cities.find((c) => c.key === key);
  if (city && zoomTo) {
    zoomToCity(city);
    // On phones the map is above the list, so bring it into view.
    if (window.matchMedia('(max-width: 760px)').matches) {
      mapWrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
}

function render(): City[] {
  const list = matches();
  const cities = groupByCity(list);
  if (state.cityKey && !cities.some((c) => c.key === state.cityKey)) {
    state.cityKey = null;
    state.eventId = null;
  }
  renderChips();
  renderPins(cities);
  renderCard(cities);
  renderList(list);
  return cities;
}

new ResizeObserver(() => layout()).observe(svgEl);
render();
layout();
