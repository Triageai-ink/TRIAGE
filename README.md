# TRIAGE

Next-Generation Systems.

## Structure

- `index.html` — the site, with three screens:
  1. **Logo intro** — the TRIAGE mark and wordmark animate in, then hand off to the welcome screen (skip with the button, Enter or Esc).
  2. **Welcome** (`#welcome`) — spotlight, tagline and the ENTER button.
  3. **Main** (`#main`) — the main page; add its content inside `<main class="content">`.
- `assets/css/style.css` — all styles; brand colours are CSS variables at the top.
- `assets/js/main.js` — screen switching and URL hashes.
- `assets/img/` — logo mark, wordmark (transparent PNGs) and the main page background.

## Run locally

Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000
```
