// Pure calculations: no page, no map, no network. Tested in tests/logic.test.js.

const EARTH_RADIUS = 6371000; // meters
const WALKING_SPEED = 75; // meters per minute
const DETOUR = 1.3; // streets are never a straight line
const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

const radians = (degrees) => (degrees * Math.PI) / 180;

/** Straight-line distance in meters between two [lat, lon] points. */
export function distance([lat1, lon1], [lat2, lon2]) {
  const a =
    Math.sin(radians(lat2 - lat1) / 2) ** 2 +
    Math.cos(radians(lat1)) *
      Math.cos(radians(lat2)) *
      Math.sin(radians(lon2 - lon1) / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.sqrt(a));
}

/**
 * The list is split into squares of half a degree (about 55 km), one file each,
 * so a phone only downloads the squares around it.
 */
const CELL = 0.5; // degrees
const cellIndex = (degrees) => Math.floor(degrees / CELL);
export const cellName = (lat, lon) => `${cellIndex(lat)}_${cellIndex(lon)}`;

/** The names of all squares within "reach" degrees of a point. */
export function cellsAround([lat, lon], reach) {
  const names = [];
  for (let y = cellIndex(lat - reach); y <= cellIndex(lat + reach); y += 1) {
    for (let x = cellIndex(lon - reach); x <= cellIndex(lon + reach); x += 1) {
      names.push(`${y}_${x}`);
    }
  }
  return names;
}

/** Compass direction from one point to another: 0 is north, 90 is east. */
export function bearing([lat1, lon1], [lat2, lon2]) {
  const turn = radians(lon2 - lon1);
  const y = Math.sin(turn) * Math.cos(radians(lat2));
  const x =
    Math.cos(radians(lat1)) * Math.sin(radians(lat2)) -
    Math.sin(radians(lat1)) * Math.cos(radians(lat2)) * Math.cos(turn);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Splits a distance into the number and unit to show. */
export function formatDistance(meters) {
  if (meters < 995) return { value: String(Math.max(10, Math.round(meters / 10) * 10)), unit: 'm' };
  const km = meters / 1000;
  return { value: km < 9.95 ? km.toFixed(1) : String(Math.round(km)), unit: 'km' };
}

export function walkingMinutes(meters) {
  return Math.max(1, Math.round((meters * DETOUR) / WALKING_SPEED));
}

/** The weekday (0 is Sunday) and minutes since midnight in Manila. */
export function manilaTime(date = new Date()) {
  const manila = new Date(date.getTime() + 8 * 60 * 60 * 1000); // UTC+8, no daylight saving
  return { day: manila.getUTCDay(), minutes: manila.getUTCHours() * 60 + manila.getUTCMinutes() };
}

function parseDays(text) {
  if (!text) return [0, 1, 2, 3, 4, 5, 6];
  const days = new Set();
  for (const part of text.split(',')) {
    const [from, to = from] = part.trim().split('-');
    let day = DAYS.indexOf(from);
    const last = DAYS.indexOf(to);
    if (day < 0 || last < 0) return null;
    while (day !== last) {
      days.add(day);
      day = (day + 1) % 7;
    }
    days.add(last);
  }
  return [...days];
}

/**
 * Reads the common forms of OpenStreetMap opening hours, such as
 * "24/7" or "Mo-Fr 08:00-17:00; Sa 08:00-12:00".
 * Returns one list of [start, end] minutes per weekday, or null when the text
 * uses anything it does not understand. Null means "unknown", never "closed".
 */
export function parseHours(text) {
  if (!text) return null;
  if (text.trim() === '24/7') return DAYS.map(() => [[0, 1440]]);
  const week = DAYS.map(() => []);
  for (const rule of text.split(';')) {
    if (!rule.trim()) continue;
    const match = rule.trim().match(/^([A-Z][A-Za-z,\- ]*?)?\s*((?:\d{1,2}:\d{2}-\d{1,2}:\d{2}(?:,\s*)?)+|off|closed)$/);
    if (!match) return null;
    const days = parseDays(match[1]);
    if (!days) return null;
    const spans = [];
    if (!/^(off|closed)$/.test(match[2])) {
      for (const span of match[2].split(',').filter((part) => part.trim())) {
        const [h1, m1, h2, m2] = span.match(/\d+/g).map(Number);
        const start = h1 * 60 + m1;
        let end = h2 * 60 + m2;
        if (end <= start) end += 1440; // closes after midnight
        spans.push([start, end]);
      }
    }
    for (const day of days) week[day] = spans;
  }
  return week;
}

/** { open, always, until } right now, or null when the hours are unknown. */
export function openStatus(text, date = new Date()) {
  const week = parseHours(text);
  if (!week) return null;
  if (week.every((spans) => spans.some(([start, end]) => start === 0 && end >= 1440))) {
    return { open: true, always: true };
  }
  const { day, minutes } = manilaTime(date);
  const spans = [
    ...week[day],
    ...week[(day + 6) % 7].map(([start, end]) => [start - 1440, end - 1440]),
  ];
  const now = spans.find(([start, end]) => minutes >= start && minutes < end);
  return now ? { open: true, always: false, until: now[1] % 1440 } : { open: false };
}

export function formatClock(minutes) {
  const hour = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const shown = hour % 12 || 12;
  return `${shown}${rest ? `:${String(rest).padStart(2, '0')}` : ''} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** What we know about a place once this person's own answers are added. */
export function withAnswers(place, answers = {}) {
  const merged = { ...place };
  if (answers.here === true) merged.sure = true;
  if (answers.here === false) merged.gone = true;
  for (const key of ['free', 'bidet', 'clean']) {
    if (typeof answers[key] === 'boolean') merged[key] = answers[key];
  }
  return merged;
}

const FILTERS = {
  free: (place) => place.free === true,
  open: (place, date) => openStatus(place.hours, date)?.open === true,
  wheelchair: (place) => place.wheelchair === true,
  bidet: (place) => place.bidet === true,
  sure: (place) => place.sure === true,
};

/**
 * How far a place feels. A wrong guess costs a second walk, so a guess counts
 * as 150 m plus 30% farther than it is, but never more than 500 m farther.
 */
function effort({ sure, meters }) {
  return sure ? meters : meters + Math.min(150 + meters * 0.3, 500);
}

/**
 * Best places first: the closest, except that a known CR beats a guess that is
 * only a little closer. Drops places that are closed now or reported gone.
 */
export function rank(places, from, filters = [], date = new Date()) {
  return places
    .filter((place) => !place.gone)
    .filter((place) => openStatus(place.hours, date)?.open !== false)
    .filter((place) => filters.every((name) => FILTERS[name](place, date)))
    .map((place) => ({ ...place, meters: distance(from, [place.lat, place.lon]) }))
    .sort((a, b) => effort(a) - effort(b));
}
