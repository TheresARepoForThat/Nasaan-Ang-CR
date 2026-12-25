// Downloads bathroom locations for Metro Manila from OpenStreetMap and writes
// data/bathrooms.json. GitHub runs this once a week, so the app itself never
// has to call a map server for its list.
import { writeFile } from 'node:fs/promises';
import { convert } from './convert.js';

// Free servers whose rules allow apps to use them. They are often busy, so the
// script tries them in turn, a few rounds, with a break in between.
const SERVERS = [
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];
const ROUNDS = 5;
const BREAK = 60_000; // milliseconds
const FEWEST_EXPECTED = 100; // fewer than this means the download went wrong

const QUERY = `
[out:json][timeout:180];
(
  area["ISO3166-2"="PH-00"];
  area["name"="Metro Manila"]["boundary"="administrative"];
)->.manila;
(
  nwr["amenity"="toilets"](area.manila);
  nwr["toilets"="yes"](area.manila);
  nwr["toilets:access"](area.manila);
  nwr["shop"="mall"](area.manila);
  nwr["amenity"="fuel"](area.manila);
  nwr["railway"="station"](area.manila);
  nwr["amenity"="bus_station"](area.manila);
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
const list = places.map((place) => `    ${JSON.stringify(place)}`).join(',\n');
const updated = new Date().toISOString().slice(0, 10);
await writeFile(
  new URL('../data/bathrooms.json', import.meta.url),
  `{\n  "updated": "${updated}",\n  "places": [\n${list}\n  ]\n}\n`,
);
const sure = places.filter((place) => place.sure).length;
console.log(`Saved ${places.length} places: ${sure} known CRs, ${places.length - sure} likely ones`);
