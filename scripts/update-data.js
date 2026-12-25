// Downloads bathroom locations for the Philippines from OpenStreetMap and writes
// data/index.json plus one small file per area in data/cells/. GitHub runs this once a week, so the app itself never
// has to call a map server for its list.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { cellName } from '../logic.js';
import { convert } from './convert.js';

// Free servers whose rules allow apps to use them, freshest map first. They are often busy, so the
// script tries them in turn, a few rounds, with a break in between.
const SERVERS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const ROUNDS = 5;
const BREAK = 60_000; // milliseconds
const FEWEST_EXPECTED = 5000; // fewer than this means the download went wrong

const QUERY = `
[out:json][timeout:180][maxsize:1073741824];
area["ISO3166-1"="PH"]["boundary"="administrative"]->.country;
(
  nwr["amenity"="toilets"](area.country);
  nwr["toilets"="yes"](area.country);
  nwr["toilets:access"](area.country);
  nwr["shop"="mall"](area.country);
  nwr["amenity"="fuel"](area.country);
  nwr["railway"="station"](area.country);
  nwr["amenity"="bus_station"](area.country);
);
out center tags;`;

async function download(server) {
  const response = await fetch(server, {
    method: 'POST',
    headers: { 'User-Agent': 'Nasaan-Ang-CR weekly data update' },
    body: new URLSearchParams({ data: QUERY }),
    signal: AbortSignal.timeout(200_000),
  });
  if (!response.ok) throw new Error(`answered ${response.status}`);
  const { elements, remark } = await response.json();
  if (remark) throw new Error(`stopped early: ${remark}`);
  if (elements.length < FEWEST_EXPECTED) throw new Error(`sent only ${elements.length} places`);
  return elements;
}

async function downloadFromAny() {
  for (let round = 1; round <= ROUNDS; round += 1) {
    for (const server of SERVERS) {
      try {
        return await download(server);
      } catch (error) {
        console.log(`Round ${round}: ${new URL(server).host} ${error.message}`);
      }
    }
    if (round < ROUNDS) await new Promise((resolve) => setTimeout(resolve, BREAK));
  }
  throw new Error('No map server could send the list, so the old one was kept');
}

const elements = await downloadFromAny();
const places = convert(elements);
const cells = {};
for (const place of places) (cells[cellName(place.lat, place.lon)] ??= []).push(place);

const data = new URL('../data/', import.meta.url);
await rm(new URL('cells/', data), { recursive: true, force: true });
await mkdir(new URL('cells/', data), { recursive: true });
for (const [name, list] of Object.entries(cells)) {
  const lines = list.map((place) => JSON.stringify(place)).join(',\n');
  await writeFile(new URL(`cells/${name}.json`, data), `[\n${lines}\n]\n`);
}
const updated = new Date().toISOString().slice(0, 10);
const index = { updated, cells: Object.keys(cells).sort() };
await writeFile(new URL('index.json', data), `${JSON.stringify(index)}\n`);

const sure = places.filter((place) => place.sure).length;
console.log(
  `Saved ${places.length} places in ${index.cells.length} files: ` +
    `${sure} known CRs, ${places.length - sure} likely ones`,
);
