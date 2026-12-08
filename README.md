# Quizzle 🎉

A live quiz party game for you and your friends. The host runs Quizzle on a computer (the big screen); everyone plays on their phone.

## ⬇️ Download

**Hosting the party** — get the app for the computer that shows the big screen:

| | |
|---|---|
| 🪟 **Windows** | [Installer](https://github.com/kaaprejr13/quizzle/releases/latest/download/Quizzle-Windows-Setup.exe) · [Portable (no install)](https://github.com/kaaprejr13/quizzle/releases/latest/download/Quizzle-Windows-Portable.exe) |
| 🍎 **Mac** | [Quizzle-Mac.dmg](https://github.com/kaaprejr13/quizzle/releases/latest/download/Quizzle-Mac.dmg) |
| 🐧 **Linux** | [Quizzle-Linux.AppImage](https://github.com/kaaprejr13/quizzle/releases/latest/download/Quizzle-Linux.AppImage) |

**Playing** — on your phone:

| | |
|---|---|
| 🤖 **Android** | [Quizzle-Android.apk](https://github.com/kaaprejr13/quizzle/releases/latest/download/Quizzle-Android.apk) — or just use the browser |
| 📱 **iPhone** | Nothing to download: scan the QR code on the host's screen. In Safari, *Share → Add to Home Screen* makes it a full-screen app. |

All files are on the [Releases page](https://github.com/kaaprejr13/quizzle/releases/latest).

### First launch

- **Windows:** if "Windows protected your PC" appears, click *More info → Run anyway* (the app isn't code-signed). When Windows asks about network access, allow **Private networks**, or phones won't be able to connect.
- **Mac:** open the .dmg, drag Quizzle to Applications, then right-click Quizzle → *Open*. If macOS refuses, go to *System Settings → Privacy & Security → Open Anyway*.
- **Android:** allow installing apps from your browser when asked. Open the app, then scan the QR code on the host's screen (or type the address shown under *Join at*). To update later, uninstall the old version first.

## How friends join

- **Same Wi-Fi:** friends scan the QR code in the lobby, or open the address shown there (like `http://192.168.1.20:3000`) and type the game PIN.
- **Android app:** tap *Scan QR code* and point it at the lobby screen, or type the address shown under *Join at*.
- **Install it like an app (no download):** on the join page, iPhone → Safari share button → *Add to Home Screen*. Android → Chrome menu → *Add to Home screen* / *Install app*.
- **Different Wi-Fi / mobile data:** see the next section.

## Run from source

With Node.js 22 or newer installed:

```powershell
npm install
npm start
```

starts the desktop app. `npm run server` runs just the server (then open http://localhost:3000/host in a browser).

## Playing somewhere else while this PC stays home

This computer stays at home as the server; everyone (including whoever runs the big screen) connects over the internet.

1. **Once:** install Cloudflare's free tunnel tool, then restart Quizzle:

   ```powershell
   winget install Cloudflare.cloudflared
   ```

2. **Once:** in Quizzle, open **Settings** and set a **host password**.
3. **Before you leave:** in **Settings → Play from anywhere**, click **Go online** and copy the `https://….trycloudflare.com` link. (Optional: turn on *Go online automatically when Quizzle starts*.)
4. Leave Quizzle open and the PC on and plugged in. Quizzle keeps Windows from sleeping while it's open; closing a laptop lid may still put it to sleep.
5. **At the venue:** open `https://….trycloudflare.com/host` on the laptop/TV computer, enter the host password, and host as usual. Players open the plain link (or scan the lobby QR code) on their phones — any Wi-Fi or mobile data works.

Notes: the link is new each time Quizzle goes online, so copy it after every restart. After 8 wrong host passwords from one device, that device is locked out for 10 minutes. Because the link is `https`, phones get the full "install as app" experience.

## Features

**Question types:** Quiz (2–6 answers, single or multi-select), True/False, Type answer, Slider (with margin of error), Puzzle (put in order), Pin answer (tap the right spot on an image), Poll, Word cloud, Open-ended, Brainstorm (submit ideas, then vote), and info Slides.

**Per question:** time limit (5 s – 4 min), standard / double / no points, image (upload, paste, drag & drop, or URL), YouTube video, image reveal effects (blur → sharp, zoom out).

**Hosting a live game:**
- Classic mode or **Team mode** (teams share a phone and get "team talk" time)
- Lobby with PIN, QR code, live player list, emoji reactions, lock game, remove players
- Answer streak bonus, faster answers score more, live answer counter, pause/skip/end
- Results per question type (bar charts, word cloud, pin map, slider spread, idea voting), scoreboard with rank changes, podium with confetti
- **Ghost mode:** race against the scores from an earlier game
- Show questions on phones (great for remote play), randomize questions/answers, optional friendly nickname generator, auto-play, read questions aloud, late joining, reconnect after refresh
- Synthesized lobby & question music and sound effects (press **M** to mute)
- Keyboard: **Space/Enter/→** next · **P** pause · **M** mute · **F** fullscreen

**Self-paced challenges:** assign a quiz with a deadline; friends play on their own time from a PIN or link, with a live leaderboard.

**Library & editor:** create, duplicate, favorite, search, export/import (`.json`), spreadsheet import (`.csv` — download the template from *Import*), question bank (reuse questions from other quizzes), quiz themes and cover images, autosave, warnings for unfinished questions.

**AI quiz generator:** write a whole quiz (or add questions) from a topic or pasted notes. Add your Anthropic API key in **Settings** (get one at console.anthropic.com).

**Reports:** every game and challenge is saved. Summary (podium, difficult questions, players who might need help), per-player answers, per-question breakdowns, and **Export to Excel (CSV)**.

**Study mode:** flashcards from any quiz.

## Making a new release

Pushing a version tag builds every download on GitHub (Windows, Mac, Linux, Android) and publishes them on the Releases page:

```powershell
git tag v1.0.1
git push origin v1.0.1
```

Bump `"version"` in `package.json` first. To build the Windows app locally instead, run `npm run dist` (files appear in `dist\`). The Android project lives in `mobile/` (`npm run sync` there copies the player screens into it).

## Host it on a server (optional)

Quizzle also runs on any Node.js host or with Docker. On a server, set a host password so only you can open `/host`:

```powershell
docker build -t quizzle .
docker run -p 3000:3000 -e HOST_PASSWORD=choose-a-password -e PUBLIC_URL=https://your-domain -v quizzle-data:/app/data quizzle
```

Environment variables: `PORT`, `HOST_PASSWORD`, `PUBLIC_URL`, `QUIZZLE_DATA` (data folder), `ANTHROPIC_API_KEY`.

## Where your data lives

- Desktop app: `%APPDATA%\Quizzle\data` (menu **Quizzle → Open data folder**)
- `npm run server`: the `data` folder in this project

Each quiz, report and challenge is a JSON file. **Settings → Export all quizzes** makes a backup.

## Project layout

```
server/    Node.js game server (Express + Socket.IO)
  index.js      REST API, sockets, QR codes, CSV export, online tunnel
  game.js       live game engine (phases, timers, scoring, ghosts, reports)
  challenge.js  self-paced challenges
  logic.js      grading, points, nickname filter
  ai.js         AI quiz generator
  store.js      JSON file storage
public/    web apps (no build step)
  index.html + js/player.js   phone app (installable PWA)
  host.html  + js/host.js     host app: library, settings, study
  js/editor.js, js/live.js, js/reports.js
desktop/   Electron wrapper (main.js) and icon generator
mobile/    Android app (Capacitor) that bundles the player screens
.github/   build-and-release workflow
```
