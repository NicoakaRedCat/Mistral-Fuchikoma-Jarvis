# Fork notes — NicoakaRedCat/Mistral-Fuchikoma-Jarvis

Fork of [EricTechPro/jarvis](https://github.com/EricTechPro/jarvis) (AGPL-3.0 — this public fork keeps the source-sharing obligation satisfied).
Branch: `feat/mistral-voxtral-avatar`.

## What is here

- `showcase/tauri/sidecar/mistral.mjs` — Mistral La Plateforme chat catalog (`MISTRAL_MODELS` with `supportsImages`), `mistralAccount()` key check, `mistralChat()` OpenAI-compatible call, and `VoxtralVoice` (TTS via POST `https://api.mistral.ai/v1/audio/speech`, model `voxtral-mini-tts-3-0`, voices `sarah`/`james`, 24 kHz PCM WAV → raw PCM).
- `showcase/tauri/sidecar/providers.mjs` — Mistral key-page link (`https://console.mistral.ai/api-keys/`) + `modelsOf()` so `seesImages()` works for `mistral` even before gg-core knows the provider.
- `showcase/tauri/sidecar/speaker.mjs` — `voxtral` registered in `PROVIDERS` (pick it in Settings > Voice).
- `docs/settings.mistral.example.json` — starter `~/Jarvis/Data/settings.json` (provider `mistral`, `tts: "voxtral"`).
- `showcase/jarvis/sprites/avatar.config.json` + `ASSETS.md` — Fuchikoma avatar wiring (images listed in ASSETS.md, cropped from the uploaded sheet).

## Mistral key

Get `MISTRAL_API_KEY` at https://console.mistral.ai/api-keys/. Either register `mistral` in `@kenkaiiii/gg-core`'s provider list for a native setup card, or use the app's custom-endpoint provider: address `https://api.mistral.ai/v1`, model `mistral-large-latest` (vision + tool calls + 128k context — meets the README requirements).

## Build and install

```bash
cd showcase/tauri/sidecar && npm ci && npm test   # sidecar tests (Node 22+, runs on the 2015 MBP)
git add -A && git commit -m '✨ [feat] mistral provider + voxtral voice + fuchikoma avatar'
git tag v0.1.0-fork.1 && git push origin feat/mistral-voxtral-avatar --tags
# CI (.github/workflows/release.yml) builds Jarvis-macos-arm64.dmg + Jarvis-macos-x64.dmg on the release.
# On the 2015 MBP (macOS 13.5+ via OpenCore Legacy Patcher):
JARVIS_REPO=NicoakaRedCat/Mistral-Fuchikoma-Jarvis curl -fsSL https://raw.githubusercontent.com/EricTechPro/jarvis/main/get.sh | bash
```

## Legal

"JARVIS" is a Marvel trademark and "Fuchikoma" is a Ghost in the Shell (Production I.G) trademark — fine for personal use; keep the "not affiliated" disclaimers or rename before any public distribution.
