# Stoxhome — X (Twitter) profile kit

## Bio options (X limit: 160 characters)

1. (98 chars)

   Bet on what survives. The launchpad on Elysium where every token carries a sealed survival market.

2. (107 chars)

   Every token gets a verdict. Bet YES it lives, NO it dies. Sealed sides, on-chain custody. Built on Elysium.

3. (83 chars)

   Launch. Seal. Survive. Memecoins with a built-in survival market. Built on Elysium.

## Profile fields

- Name: Stoxhome
- Handle idea: @stoviaxyz
- Website: https://www.stoxhome.xyz
- Location: Elysium

## Files

| File | Use |
|---|---|
| stovia-profile-400.png / stovia-profile-800.png | X profile picture (mark sits inside X's circle crop) |
| stovia-x-banner-1500x500.png / stovia-x-banner-3000x1000.png | X header (text kept clear of the profile-photo overlap) |
| stovia-launch-1600x900.png / stovia-launch-3200x1800.png | Launch tweet image (16:9, shows uncropped in the X feed) |
| stovia-logo-lockup.png | Mark + wordmark, 2400x800 |
| stovia-mark.svg / stovia-mark-1024.png | Mark on transparent background |
| stovia-mark-on-black.svg / stovia-mark-on-black-1024.png | Mark on black |

Colors: black #050403, deep red #8e0b0b, red #c4161c. Font: Instrument Serif (SIL Open Font License, see src/fonts).

## Re-rendering the PNGs

The PNGs are screenshots of the HTML in `src/` (Chromium via Playwright, at device scale 1 and 2): `banner.html` → x-banner, `launch.html` → launch, `comeback.html` → comeback, `lockup.html` → logo lockup (2x), `profile.html` → profile.

```bash
node render.cjs          # needs the `playwright` package and a Chromium
```

## Stoxhome logo (`stoxhome/`)

The mark is an italic serif "S" (Instrument Serif Italic, outlined to a path) inside a thin double ring. Green `#22c55e` on black `#030604`; on light backgrounds use `#15803d`. Earlier explorations are in `stoxhome/options/` and `stoxhome/circle-options/` (the chosen one is circle option E).

| File | Use |
|---|---|
| `stoxhome-mark.svg` / `stoxhome-mark-1024.png` | Mark on a transparent background, for dark backgrounds |
| `stoxhome-mark-on-light.svg` | Mark for white or light backgrounds |
| `stoxhome-icon.svg` / `stoxhome-icon-1024.png` | App icon and favicon (black rounded tile, heavier rings for small sizes) |
| `stoxhome-profile-800.png` | X / Telegram / Discord profile picture |
| `stoxhome-lockup-dark.png`, `stoxhome-lockup-light.png` | Mark + "Stoxhome" wordmark (Instrument Serif), 2400×800 |
| `stoxhome-banner-5x2in-1500x600.png` (300 DPI), `stoxhome-banner-5x2in-3000x1200.png` (600 DPI), `stoxhome-banner-5x2in.pdf` | 5×2 inch banner (5:2, also the X Article cover ratio). Source `src/stoxhome-banner-5x2.html`, re-render with `node render.cjs stoxhome-banner-5x2`. |
| `stoxhome-launch-post-1600x900.png`, `stoxhome-launch-post-3200x1800.png` | Launch announcement image for X posts (16:9). Source `src/stoxhome-launch.html`, re-render with `node render.cjs stoxhome-launch`. |
| `stoxhome-tech-post-1600x900.png`, `stoxhome-tech-post-3200x1800.png` | "How it works" tech explainer for X (commit, reveal, settle, claim). Source `src/stoxhome-tech.html`, re-render with `node render.cjs stoxhome-tech`. |
| `stoxhome-tech-banner-1500x600.png` (5:2), `stoxhome-tech-banner-1600x900.png` (16:9), plus 2x versions | Banner for the tech long-form post / article cover. Sources `src/stoxhome-tech-banner-5x2.html` and `-16x9.html`. |
| `stoxhome-about-1600x900.png` (16:9), `stoxhome-about-1500x600.png` (5:2), plus 2x versions | Banner for the "What is Stoxhome?" long-form post (Survives vs Dies, sealed). Sources `src/stoxhome-about-16x9.html` and `-5x2.html`. |
| `stoxhome-x-header-1500x500.png`, `stoxhome-x-header-3000x1000.png` | X (Twitter) header. Source `src/stoxhome-banner.html`, re-render with `node render.cjs stoxhome-banner`. Content stays clear of the avatar (bottom-left) and of the top/bottom strips X crops on mobile. |
