# Changelog

## v0.6.6 (2026-12-06, 17:40 PT)

**Time spent:** about 5 minutes

**What changed**
- The Nate Dogg mix's top button is now **▶ Play my Nate Dogg playlist**: it opens your own
  YouTube playlist (all 18 songs, plus Music & Me) instead of a temporary "Untitled List".

**Why**
- The temporary list showed up in YouTube as "Untitled List".

**Known limits**
- The playlist is Private, so it only plays when you're signed in to your YouTube account.

## v0.6.5 (2026-12-06, 17:35 PT)

**Time spent:** about 10 minutes

**What changed**
- Nate Dogg mix: new **▶ Play all 18 in a row** button at the top. It opens YouTube with all 18 songs
  queued, so they play one after another.
- Each song now opens its exact video (official artist channel or official "Topic" upload where one
  exists), not a search page.

**Why**
- So the mix keeps playing on its own.

**Known limits**
- On Android, free YouTube stops when the screen turns off; playing in the background needs YouTube Premium.
- "Lonely Girl" (213) has no official upload, so it uses the most-watched fan upload, which could disappear.

## v0.6.4 (2026-12-06, 11:25 PT)

**Time spent:** about 10 minutes

**What changed**
- New **Nate Dogg mix** section in the Mixtapes tab: 18 songs (Area Codes, Lay Low, The Set Up, Multiply,
  So Fly and more). Each one opens YouTube's search for the song's official video.
- Room at the top for a **"Play my Nate Dogg playlist"** button that opens your own YouTube playlist
  (set `playlist` in `channels.json` → `natedogg`).

