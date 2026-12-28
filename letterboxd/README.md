# Letterboxd ratings lab

Static page, no build step. Compare any number of loaded people (8 at a time), build charts, and play a guessing game.

- **Input:** `lb.py` / `lb_console.js` JSON, the Letterboxd export ZIP, or the CSV files in it. Files stay in the browser (IndexedDB).
- **`js/data.js`** reads files and joins metadata. **`js/stats.js`** has all calculations. To add a chart choice, add an entry to `DIMS` or `MEASURES`.
- **`js/game.js`**: to add a question type, add an entry to `MODES` and `MAKE`.
- **`data/films.json`** is made from [wikipedia-movie-data](https://github.com/prust/wikipedia-movie-data) (Wikipedia, CC BY-SA) with `python3 tools/build_films.py movies.json data/films.json`. Directors come from the article text, so some are missing.
- Run locally: `python3 -m http.server` in the repository root, then open `/letterboxd/`.
