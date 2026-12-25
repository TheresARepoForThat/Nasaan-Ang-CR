# Nasaan Ang CR

*Tagalog for "Where's the bathroom?"*

Need a bathroom in the Philippines? This points you to the closest one. Free, no account, no ads.

**[Open the app](https://theresarepoforthat.github.io/Nasaan-Ang-CR/)**

It shows how far the CR is and which way to walk. "Take me there" opens walking directions.

## Put it on your phone

Open the app's website, then:

- **iPhone:** tap Share, then **Add to Home Screen**.
- **Android:** tap the three dots, then **Add to Home screen**.

## Can I trust it?

Mostly, but check before you run.

- **Known CRs** are marked as bathrooms on OpenStreetMap, a map anyone can edit.
- **Likely CRs** are malls, gas stations, train stations and bus terminals. They usually have one, and the app says when it is only guessing. A known CR comes first when it's only a little farther than a guess.
- Been there? Tap Yes or No to confirm it. For now your answers stay on your own phone.
- One missing? Use "Add a missing CR" at the bottom of the app.

The app never saves or sends your location, except when you open directions or add a missing CR. The street map loads from OpenStreetMap, which can see the area you are looking at.

## For people who code

Plain HTML, CSS and JavaScript, with nothing to build.

```
npm start            # open http://localhost:8080, or /?demo for made-up places
npm test
npm run update-data  # download the bathroom list again
```

| File | What it does |
|---|---|
| `app.js` | The screen, map, location and compass |
| `logic.js` | Distances, opening hours and ranking |
| `store.js` | Saves answers; swap this for a shared database later |
| `scripts/` | Builds the list in `data/` from OpenStreetMap |

The list is split into small files by area, so phones only download what's near them. GitHub updates it every week (`.github/workflows/update-data.yml`).

## Credits and licenses

- Code: MIT. Made with AI.
- Bathroom data: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the ODbL.
- Map: [Leaflet](https://leafletjs.com). Font: [Overpass](https://overpassfont.org). Their licenses are in `vendor/leaflet` and `fonts`.
