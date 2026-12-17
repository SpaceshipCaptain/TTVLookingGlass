# TTV Looking Glass

Helps you sync clips and vods across both Twitch.tv and Kick.com by generating links.

[Chrome Web Store](https://chrome.google.com/webstore/detail/ttv-looking-glass/phikemnogmdhgadokdnahneeihokkkcf) | [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/ttv-looking-glass/)

## Development

Built with [WXT](https://wxt.dev) + TypeScript + [Bun](https://bun.sh).

```bash
bun install
bun run dev           # Chrome (MV3) with HMR
bun run dev:firefox   # Firefox (MV3) with HMR
```

## Build & Package

```bash
bun test              # Run unit tests
bun run typecheck     # TypeScript check
bun run build         # Production Chrome build -> .output/chrome-mv3
bun run build:firefox # Production Firefox build -> .output/firefox-mv3
bun run build:all     # Build both browsers
bun run zip           # Zipped Chrome store bundle
bun run zip:firefox   # Zipped Firefox store bundle
```
