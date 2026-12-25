// Everything the app remembers. For now it lives on this phone only.
// To share answers between people, replace these two functions with calls to a
// shared database. Nothing else in the app touches storage.

// The app's first name. Changing this would lose the answers people already saved.
const KEY = 'nearest-cr-answers';

/** { [placeId]: { here, free, bidet, clean } }, each true, false or missing. */
export function loadAnswers() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {}; // storage is blocked or damaged: start fresh
  }
}

/** Saves one answer. Pass null to take it back. Returns false if not saved. */
export function saveAnswer(placeId, question, value) {
  const answers = loadAnswers();
  const place = { ...answers[placeId] };
  if (value === null) delete place[question];
  else place[question] = value;
  if (Object.keys(place).length) answers[placeId] = place;
  else delete answers[placeId];
  try {
    localStorage.setItem(KEY, JSON.stringify(answers));
    return true;
  } catch {
    return false;
  }
}
