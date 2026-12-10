# Building Vibe Tycoon

The game is one web app (`src/`). Every downloadable version is that same app inside a thin shell
(`platforms/`). One script builds all of them:

```bash
npm run build:<target>
```

| Target  | Command                 | Build it on           | You get (in `release/`)             | Shell     |
| ------- | ----------------------- | --------------------- | ----------------------------------- | --------- |
| Web     | `npm run build`         | anything              | `dist/vibe-tycoon/browser/`         | none      |
| Linux   | `npm run build:linux`   | Linux                 | `.AppImage`, `.deb`                 | Tauri     |
| macOS   | `npm run build:mac`     | a Mac                 | universal `.app` and `.dmg`         | Tauri     |
| Windows | `npm run build:windows` | Windows               | installer and bare `.exe`           | Tauri     |
| Android | `npm run build:android` | anything with the SDK | `.apk` (`.aab` with `--release`)    | Capacitor |
| iOS     | `npm run build:ios`     | a Mac with Xcode      | simulator app (archive `--release`) | Capacitor |

You do not need one of each machine. Push a tag and GitHub builds all six:

```bash
git tag v32.2
```

```bash
git push --tags
```

Then open the run under Actions → **builds** and download the artifacts. (Actions → builds → Run
workflow does the same without a tag.)

Every build starts by stamping a version: `MAJOR.MINOR` from `package.json`, and the build's start
time as the patch (`32.1.202612101530`). Bump major and minor by hand.

## Where things live

```
src/app/game/        the game: economy, world, controls. Knows nothing about shells.
src/app/platform/    the only code that knows which shell it is in (one file per shell)
platforms/tauri/     desktop shell (Linux, macOS, Windows): the system's own webview, in Rust
platforms/android/   Android Studio project (Capacitor)
platforms/ios/       Xcode project (Capacitor)
platforms/electron/  fallback desktop shell: a bundled Chromium
capacitor.config.ts  points Capacitor at the two folders above
tools/build.js       what `npm run build:*` runs
.github/workflows/   builds.yml (all six targets), hosting.yml (the website)
```

If the game needs something from a shell (closing the window, the Android back button, grabbing
the cursor), add it to the `Platform` interface in `src/app/platform/platform.ts` and implement it
per shell. Game code never checks for Electron, Tauri or Capacitor itself.

## Trying a shell while you work

```bash
npm start
```

runs the game in a browser at http://localhost:4200, which is where nearly all work happens.

```bash
npm run desktop
```

opens it in the desktop (Tauri) window, reloading as you edit.

```bash
npm run android
```

builds it and runs it on a connected phone or an emulator (`npm run ios` does the same on a Mac).

## Web

