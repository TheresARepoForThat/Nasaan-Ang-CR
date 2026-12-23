import test from 'node:test';
import assert from 'node:assert/strict';
import { convert } from '../scripts/convert.js';

const node = (id, lat, lon, tags) => ({ type: 'node', id, lat, lon, tags });

test('known and likely CRs', () => {
  const [cr, fuel] = convert([
    node(1, 14.6, 121, { amenity: 'toilets', fee: 'yes', charge: '5 PHP' }),
    node(2, 14.7, 121, { amenity: 'fuel', name: 'Gas', fee: 'no' }),
  ]);
  assert.deepEqual([cr.sure, cr.free, cr.price, cr.name], [true, false, '5 PHP', 'Public CR']);
  assert.deepEqual([fuel.sure, fuel.free], [false, undefined]);
});

test('leaves out private CRs and places tagged as having none', () => {
  assert.deepEqual(
    convert([
      node(1, 14.6, 121, { amenity: 'toilets', access: 'private' }),
      node(2, 14.7, 121, { shop: 'mall', toilets: 'no' }),
    ]),
    [],
  );
});

test('a mapped CR replaces the likely one beside it and borrows its name', () => {
  const places = convert([
    node(1, 14.6, 121, { amenity: 'toilets' }),
    node(2, 14.6001, 121, { shop: 'mall', name: 'Big Mall' }),
  ]);
  assert.deepEqual(places.map((place) => place.name), ['Public CR near Big Mall']);
});

test('one station mapped twice is listed once', () => {
  const tags = { railway: 'station', name: 'Cubao' };
  assert.equal(convert([node(1, 14.6, 121, tags), node(2, 14.601, 121, tags)]).length, 1);
});

test('uses the center of buildings and skips shapes without one', () => {
  const tags = { amenity: 'toilets' };
  const places = convert([
    { type: 'way', id: 5, center: { lat: 14.6, lon: 121 }, tags },
    { type: 'way', id: 6, tags },
  ]);
  assert.deepEqual(places.map((place) => place.id), ['w5']);
});
