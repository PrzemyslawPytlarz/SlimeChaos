# Slime Chaos

A browser-based 3D local & online-multiplayer party game built with **TypeScript**, **Vite**, **Three.js**, **Rapier3D** (`@dimforge/rapier3d-compat`), and **PeerJS** (WebRTC P2P).

## Features
- **20 Game Modes** (Sumo Knockout, Hot Potato, Crown Hoarder, One-Shot, Dodgeball, Zombie Tag, Vampire Arena, King of the Ring, Boss Raid, Laser Commander, Laser Disco, Meteor Shower, Floor is Lava, Red Light Green Light, Crumble Chaos, Falling Blocks, Gold Rush, Hill King, Paint War, Color Drop)
- **12 Interactive 3D Arena Maps** with pushable crates, moving platforms, bounce pads, and pinball bumpers
- **40 Stackable Chaos Cards** with tag conflict rules (`BLOCK` / `REPLACE`) and balanced bag-shuffle drafting
- **Chaos Codex** with live spinning 3D diorama map previews, 60 custom monochrome SVG icons, and per-player (`P1–P4`) liked pools persisted in `localStorage`
- **Local & Online Multiplayer (2–4 Players)** supporting Keyboard P1, Keyboard P2, Web Gamepad API 1–4, AI Bots, **Remote Full-Screen PC Play (`/game/:CODE`)**, and **Dynamic Phone Controllers (`/controller/:CODE`)** with offline QR codes, Host TV/Screen-Only mode, auto-reconnect, and per-player Codex pool sync
- **Clean URL Routes (GitHub Pages Ready):** `/`, `/host`, `/game/:CODE`, `/join`, `/join/:CODE`, `/controller`, `/controller/:CODE`, `/codex`
- **Procedural Web Audio SFX** (zero external audio assets) + **Dev Sandbox (`F1`)**

## Controls
- **Player 1 (Keyboard):** `W A S D` Move · `Space` Jump · `E` or `Left Shift` Action
- **Player 2 (Keyboard):** `Arrow Keys` Move · `/` or `Right Ctrl` Jump · `Right Shift` or `Enter` Action
- **Players 1–4 (Gamepad):** Left Stick / D-Pad Move · `A / Cross` Jump · `X / B / RB` Action
- **Chaos Draft:** `[1]–[5]` Pick Card · `Space` or `Enter` Skip Draft Animations
- **Dev Sandbox:** `F1` Toggle Dev Panel

## Getting Started
```bash
npm install
npm run dev
```

## Testing & Production Build
```bash
npm run test
npm run build
```

## Open Source Credits & Licenses
This project uses the following open-source libraries (see [THIRD_PARTY_LICENSES.md](./THIRD_PARTY_LICENSES.md) for full notices):

- **Rapier3D (`@dimforge/rapier3d-compat`)** by Dimforge — licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0)
- **Three.js** by the Three.js Authors — licensed under the [MIT License](https://opensource.org/licenses/MIT)
- **PeerJS** by Michelle Bu, Eric Zhang & PeerJS Contributors — licensed under the [MIT License](https://opensource.org/licenses/MIT)
- **Vite** by Evan You & Vite Contributors — licensed under the [MIT License](https://opensource.org/licenses/MIT)

## GitHub Pages Deployment
- **Automatic deploy:** Pushing to `main` runs [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml), which executes tests, builds `dist/`, and publishes to GitHub Pages (in repository Settings -> Pages, select **Source: GitHub Actions**).
- **Zero-config base path:** `npm run build` produces a portable relative build (`base: './'`) with automatic runtime base-path detection in `AppRouter`, static route stubs (`/host/`, `/game/`, `/join/`, `/controller/`, `/codex/`, `/lobby/`), `dist/404.html`, and `dist/.nojekyll` — so the exact same build works automatically both at root domains (`https://example.com/` or `https://<user>.github.io/`) and project subpaths (`https://<user>.github.io/FriendsPartyGame/`) without setting `VITE_BASE_PATH` (explicit `VITE_BASE_PATH` is still supported if needed).
