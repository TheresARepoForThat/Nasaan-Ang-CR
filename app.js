import {
  bearing, cellsAround, formatClock, formatDistance, openStatus, rank, walkingMinutes, withAnswers,
} from './logic.js';
import { loadAnswers, saveAnswer } from './store.js';

/* ---------- Settings ---------- */
const HOW_MANY = 8; // places shown at once
const PHILIPPINES = L.latLngBounds([4.4, 116.7], [21.3, 126.8]);
const REACHES = [0.25, 0.75, 1.5]; // degrees: how far to look, wider when little is near
const METERS_PER_DEGREE = 103000; // the least a degree measures anywhere in the country
const WALKABLE = 3000; // meters
const FAR = 50000; // meters: past this, only the closest place is worth showing
const PICK_ZOOM = 12; // a tap from further out is too rough, so it zooms in first
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const DEMO = new URLSearchParams(location.search).has('demo') || window.CR_DEMO === true;

/* ---------- What is going on right now ---------- */
let index = null; // which areas have a list, once loaded
const areas = new Map(); // area name to its places, or to a promise while loading
let from = null; // where the person is, as [lat, lon]
let following = false; // true while GPS moves "from"
let watchId = null;
let chosenId = null; // null means "whatever is closest"
let heading = null; // which way the phone points, in degrees from north
let picking = false;
let fitNext = true;
const filters = new Set();

/* ---------- Small helpers ---------- */
const $ = (selector) => document.querySelector(selector);

// Makes an element. Text always goes in as plain text, never as HTML.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'onclick') node.addEventListener('click', value);
    else if (key === 'class') node.className = value;
    else if (value !== undefined && value !== false) node.setAttribute(key, value);
  }
  node.append(...children.filter((child) => child !== null && child !== undefined));
  return node;
}

function notice(text) {
  $('#notice').textContent = text;
  $('#notice').hidden = !text;
}

let undoTimer;
function offerUndo(text, undo) {
  clearTimeout(undoTimer);
  const close = () => ($('#undo').hidden = true);
  $('#undo').replaceChildren(
    el('span', {}, text),
    el('button', { type: 'button', onclick: () => { close(); undo(); } }, 'Undo'),
  );
  $('#undo').hidden = false;
  undoTimer = setTimeout(close, 10000);
}

const LIKELY = {
  mall: 'Malls usually have a CR',
  fuel: 'Gas stations usually have a CR',
  station: 'Stations usually have a CR, maybe past the gates',
  terminal: 'Terminals often have a CR',
};

function facts(place) {
  const open = openStatus(place.hours);
  return [
    place.sure ? null : LIKELY[place.kind],
    place.free === true ? 'Free' : place.free === false ? `Paid${place.price ? `, ${place.price}` : ''}` : null,
    open?.always ? 'Open 24 hours' : open?.open ? `Open until ${formatClock(open.until)}` : null,
    place.customers ? 'For customers' : null,
    place.clean === true ? 'Clean' : place.clean === false ? 'Not clean' : null,
    place.bidet ? 'Bidet or tabo' : null,
    place.wheelchair ? 'Wheelchair OK' : null,
  ].filter(Boolean);
}

