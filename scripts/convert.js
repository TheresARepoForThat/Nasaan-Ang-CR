// Turns raw OpenStreetMap elements into the short list the app loads.
// Tested in tests/convert.test.js.
import { distance } from '../logic.js';

const KIND_NAMES = {
  toilets: 'Public CR',
  mall: 'Mall',
  fuel: 'Gas station',
  station: 'Train station',
  terminal: 'Terminal',
};
const NO_ENTRY = new Set(['private', 'no', 'employees', 'residents', 'students']);
const SAME_SPOT = 40; // meters: a mapped CR this close to a "probably" place replaces it
const SAME_STATION = 200; // meters: one station is often mapped several times
const NEARBY = 150; // meters: used to name a CR that has no name of its own
const GRID = 0.01; // degrees, about 1 km: must stay above every distance here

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

const point = (place) => [place.lat, place.lon];

// Sorts places into small squares, so finding neighbors stays fast for a whole country.
function neighborhood(places = []) {
  const squares = new Map();
  const index = (degrees) => Math.floor(degrees / GRID);
  const add = (place) => {
    const key = `${index(place.lat)}_${index(place.lon)}`;
    if (!squares.has(key)) squares.set(key, []);
    squares.get(key).push(place);
  };
  const near = (place, meters) => {
    const found = [];
    for (const y of [-1, 0, 1]) {
      for (const x of [-1, 0, 1]) {
        const key = `${index(place.lat) + y}_${index(place.lon) + x}`;
        for (const other of squares.get(key) || []) {
          const away = distance(point(place), point(other));
          if (other !== place && away < meters) found.push({ other, away });
        }
      }
    }
    return found.sort((a, b) => a.away - b.away).map(({ other }) => other);
  };
  places.forEach(add);
  return { add, near };
}

export function convert(elements) {
  const all = elements.map(toPlace).filter(Boolean);
  const sure = neighborhood(all.filter((place) => place.sure));
  const named = neighborhood(all.filter((place) => place.name && place.kind !== 'toilets'));
  const stations = neighborhood();

  const kept = [];
  for (const place of all) {
    const covered = !place.sure && sure.near(place, SAME_SPOT).length > 0;
    const repeated =
      place.kind === 'station' &&
      stations.near(place, SAME_STATION).some((other) => other.name === place.name);
    if (covered || repeated) continue;
    kept.push(place);
    if (place.kind === 'station') stations.add(place);
  }

  for (const place of kept) {
    if (place.name) continue;
    const base = KIND_NAMES[place.kind] || 'CR';
    const [closest] = named.near(place, NEARBY);
    place.name = closest ? `${base} near ${closest.name}` : base;
  }
  return kept.sort((a, b) => a.id.localeCompare(b.id));
}
