# Reflections 2026–27 — Vasavi Public School

A responsive digital magazine with the original navy-and-gold opening scene, the original 110-page PDF, and a custom 3D page-turn reader.

## Files in this project

- `index.html` — opening scene and reader layout
- `styles.css` — original visual theme plus responsive book/page-turn styling
- `app.js` — PDF loading, high-resolution page rendering, page state, navigation and 3D animation
- `config.js` — magazine title and PDF path
- `sw.js` — offline app/PDF caching for GitHub Pages
- `cover.png` — magazine cover used in the opening scene
- `magzine.pdf.pdf` — original magazine PDF (**keep this exact filename**)

## Publish to the existing GitHub Pages repository

1. Extract the complete replacement ZIP.
2. Open the extracted `vasavi-magazine-main` folder.
3. Upload the folder's **contents** to the root of the existing GitHub repository, replacing the matching files.
4. Keep `magzine.pdf.pdf` and `cover.png` in the repository root.
5. Commit the replacement files and wait for GitHub Pages to finish deploying.

## First-time offline setup on the presentation laptop

1. Connect the laptop to the internet and open the GitHub Pages website in Chrome or Edge.
2. Refresh once so the updated service worker replaces any older cached version from the previous reader.
3. Open the magazine and wait until the first PDF page has appeared.
4. While still online, refresh once more. This captures the PDF.js script and its worker in the offline cache.
5. Wait for the magazine to load again, then disconnect Wi-Fi and reload the website to verify offline access.

The offline cache belongs to the browser profile on that laptop. Clearing the site's browser data removes the cached copy. A first visit without internet cannot populate the cache.

## Local preview on Windows

With Python installed, open Command Prompt in the project folder and run:

```bash
py -m http.server 8000
```

Then open `http://localhost:8000` in Chrome or Edge. A local HTTP preview tests the reader, but offline service-worker caching requires HTTPS (GitHub Pages provides HTTPS).

## Reader behavior

- The original PDF is rendered directly by PDF.js; pages are not re-created as screenshots or text approximations.
- Desktop displays the cover as a single right-hand page, then correct left/right page spreads (2–3, 4–5, and so on).
- Narrow/portrait screens use one page at a time.
- Previous/Next buttons, left/right arrow keys and horizontal swipes navigate using the reader's own page state.
- The page counter shows the actual PDF page or visible spread, up to the PDF's real page count.
- The reader's page-turn animation is custom CSS 3D; it no longer depends on StPageFlip.

## Dependencies

PDF.js 3.11.174 is loaded from cdnjs. On the first online visit, the browser downloads it; the service worker caches the script and worker on the subsequent online refresh for offline use.
