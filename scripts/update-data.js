// Downloads bathroom locations for Metro Manila from OpenStreetMap and writes
// data/bathrooms.json. GitHub runs this once a week, so the app itself never
// has to call a map server for its list.
import { writeFile } from 'node:fs/promises';
import { convert } from './convert.js';

const SERVER = 'https://overpass.private.coffee/api/interpreter';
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

const response = await fetch(SERVER, {
  method: 'POST',
  headers: { 'User-Agent': 'Nearest-CR weekly data update' },
  body: new URLSearchParams({ data: QUERY }),
});
if (!response.ok) throw new Error(`The map server answered ${response.status}`);

const { elements, remark } = await response.json();
if (remark) throw new Error(`The map server stopped early: ${remark}`);

const places = convert(elements);
if (places.length < FEWEST_EXPECTED) {
  throw new Error(`Only ${places.length} places came back, so the old list was kept`);
}

const list = places.map((place) => `    ${JSON.stringify(place)}`).join(',\n');
const updated = new Date().toISOString().slice(0, 10);
await writeFile(
  new URL('../data/bathrooms.json', import.meta.url),
  `{\n  "updated": "${updated}",\n  "places": [\n${list}\n  ]\n}\n`,
);
const sure = places.filter((place) => place.sure).length;
console.log(`Saved ${places.length} places: ${sure} known CRs, ${places.length - sure} likely ones`);