/* ---------- Map ---------- */
const map = L.map('map', { zoomControl: false, maxBounds: PHILIPPINES.pad(0.5), minZoom: 4 });
map.fitBounds(PHILIPPINES);
L.tileLayer(TILES, {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(map);
map.attributionControl.setPrefix(false);
const pins = L.layerGroup().addTo(map);
new ResizeObserver(() => map.invalidateSize()).observe($('#map'));

map.on('click', (event) => {
  if (!picking) return;
  if (map.getZoom() < PICK_ZOOM) {
    map.setView(event.latlng, Math.min(map.getZoom() + 4, PICK_ZOOM));
    $('#pick').textContent = 'Closer: tap again';
    return;
  }
  stopFollowing();
  setPicking(false);
  moveTo([event.latlng.lat, event.latlng.lng], { fit: true });
});

function setPicking(on) {
  picking = on;
  document.body.classList.toggle('picking', on);
  $('#pick').setAttribute('aria-pressed', on);
  $('#pick').textContent = on ? 'Tap the map' : 'Pick a spot';
}
$('#pick').addEventListener('click', () => setPicking(!picking));

function drawPins(places, chosen) {
  pins.clearLayers();
  L.marker(from, {
    icon: L.divIcon({ className: 'me', iconSize: [22, 22] }),
    interactive: false,
    keyboard: false,
  }).addTo(pins);
  places.forEach((place, index) => {
    const isChosen = place === chosen;
    L.marker([place.lat, place.lon], {
      icon: L.divIcon({
        className: isChosen ? 'pin chosen' : 'pin',
        html: String(index + 1),
        iconSize: isChosen ? [38, 38] : [32, 32],
      }),
      title: place.name,
      zIndexOffset: isChosen ? 1000 : 0,
    })
      .on('click', () => choose(place.id))
      .addTo(pins);
  });
  if (fitNext) {
    fitNext = false;
    const near = places.slice(0, 3).concat(chosen).map((place) => [place.lat, place.lon]);
    map.fitBounds(L.latLngBounds([from, ...near]), { padding: [44, 44], maxZoom: 17 });
  }
}

/* ---------- The yellow sign ---------- */
function showStart(message = 'Find the closest public bathroom in the Philippines. Free, no account.') {
  $('#sign').replaceChildren(
    el('h1', {}, 'Nasaan Ang CR'),
    el('h2', { class: 'start' }, 'Need a CR?'),
    el('p', {}, message),
    el('button', { class: 'go', type: 'button', onclick: findMe }, 'Find the closest one'),
  );
}

function showMessage(title, message, button, action) {
  $('#sign').replaceChildren(
    el('h1', {}, 'Nasaan Ang CR'),
    el('h2', { class: 'start' }, title),
    el('p', {}, message),
    button ? el('button', { class: 'go', type: 'button', onclick: action }, button) : null,
  );
}

function arrow() {
  const box = el('div', { class: 'arrow' });
  box.innerHTML =
    '<svg viewBox="0 0 120 120" aria-hidden="true"><path id="arrow-shape" d="M60 8L100 56H76V112H44V56H20Z" fill="currentColor"/></svg><span id="arrow-note"></span>';
  return box;
}

function turnArrow(place) {
  const shape = $('#arrow-shape');
  if (!shape) return;
  const direction = bearing(from, [place.lat, place.lon]);
  shape.setAttribute('transform', `rotate(${direction - (heading ?? 0)} 60 60)`);
  $('#arrow-note').textContent = heading === null ? 'Up is north' : 'Go this way';
}

function showAnswer(place, isClosest) {
  const { value, unit } = formatDistance(place.meters);
  const near = place.meters <= WALKABLE;
  const walk = near ? `About ${walkingMinutes(place.meters)} min walk` : 'Too far to walk';
  $('#sign').replaceChildren(
    el(
      'div',
      { class: 'bar' },
      el('h1', {}, 'Nasaan Ang CR'),
      isClosest
        ? following || DEMO
          ? null
          : el('button', { class: 'text-button', type: 'button', onclick: findMe }, 'Use my location')
        : el('button', { class: 'text-button', type: 'button', onclick: () => choose(null) }, 'Back to closest'),
    ),
    el(
      'div',
      { class: 'answer' },
      el('div', { class: 'distance' }, value, el('small', {}, unit)),
      arrow(),
    ),
    el('h2', {}, place.name),
    el('p', {}, `${[walk, ...facts(place)].join('. ')}.`),
    el(
      'a',
      {
        class: 'go',
        target: '_blank',
        rel: 'noopener',
        href: `https://www.google.com/maps/dir/?api=1&destination=${place.lat},${place.lon}${near ? '&travelmode=walking' : ''}`,
      },
      'Take me there',
    ),
  );
  turnArrow(place);
}

/* ---------- One-tap confirmations ---------- */
const QUESTIONS = [
  ['here', 'Is there a CR here?', 'Yes', 'No'],
  ['free', 'Is it free?', 'Free', 'Paid'],
  ['clean', 'Is it clean?', 'Clean', 'Nope'],
  ['bidet', 'Bidet or tabo?', 'Yes', 'No'],
];

function answer(place, question, value) {
  if (!saveAnswer(place.id, question, value)) {
    notice('This browser is not letting the app save your answer.');
  }
  chosenId = place.id; // stay on this place while it is being answered
  if (question === 'here' && value === false) {
    chosenId = null;
    fitNext = true;
    offerUndo(`Hid ${place.name}.`, () => answer(place, 'here', null));
  }
  update();
}

function showDetails(place) {
  const answers = loadAnswers()[place.id] || {};
  const answerButton = (question, value, label) =>
    el(
      'button',
      {
        type: 'button',
        'aria-pressed': answers[question] === value,
        onclick: () => answer(place, question, answers[question] === value ? null : value),
      },
      label,
    );
  $('#details').hidden = false;
  $('#details').replaceChildren(
    // The other questions only make sense once we know there is a CR.
    ...QUESTIONS.slice(0, answers.here ? undefined : 1).map(([key, question, yes, no]) =>
      el(
        'div',
        { class: 'question' },
        el('span', {}, question),
        el(
          'div',
          { class: 'choices', role: 'group', 'aria-label': question },
          answerButton(key, true, yes),
          answerButton(key, false, no),
        ),
      ),
    ),
    el('p', {}, 'Been there? One tap helps. Answers stay on this phone for now.'),
  );
}

/* ---------- Putting it all on screen ---------- */
function choose(id) {
  chosenId = id;
  fitNext = true;
  render();
  if (matchMedia('(max-width: 859px)').matches) window.scrollTo({ top: 0, behavior: 'smooth' });
}

let shownPlace = null;

function loadArea(name) {
  if (!areas.has(name)) {
    const loading = fetch(`data/cells/${name}.json`)
      .then((response) => {
        if (!response.ok) throw new Error(response.status);
        return response.json();
      })
      .then((places) => areas.set(name, places))
      .catch((error) => {
        areas.delete(name); // so the next try asks again
        throw error;
      });
    areas.set(name, loading);
  }
  return areas.get(name);
}

const loadedPlaces = () => [...areas.values()].filter(Array.isArray).flat();

function rankLoaded() {
  const answers = loadAnswers();
  return rank(
    loadedPlaces().map((place) => withAnswers(place, answers[place.id])),
    from,
    [...filters],
  );
}

// Downloads the areas around the person, wider and wider until there is enough
// to show, then draws the screen. Only the newest call gets to draw.
let newest = 0;
async function update() {
  if (!index || !from) return;
  const call = (newest += 1);
  const enough = filters.size ? 1 : HOW_MANY;
  for (const reach of REACHES) {
    const missing = cellsAround(from, reach).filter(
      (name) => index.cells.includes(name) && !Array.isArray(areas.get(name)),
    );
    if (missing.length) {
      try {
        await Promise.all(missing.map(loadArea));
      } catch {
        if (call !== newest) return;
        if (!rankLoaded().length) {
          showMessage('No connection', 'The list for this area could not be loaded.', 'Try again', update);
          return;
        }
        notice('Bad connection, so closer CRs may be missing.');
        break;
      }
      if (call !== newest) return;
    }
    const covered = reach * METERS_PER_DEGREE;
    if (rankLoaded().filter((place) => place.meters <= covered).length >= enough) break;
  }
  render();
}

function render() {
  $('#filters').hidden = false;
  const ranked = rankLoaded();
  $('#add-missing').href =
    `https://www.openstreetmap.org/note/new#map=19/${from[0].toFixed(5)}/${from[1].toFixed(5)}`;

  if (!ranked.length) {
    shownPlace = null;
    pins.clearLayers();
    $('#details').hidden = true;
    $('#list').replaceChildren();
    if (!filters.size) {
      showMessage('None near here', 'The map has no CRs around this spot. Tap "Pick a spot" to look somewhere else.');
    } else {
      showMessage('Nothing matches', 'Many CRs are missing details, so try fewer filters.', 'Clear filters', clearFilters);
    }
    return;
  }

  const chosen = ranked.find((place) => place.id === chosenId) || ranked[0];
  const places = ranked.filter((place, i) => i === 0 || place.meters <= FAR).slice(0, HOW_MANY);
  if (!places.includes(chosen)) places.push(chosen);
  shownPlace = chosen;

  showAnswer(chosen, chosen === ranked[0]);
  showDetails(chosen);
  drawPins(places, chosen);
  $('#list').replaceChildren(
    ...places.map((place, index) => {
      const { value, unit } = formatDistance(place.meters);
      return el(
        'li',
        { class: place === chosen ? 'chosen' : undefined },
        el(
          'button',
          { type: 'button', 'aria-current': place === chosen, onclick: () => choose(place.id) },
          el('span', { class: 'number' }, String(index + 1)),
          el('span', { class: 'what' }, el('strong', {}, place.name), el('span', {}, facts(place).join(', ') || 'No details yet')),
          el('span', { class: 'far' }, `${value} ${unit}`),
        ),
      );
    }),
  );
}

function clearFilters() {
  filters.clear();
  for (const button of $('#filters').children) button.setAttribute('aria-pressed', false);
  update();
}

$('#filters').addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const name = button.dataset.filter;
  if (!filters.delete(name)) filters.add(name);
  button.setAttribute('aria-pressed', filters.has(name));
  chosenId = null;
  fitNext = true;
  update();
});

