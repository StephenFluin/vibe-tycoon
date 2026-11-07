# Store assets

Everything here is rendered from the game itself (headless Chrome driving the real build), so it can
be regenerated after visual changes. Sizes are in the file names.

## Steam (`steam/`)

Matches the Steamworks "store graphical assets" list.

| File | Size | Where it shows |
| --- | --- | --- |
| `header_capsule_920x430.png` | 920×430 | top of the store page, search, wishlists |
| `small_capsule_462x174.png` | 462×174 | lists, sales, recommendations |
| `main_capsule_1232x706.png` | 1232×706 | front-page features |
| `vertical_capsule_748x896.png` | 748×896 | seasonal sales, vertical layouts |
| `hero_capsule_3840x1240.jpg` | 3840×1240 | store page hero (pair with the logo) |
| `library_logo_1280x720.png` | 1280×720, transparent | overlaid on the hero |
| `library_capsule_600x900.png` | 600×900 | the Steam library grid |
| `library_header_920x430.png` | 920×430 | library "recent games" |
| `page_background_1438x810.jpg` | 1438×810 | behind the store page |
| `community_icon_184x184.jpg` | 184×184 | community hub |
| `client_icon.ico` | 16–256 | the Steam client |
| `screenshots/01-08` | 1920×1080 | at least five are required; eight supplied |

## iOS (`ios/`)

- `app_icon_1024x1024.png` — square, no alpha, no rounded corners (Apple masks it).
- `screenshots/iphone-6.7/` — 1290×2796 (6.7"/6.9" set; Apple scales it to the smaller phones).
- `screenshots/ipad-12.9/` — 2048×2732.

## Android (`android/`)

- `icon_512x512.png` — the Play Store icon (also fine as the adaptive-icon foreground source).
- `feature_graphic_1024x500.png`
- `screenshots/phone/` — 1080×2400; `screenshots/tablet-10/` — 1600×2560.

## Press (`press/`)

- `key_art_1920x1080.jpg` — the main capsule composition at 16:9 for social cards and articles.

## Regenerating

The scripts live in `tools/` and need `playwright-core` and Google Chrome (they run against
`ng serve --port 4210`):

```bash
node tools/shots.js /tmp/shots                 # in-game screenshots + key-art source renders
node tools/art.js /tmp/shots /tmp/art          # composes capsules, icons and logos (tools/art.html)
bash tools/assemble.sh store                   # copies everything here with store names
```

`shots.js` takes an optional device filter and scene filter, e.g. `node tools/shots.js /tmp/shots iphone tower`.
Phone-resolution renders are slow under software GL; on a machine with a GPU they are quick.

Note: the phone screenshots show the desktop HUD at phone size. They are placeholders for the
mobile builds; redo them once the touch UI exists.
