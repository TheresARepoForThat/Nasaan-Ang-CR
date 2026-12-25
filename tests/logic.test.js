import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bearing, cellName, cellsAround, distance, formatClock, formatDistance, openStatus, parseHours, rank, withAnswers,
} from '../logic.js';

// 2026-12-23 is a Wednesday. Manila is UTC+8.
const manila = (time, day = 23) => new Date(`2026-12-${day}T${time}:00+08:00`);

test('distance and direction', () => {
  assert.ok(Math.abs(distance([14.6, 121], [14.61, 121]) - 1112) < 2);
  assert.equal(Math.round(bearing([14.6, 121], [14.7, 121])), 0);
  assert.equal(Math.round(bearing([14.6, 121], [14.6, 121.01])), 90);
  assert.equal(Math.round(bearing([14.6, 121], [14.5, 121])), 180);
});

test('distances read well', () => {
  assert.deepEqual(formatDistance(3), { value: '10', unit: 'm' });
  assert.deepEqual(formatDistance(184), { value: '180', unit: 'm' });
  assert.deepEqual(formatDistance(996), { value: '1.0', unit: 'km' });
  assert.deepEqual(formatDistance(12400), { value: '12', unit: 'km' });
});

test('opening hours', () => {
  assert.equal(openStatus('24/7').always, true);
  assert.deepEqual(openStatus('Mo-Su 05:00-22:00', manila('21:59')), { open: true, always: false, until: 1320 });
  assert.equal(openStatus('Mo-Su 05:00-22:00', manila('22:00')).open, false);
  assert.equal(openStatus('08:00-17:00', manila('09:00')).open, true);
  assert.equal(openStatus('Mo-Fr 08:00-17:00; Sa 08:00-12:00', manila('13:00', 26)).open, false);
  assert.equal(openStatus('Mo-Fr 08:00-17:00; We off', manila('09:00')).open, false);
  assert.equal(openStatus('Fr-Mo 08:00-17:00', manila('09:00')).open, false);
});

test('hours past midnight carry into the next day', () => {
  assert.equal(openStatus('Tu 18:00-02:00', manila('01:30')).open, true);
  assert.equal(openStatus('Tu 18:00-02:00', manila('02:30')).open, false);
});

test('hours it cannot read are unknown, not closed', () => {
  for (const text of [undefined, '', 'sunrise-sunset', 'PH off', 'by appointment', 'Mo-Xx 08:00-09:00']) {
    assert.equal(parseHours(text), null, String(text));
    assert.equal(openStatus(text), null, String(text));
  }
});

test('clock', () => {
  assert.equal(formatClock(0), '12 AM');
  assert.equal(formatClock(1320), '10 PM');
  assert.equal(formatClock(750), '12:30 PM');
});

test('ranking', () => {
  const places = [
    { id: 'far', lat: 14.62, lon: 121, sure: true, free: true },
    { id: 'near', lat: 14.601, lon: 121, sure: false },
    { id: 'shut', lat: 14.6005, lon: 121, sure: true, hours: '08:00-09:00' },
  ];
  const ids = (list) => list.map((place) => place.id);
  assert.deepEqual(ids(rank(places, [14.6, 121], [], manila('12:00'))), ['near', 'far']);
  assert.deepEqual(ids(rank(places, [14.6, 121], ['free'], manila('12:00'))), ['far']);
  const reported = places.map((place) => withAnswers(place, place.id === 'near' ? { here: false } : {}));
  assert.deepEqual(ids(rank(reported, [14.6, 121], [], manila('12:00'))), ['far']);
});

test('a person\'s answers win over the map data', () => {
  assert.equal(withAnswers({ free: true }, { free: false }).free, false);
  assert.equal(withAnswers({ sure: false }, { here: true }).sure, true);
});

test('areas around a point', () => {
  assert.equal(cellName(14.6, 121.04), '29_242');
  assert.deepEqual(cellsAround([14.75, 121.25], 0.1), ['29_242']);
  assert.deepEqual(cellsAround([14.6, 121.04], 0.25), ['28_241', '28_242', '29_241', '29_242']);
});

test('a known CR beats a guess that is only a little closer', () => {
  const north = (id, meters, sure) => ({ id, lat: 14.6 + meters / 111195, lon: 121, sure });
  const first = (...places) => rank(places, [14.6, 121])[0].id;
  assert.equal(first(north('guess', 100, false), north('known', 250, true)), 'known');
  assert.equal(first(north('guess', 100, false), north('known', 400, true)), 'guess');
  assert.equal(first(north('guess', 5000, false), north('known', 5400, true)), 'known');
  assert.equal(first(north('guess', 5000, false), north('known', 5700, true)), 'guess');
});
