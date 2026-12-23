# Linux Mint Photo Frame (Mint 2) — code repository

This is the code of the picture frame ("Mint 2"): the slideshow, the text
overlays, the quiz and the installer. It is **public**.

**No personal data in this repo.** No names of people, accounts, e-mail
addresses, places or anything about someone's health. Examples use invented
data. If a rule or a comment needs a reason, give the technical one.

**Content instructions are not here.** News, suggestions, quiz questions, info
images and `config.json` are maintained according to the `CLAUDE.md` of the
private repo `Lioninside/personal-access-centre`. Do not copy content rules
back into this repo: three copies of them once drifted apart and contradicted
each other. `README.md` describes what the frame *does*, not how to write
content.

## Changing code

- **Branch and pull request.** Mint 2 takes `main` with its self-update
  (`system/bin/photoframe_selfupdate.sh` clones `main` anonymously over HTTPS,
  which is why this repo has to stay public). A merge is therefore live for the
  user; merge only when told to.
- **Where things are:** `app/app.js` (what is shown when), `app/styles.css`,
  `app/index.html`; `system/bin/photoframe_server.py` (serves the merged
  content); the rest of `system/bin/` is install, sync, watchdog and tests.
- **Games:** `system/bin/spiel.sh` (menu) and `system/games/spiele.conf` (list).
  Stopping and starting the kiosk stays in `maintenance.sh` alone. Never add
  game packages to `kiosk_setup.sh`: it runs unattended and sudo would fail.
- **Config defaults exist three times** — `DEFAULT_CONFIG` in `app/app.js`, the
  defaults in `photoframe_server.py` and `examples/config.json`. A new key goes
  into all three.
- **What the server reads** (`photoframe_server.py`, all from `FRAME_DATA_DIR`,
  the rclone copy of `KioskContent`): `common/news.json`, `recurring.json`,
  `suggestions.json` and `quiz.json`; `mint2/news.json` and
  `mint2/recurring.json` (text only for the frame), `mint2/config.json`,
  `mint2/info-images.json`; photos and info PNGs from OneDrive. No fallback to
  `examples/` for the quiz.
- **Quiz `options`:** exactly three different texts, one equal to `answer`;
  anything else runs as a question without options. `normalizeQuizOptions` in
  `app/app.js` is the single place that decides.

## Testing

```bash
bash system/bin/test_sync.sh
python3 system/bin/test_fernbefehle.py
bash system/bin/test_spiel.sh
```

None of them needs network or real remotes.

**A display change without a kiosk:** serve `app/` with a static server and
answer `/api/content` with Playwright's `page.route`, with short timings in
`config`. Hide `#emptyLayer` in the test — with no photos loaded it covers the
message layer. Check at 1920×1080 and at 1280×720, with a long question and a
long answer, because `fitMessageText` shrinks the text to fit.