/* ---------- Where is the person? ---------- */
function moveTo(point, { fit = false } = {}) {
  from = point;
  if (fit) {
    chosenId = null;
    fitNext = true;
  }
  notice(
    DEMO
      ? 'Demo: these places are made up.'
      : PHILIPPINES.contains(point)
        ? ''
        : 'You look to be outside the Philippines. Tap "Pick a spot" to look around there.',
  );
  update();
}

function stopFollowing() {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
  following = false;
}

function findMe() {
  listenToCompass(); // iPhones only allow asking for this right after a tap
  if (DEMO) return moveTo(index.start, { fit: true });
  if (!navigator.geolocation) return locationFailed({});
  stopFollowing();
  showMessage('Looking for you', 'If your phone asks, allow it to use your location.');
  let first = true;
  watchId = navigator.geolocation.watchPosition(
    ({ coords }) => {
      following = true;
      moveTo([coords.latitude, coords.longitude], { fit: first });
      first = false;
    },
    (error) => {
      if (first) locationFailed(error);
    },
    { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
  );
}

function locationFailed(error) {
  stopFollowing();
  setPicking(true);
  showMessage(
    'Where are you?',
    error.code === 1
      ? 'Location is turned off for this site. Tap the map where you are, or allow location and try again.'
      : 'Your phone could not find you. Tap the map where you are, or try again.',
    'Try again',
    findMe,
  );
}

let compassOn = false;
async function listenToCompass() {
  if (compassOn || !('DeviceOrientationEvent' in window)) return;
  compassOn = true;
  const turn = (event) => {
    const north = event.webkitCompassHeading ?? (event.absolute && event.alpha !== null ? 360 - event.alpha : null);
    if (north === null || north === undefined) return;
    heading = (north + (screen.orientation?.angle ?? 0)) % 360;
    if (shownPlace) turnArrow(shownPlace);
  };
  try {
    const answer = await DeviceOrientationEvent.requestPermission?.();
    if (answer === 'denied') return; // no compass: the arrow stays with north up
    addEventListener('deviceorientationabsolute', turn); // Android
    addEventListener('deviceorientation', turn); // iPhone
  } catch {
    compassOn = false; // asked without a tap: the next tap tries again
  }
}
addEventListener('click', () => {
  if (from) listenToCompass();
});

/* ---------- Start ---------- */
async function start() {
  showStart();
  try {
    const response = await fetch(DEMO ? 'data/demo.json' : 'data/index.json');
    if (!response.ok) throw new Error(response.status);
    index = await response.json();
    if (DEMO) areas.set('demo', index.places);
  } catch {
    showMessage('No connection', 'The bathroom list could not be loaded.', 'Try again', () => location.reload());
    return;
  }
  $('#freshness').textContent = index.updated ? `List updated ${index.updated}.` : '';
  if (DEMO) return moveTo(index.start, { fit: true });
  update(); // in case a spot was picked while the list was loading

  // Skip the start screen for people who already said yes to location.
  const permission = await navigator.permissions?.query({ name: 'geolocation' }).catch(() => null);
  if (permission?.state === 'granted' && !from) findMe();
}

if ('serviceWorker' in navigator && !DEMO) navigator.serviceWorker.register('sw.js').catch(() => {});
start();