**Why**
- A Nate Dogg mix in the app, using official videos only (re-uploading the songs isn't allowed).

**Known limits**
- YouTube plays the sound, so Lounge sound can't change it.

## v0.6.3 (2026-12-02, 23:25 PT)

**Time spent:** about 20 minutes

**What changed**
- New Podcasts sub-tab **🎧 Hip Hop Mixes** with two weekly DJ mix shows:
  - **DJ Cashesclay (Kiss FM Mixshow):** current rap, German and US, new mix about every week.
  - **DJ GlibStylez Hip Hop Mixshow:** new underground and boom-bap hip hop.
- Both are hosted on hearthis.at, which allows Lounge sound and ⬇ Save.

**Why**
- To hear how music sounds with Lounge ON. Many hip-hop mix shows are on SoundCloud or other hosts
  that block Lounge, so these were picked because they work with it.

## v0.6.2 (2026-12-02, 23:10 PT)

**Time spent:** about 15 minutes

**What changed**
- Phones now use a **light** Lounge engine: the same Car room recipe (rumble cut, deep bass boost,
  less mud, clearer voices, a bit of air, bass overtones, glue compressor, safety limiter), built only from
  the browser's own fast building blocks. It does about 1/20 of the work of the full engine.
- PCs still use the full Mastering Lounge engine.

**Why**
- With Lounge ON, podcasts were choppy on the Pixel. The full engine uses about 25% of a fast PC
  processor just for sound, which is too much for a phone.

**Known limits**
- The light engine has no room reverb, no loudness match and no Auto Match, so it sounds close to the
  Car room but not identical, and a little louder than Lounge OFF.

## v0.6.1 (2026-12-02, 22:50 PT)

**Time spent:** about 5 minutes

**What changed**
- The app now always asks GitHub for the newest version of its own files, instead of using a copy the
  browser kept for up to 10 minutes.

**Why**
- After v0.6.0 went live, the app still showed v0.5.0 for a while. GitHub Pages tells browsers they may keep
  a file for 10 minutes, so updates were late.

## v0.6.0 (2026-12-02, 22:40 PT)

**Time spent:** about 10 minutes

**What changed**
- New **Lounge ON/OFF** button in the player. ON sends the sound through the Mastering Lounge engine
  (its **Car** room, plus Auto Match aimed at car speakers) before it goes to Bluetooth.
- Works for saved episodes and your mixtapes. Streamed episodes use it when the show's server allows it;
  otherwise the player says "Lounge not allowed by this show" and plays the normal sound.
- Turning it OFF is instant (true bypass). Turning it ON mid-episode restarts the episode at the same spot.
- The engine files are copied into `lounge/` and cached by the service worker, so it works offline too.

**Why**
- Make podcasts and mixtapes sound as good as Mastering Lounge when playing in the car.

**Known limits**
- Not tested on a phone yet. With the screen locked, Android might treat the sound differently
  (lock-screen / car buttons, or the sound stopping). If that happens, turn Lounge OFF.
- Japan TV and YouTube can't use it.

## v0.5.0 (2026-11-18, 22:20 PT)

**Time spent:** about 25 minutes

**What changed**
- Podcasts tab now has two **sub-tabs**: **🎙 Tech & Leaders** and **💘 Crush On You**.
- Crush On You sub-tab has its own **search box** across all 1,118+ episodes, plus All / Saved filters.
- **Auto-next:** when an episode ends, the next one in the same list starts automatically (newest → older). Offline, it skips to the next *saved* episode. Toggle with the **Auto-next ON/OFF** button in the player.
- Car / headphone **next** and **back** buttons now move between episodes.
- The app remembers which sub-tab you were on.
- Broken cover pictures are replaced with a 🎧 icon.

**Why**
- Keep the big Crush On You archive separate from the tech shows, and let episodes play back-to-back in the car without touching the phone.

## v0.4.2 (2026-11-18, 22:05 PT)

**Time spent:** about 5 minutes

**What changed**
- Japanese YouTube links and the in-app YouTube player now ask YouTube for Japanese (`hl=ja`), so titles aren't auto-translated to English in the browser.

**Why**
- YouTube auto-translated TV Tokyo BIZ titles (and sometimes audio) into English because the account language is English.

**Known limits**
- The YouTube phone app ignores this setting; switch audio to the original in ⚙ → Audio track, or change the app's language.

## v0.4.1 (2026-11-18, 22:00 PT)

**Time spent:** about 5 minutes

**What changed**
- Added **テレ東BIZ (TV Tokyo Business)** to the Japan TV tab (opens its official YouTube channel).

**Why**
- Atsushi picked it: business and stock-market news in Japanese, useful for trading and listening practice.

## v0.4.0 (2026-11-18, 22:05 PT)

**Time spent:** about 15 minutes

**What changed**
- Japan TV tab can now play **official YouTube live channels inside the app**.
- Added **日テレNEWS 24 (Nippon TV)** and **TBS NEWS DIG** (play in the app).
- Added **ANN News (TV Asahi)** and **ABEMA Prime** (open YouTube).
- "Not playing? Open on YouTube" link under the player for YouTube channels.

**Why**
- More Japanese channels, using only the stations' own official streams.
- ABEMA's own app only works inside Japan, so its official YouTube show is the legal option.

**Known limits**
- TBS NEWS DIG only plays when they are live; otherwise use the "Open on YouTube" link.
- A station can turn off embedding at any time; the link then still works.

## v0.3.0 (2026-11-18, 22:00 PT)

**Time spent:** about 20 minutes

**What changed**
- New **Mixtapes** tab (other tabs unchanged).
- **J.PERIOD** section with his official pages: The Live Mixtape site, YouTube, SoundCloud, Bandcamp.
- **➕ Add audio file:** pick mp3/m4a files from the phone or PC; they are saved inside the app and play with no internet.
- Mixtapes use the same player as podcasts (speed, resume, lock-screen and Bluetooth controls).
- Step-by-step "how to get his free mixtapes" guide inside the tab.

**Why**
- J.PERIOD has no podcast feed, but he releases many official mixtapes as free or name-your-price downloads. Importing those files is the legal way to listen offline in the car.

**Known limits**
- Files must be added on each device separately.
- .zip downloads must be extracted first (Files app → Extract).

## v0.2.2 (2026-11-18, 21:50 PT)

**Time spent:** about 10 minutes

**What changed**
- **Archive mode** for Sana G's Crush On You: the app keeps every episode in the show's history plus each new one, instead of only the newest 12.
- Episodes are never dropped from the list, even if the show's feed later removes old ones.
- Long lists show 50 episodes at a time with a **Show more** button.
- New `keepAll` option in `podcasts-config.json` to turn archive mode on for any show.

**Why**
- Atsushi wants to keep getting new episodes and keep the old ones too.

## v0.2.1 (2026-11-18, 21:45 PT)

**Time spent:** about 5 minutes

**What changed**
- Added the podcast **Sana G's Crush On You** (iHeart) to the Podcasts tab.

**Why**
- Requested by Atsushi. It is published as a podcast, so it can be saved for offline listening like the other shows.

## v0.2.0 (2026-11-18, 21:45 PT)

**Time spent:** about 25 minutes

**What changed**
- New **Podcasts** tab (Japan TV and Learning tabs unchanged).
- Follows 6 shows: Acquired, Dwarkesh Podcast, BG2Pod, No Priors, Lex Fridman Podcast, View From The Top (Stanford GSB).
- **⬇ Save** an episode to the device and play it with no internet. Shows download progress and how much space is used.
- Remembers where you stopped in each episode, marks finished ones, and has a speed button (1×–2×).
- Lock-screen and Bluetooth (car) play/pause and skip controls.
- Filter chips: All / Saved / each show. With no internet the app jumps to Saved.
- A GitHub Action updates the episode list every 6 hours for free.
- App remembers the last tab you used.

**Why**
- Saving YouTube videos is against YouTube's rules, but podcast creators publish their episodes for download, so this is the legal way to listen offline in the car.
- Podcast feeds can't be read directly by web pages (CORS), so GitHub does it on a schedule.

**Known limits**
- Some podcast servers block web apps from saving files; those episodes can only be streamed.
- Saved episodes and "My list" stay on one device and don't sync.

## v0.1.0 (2026-11-18, 21:30 PT)

**Time spent:** about 30 minutes

**What changed**
- First version of the app.
- **Japan TV tab:** video player (hls.js) with NHK World-Japan (3 backup links), Shop Channel, and a link to Weathernews LiVE on YouTube.
- Each channel tries its backup links automatically if the first one fails, and shows a plain-English message if none work.
- **Learning tab:** 8 starting searches for interviews with tech leaders (Jensen Huang, Satya Nadella, Lisa Su, Demis Hassabis, Dario Amodei, Stanford GSB).
- **My list:** add your own video links; saved on the device.
- Installable as an app (PWA) on Windows and Android (Pixel).
- README with setup and install steps.

**Why**
- Start small with only official, free streams so the app is legal and reliable.
- One web app works on both the PC and the Pixel, with free hosting on GitHub Pages.

**Known limits**
- Streams could not be test-played during development; real playback testing happens on the PC and Pixel.
- Learning items are YouTube searches for now; exact video links will come in v0.2.
- "My list" does not sync between devices.
