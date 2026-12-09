# ECHO 1v1 — Apex-Style Adaptive Arena Simulator

A playable 3D browser 1v1 arena shooter with Apex Legends / Source-engine movement mechanics and an AI opponent (**Echo Bot**) that learns and emulates how you play after every round.

## Play Online (GitHub Pages)
Once GitHub Pages is enabled on `main`, play directly at:
`https://josephdope.github.io/1v1_me/`

## Run Locally
- **Mac:** Right-click `Play_Mac.command` → **Open** (or run `./start.sh`)
- **Windows:** Double-click `Play_Windows.bat`
- Open `http://localhost:8080` in your browser.

## Controls & Movement Tech
- `WASD` — Move (Auto-Sprint forward) & **Air-Strafe** in midair
- `Shift` — Crouch / **Slide** while moving forward (accelerated downhill on ramps)
- `Shift + Space` — **Slide-Jump** momentum burst while moving forward
- `Space` — Jump / airborne near walls → **Wall-Bounce** (hold `W + Space` to **Wall-Climb**)
- `LMB` / `RMB` — Fire / ADS
- `1` / `2` or Scroll — Switch Loadout (**Viper-9**, **Pulse-30**, **Anvil-47**, **Stalker-5**, **Hawk-45**, **Shatter-11**)
- `R` — Reload · `Q` or `4` — Shield Cell (`+25` Shield) · `ESC` — Settings & Bot DNA

## Duel a Friend (Live 1v1 Multiplayer)
1. Open the game and click **Host 1v1 Link** in the menu.
2. Click **Copy Link** and send the `?room=ECHO-XXXX` URL to your friend.
3. Once your friend opens the link, both players click **Ready Up & Fight** to launch a live peer-to-peer WebRTC 1v1 duel (with live ping, alternating spawn sides, and synced hitreg).

## How Echo Bot Learns
Both you and Echo Bot drive the exact same physics controller through a shared `InputFrame` interface. After every round, per-tick ego-centric telemetry updates Echo Bot's persistent **Player DNA** (reaction time, tracking precision, headshot bias, mirror vs. anti-mirror strafing, strafe switch cadence, crouch-strafing, slide-jumps, wall-bounces, shield-break aggression, and live cloned combat micro-strafe clips).
