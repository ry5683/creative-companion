# Rebuilding fontindex.json (Google Fonts letter-shape index)
1. Catalogue: npm package google-font-metadata (data/google-fonts-v1.json). `python3 dl.py` downloads latin woff2 for 400, 700 and their italics into /tmp/gf/files and writes idx.json.
2. Serve /tmp/gf (index.html, glyph.js, feat.js, files/) on :8765 and `npm i puppeteer-core` in /tmp/tools.
3. `node buildidx.js` writes glyphs.bin (per glyph: 5x4 grid at 4 bits + log width byte) and vars.json. Then gzip -9 glyphs.bin, add the family flags (1 = script-first family, 2 = popular), and write fontindex.json {fams, vars, gz(base64)}.
4. Publish fontindex.json beside index.html (publish_files). e2e.js tests 12 heading/body pairs against the built app on :8766.
