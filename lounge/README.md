# Mastering Lounge engine (copy)

These files are a copy of the audio engine from the **Mastering Lounge** browser extension
(https://github.com/anishimori123/mastering-lounge, version 0.17.7, commit 7de7f4a).
They power the **Lounge ON/OFF** button in the Stream player.

- They are copied **unchanged**, in the same folders (`src/...`) as in the extension.
- `../lounge.js` (in the app's main folder) is the small "glue" that plugs the player into this engine
  and picks the **Car** room.
- These files stay under the Mastering Lounge license (see the copyright line at the top of each file).
  They are used here by the same author, for this app only.

## How to update them

When Mastering Lounge's engine gets better, copy the same files again from the extension's `src/` folder
into `lounge/src/`, keeping the folders the same. The list of files is in `index.html` (the `lounge/src/...`
script lines) and in `sw.js` (the `LOUNGE` list, so they also work offline).