`npm run deploy` builds and publishes to Firebase Hosting (https://vibe-tycoon.web.app). Pushing to
`main` does the same from GitHub.

## Desktop: what you need

The desktop shell is [Tauri](https://tauri.app): the game runs in the webview the operating system
already has (WebKitGTK on Linux, WKWebView on macOS, WebView2 on Windows), so a download is about
10 MB instead of the 130 MB a bundled Chromium costs. It needs Rust on the machine that builds:

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```

Mouse-look is the one thing the three webviews do differently, and it is handled in one place
(`src/app/platform/tauri.ts` and `cursor.ts`):

| System  | How the mouse is captured                                                             |
| ------- | ------------------------------------------------------------------------------------- |
| Windows | real pointer lock                                                                     |
| Linux   | real pointer lock (the shell grants the webview's request in `platforms/tauri/src`)   |
| macOS   | WKWebView has no pointer lock: the cursor is hidden and frozen in place by the window |

If pointer lock is ever refused, the game falls back to the macOS method by itself.

## Linux

Besides Rust, the build needs the webview's development files:

```bash
sudo apt install libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev patchelf
```

`npm run build:linux` makes a `.deb` and an AppImage. The `.deb` uses the WebKitGTK already on the
system and is about 4 MB. The AppImage carries its own copy, so it is about 85 MB, and the first
AppImage build downloads the packaging tools. To make only one:

```bash
npm run build:linux -- --bundles deb
```

## macOS

**Mac builds must be made on a Mac** (your own, or GitHub's). This is what went wrong before: an
app packaged on Linux has no code signature, and Apple Silicon Macs will not run unsigned code at
all, so it shows up as "damaged". `npm run build:mac` now refuses to run anywhere else, always
signs, and checks the result with `codesign --verify` before it calls the build done.

A universal app needs both Mac targets in Rust, once:

```bash
rustup target add aarch64-apple-darwin x86_64-apple-darwin
```

There are two kinds of Mac build, and the difference is only what the person opening it has to do.

**Without an Apple developer account (the default).** The app is ad-hoc signed. It runs, but
macOS makes the person confirm it once: double-click, dismiss the warning, then System Settings →
Privacy & Security → **Open Anyway**. (Right-click → Open stopped working in macOS 15.) The build
writes `release/HOW-TO-OPEN-ON-MAC.txt` with those steps; send it along with the `.dmg`.

**With an Apple developer account ($99 a year).** The app is signed with your Developer ID and
notarized by Apple, and opens with a plain double-click on any Mac. This is the only way to get
that. One-time setup:

1. In Xcode → Settings → Accounts → Manage Certificates, create a **Developer ID Application**
   certificate. Export it from Keychain Access as a `.p12` with a password.
2. At https://account.apple.com → Sign-In and Security, create an **app-specific password**.
3. Add these secrets to the GitHub repository (Settings → Secrets and variables → Actions):

   | Secret                        | What it is                                     |
   | ----------------------------- | ---------------------------------------------- |
   | `MAC_CERTIFICATE_P12_BASE64`  | the `.p12`, base64-encoded (`base64 -i x.p12`) |
   | `MAC_CERTIFICATE_PASSWORD`    | the password you exported it with              |
   | `APPLE_ID`                    | your Apple account email                       |
   | `APPLE_APP_SPECIFIC_PASSWORD` | from step 2                                    |
   | `APPLE_TEAM_ID`               | ten characters, on the Membership page         |

The next tagged build is signed and notarized. To do the same on your own Mac, with the
certificate in your keychain, put its name and the Apple values in your environment
(`APPLE_PASSWORD` is the app-specific password):

```bash
APPLE_SIGNING_IDENTITY="Developer ID Application: Your Name (TEAMID)" APPLE_ID=... APPLE_PASSWORD=... APPLE_TEAM_ID=... npm run build:mac -- --sign
```

To check any `.app` yourself:

```bash
codesign --verify --deep --strict --verbose=2 "release/Vibe Tycoon.app"
```

```bash
spctl --assess --type execute --verbose "release/Vibe Tycoon.app"
```

The first must pass for the app to run at all. The second passes only for a notarized build.

Send people the `.dmg`. If you zip an `.app` yourself, do it on a Mac (Finder, or `ditto -c -k`):
other zip tools drop the symlinks inside it and break the signature.

## Windows

`npm run build:windows` makes an installer and the bare `.exe`. They are unsigned, so SmartScreen
shows "Windows protected your PC" the first time: More info → Run anyway.

The game uses the WebView2 runtime, which Windows 11 and any up-to-date Windows 10 already have.
The installer fetches it if it is missing; the bare `.exe` does not.

## Steam

Steam takes a folder of files per system, not an installer. Upload these as the depots:

| System  | What to upload                             | Launch option |
| ------- | ------------------------------------------ | ------------- |
| Windows | `Vibe-Tycoon-<version>-windows-x64.exe`    | that `.exe`   |
| macOS   | `Vibe Tycoon.app`                          | the `.app`    |
| Linux   | `Vibe-Tycoon-<version>-linux-x64.AppImage` | that file     |

Three things to know before shipping there, none of them tested yet:

- **Windows:** add Steam's "WebView2" redistributable to the depot's install script, for the few
  machines without it.
- **Linux and Steam Deck:** Steam's Linux runtime has no WebKitGTK, which is why the depot is the
  AppImage (it carries its own) and not the `.deb`. If that misbehaves on a Deck, the Electron shell
  below is the safe choice for the Linux depot only.
- **Overlay and achievements:** the Steam overlay draws on games that render with the graphics card
  directly, and often cannot draw on a webview, with either shell. Steam achievements would need the
  Steamworks SDK wired into `platforms/tauri/src/lib.rs` and a new method on the `Platform`
  interface; nothing does that yet.

## Android

You need JDK 21 and the Android SDK (installing Android Studio gives you both; on Linux,
`sudo apt install openjdk-21-jdk` for the JDK). The SDK is found in Android Studio's default
location, or wherever `ANDROID_HOME` points.

`npm run build:android` makes a debug `.apk` you can install on your own phone. For Google Play
you need an upload key, made once and kept somewhere safe outside the repository:

```bash
keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
```

```bash
VIBE_KEYSTORE=/path/to/upload.jks VIBE_KEYSTORE_PASSWORD=... VIBE_KEY_ALIAS=upload npm run build:android -- --release
```

That makes a signed `.aab` (for Play) and a signed `.apk`. On GitHub the same happens when the
secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD` and `ANDROID_KEY_ALIAS` exist.

The app is landscape-only and fullscreen (`platforms/android/app/src/main/`: `AndroidManifest.xml`
and `MainActivity.java`). After changing native files, or adding a Capacitor plugin, run
`npx cap sync`.

## iOS

You need a Mac with Xcode. `npm run build:ios` compiles the app for the simulator, with no signing
involved. To put it on a real iPhone, open the project and pick your team once under Signing &
Capabilities:

```bash
npx cap open ios
```

For TestFlight or the App Store, with your team ID in the environment:

```bash
APPLE_TEAM_ID=XXXXXXXXXX npm run build:ios -- --release
```

That leaves an `.xcarchive` in `release/`; open it in Xcode's Organizer to upload it.

## The Electron shell (fallback)

`platforms/electron/` wraps the game in a bundled Chromium instead of the system webview. It is
about 130 MB instead of 10 MB, and in exchange behaves identically everywhere, with real pointer
lock on all three systems. Use it if a system's webview lets you down:

```bash
npm run build:linux -- --shell electron
```

The same flag works for `mac` and `windows`, and `npm run desktop:electron` opens it while you
work. The GitHub workflow does not build it. Its `.deb` must name a maintainer with an email
address, which is kept out of the repository: set `VIBE_MAINTAINER="Your Name <you@example.com>"`
in the environment, or you get the AppImage only.
