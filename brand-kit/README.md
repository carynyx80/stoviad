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
