// Turns raw OpenStreetMap elements into the short list the app loads.
// Tested in tests/convert.test.js.
import { distance } from '../logic.js';

const KIND_NAMES = {
  toilets: 'Public CR',
  mall: 'Mall',
  fuel: 'Gas station',
  station: 'Train station',
  terminal: 'Bus terminal',
};
const NO_ENTRY = new Set(['private', 'no', 'employees', 'residents', 'students']);
const SAME_SPOT = 40; // meters: a mapped CR this close to a "probably" place replaces it
const SAME_STATION = 200; // meters: one station is often mapped several times
const NEARBY = 150; // meters: used to name a CR that has no name of its own

function kindOf(tags) {
  if (tags.amenity === 'toilets') return 'toilets';
  if (tags.shop === 'mall') return 'mall';
  if (tags.amenity === 'fuel') return 'fuel';
  if (tags.railway === 'station') return 'station';
  if (tags.amenity === 'bus_station') return 'terminal';
  return 'other';
}

const yesNo = (value) => (value === 'yes' ? true : value === 'no' ? false : undefined);

function toPlace(element) {
  const tags = element.tags || {};
  const lat = element.lat ?? element.center?.lat;
  const lon = element.lon ?? element.center?.lon;
  if (lat === undefined || lon === undefined) return null;

  const kind = kindOf(tags);
  const access = kind === 'toilets' ? tags.access : tags['toilets:access'];
  if (NO_ENTRY.has(access) || tags.toilets === 'no') return null;

  const sure = kind === 'toilets' || tags.toilets === 'yes' || Boolean(tags['toilets:access']);
  if (!sure && kind === 'other') return null;

  // "fee" on a mall or station is not about its CR, so only trust it on a CR.
  const fee = kind === 'toilets' ? tags.fee : tags['toilets:fee'];
  const paid = yesNo(fee);
  return {
    id: `${element.type[0]}${element.id}`,
    lat: Number(lat.toFixed(5)),
    lon: Number(lon.toFixed(5)),
    name: tags['name:en'] || tags.name || tags.brand,
    kind,
    sure,
    free: paid === undefined ? undefined : !paid,
    price: kind === 'toilets' ? tags.charge : tags['toilets:charge'],
    hours: tags.opening_hours,
    wheelchair: yesNo(kind === 'toilets' ? tags.wheelchair : tags['toilets:wheelchair']),
    bidet: yesNo(tags['toilets:bidet'] ?? tags.bidet),
    customers: access === 'customers' || undefined,
  };
}

export function convert(elements) {
  const all = elements.map(toPlace).filter(Boolean);
  const point = (place) => [place.lat, place.lon];
  const sure = all.filter((place) => place.sure);
  const named = all.filter((place) => place.name && place.kind !== 'toilets');

  const kept = [];
  for (const place of all) {
    const covered =
      !place.sure && sure.some((other) => distance(point(place), point(other)) < SAME_SPOT);
    const repeated =
      place.kind === 'station' &&
      kept.some(
        (other) =>
          other.kind === 'station' &&
          other.name === place.name &&
          distance(point(place), point(other)) < SAME_STATION,
      );
    if (!covered && !repeated) kept.push(place);
  }

  for (const place of kept) {
    if (place.name) continue;
    const base = KIND_NAMES[place.kind] || 'CR';
    const near = named
      .filter((other) => other !== place)
      .map((other) => ({ name: other.name, meters: distance(point(place), point(other)) }))
      .sort((a, b) => a.meters - b.meters)[0];
    place.name = near && near.meters < NEARBY ? `${base} near ${near.name}` : base;
  }
  return kept.sort((a, b) => a.id.localeCompare(b.id));
}
