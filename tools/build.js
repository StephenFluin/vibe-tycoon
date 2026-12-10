// One way to build everything: `node tools/build.js <target> [options]`, or `npm run build:<target>`.
//
//   web       the static site, in dist/vibe-tycoon/browser (what Firebase Hosting serves)
//   linux     AppImage + .deb            (Tauri)           build on Linux
//   mac       universal .app + .dmg      (Tauri)           build on a Mac
//   windows   installer + bare .exe      (Tauri)           build on Windows
//   android   .apk (or .aab with --release)  (Capacitor)   any OS with a JDK and the Android SDK
//   ios       simulator build (or archive with --release)  (Capacitor)   build on a Mac
//
// Options:
//   --shell electron   linux / mac / windows: the Electron shell (a bundled Chromium, ~130 MB)
//                   instead of Tauri (the system's own webview, ~10 MB)
//   --bundles a,b   linux with Tauri: which packages to make (default deb,appimage)
//   --release       android / ios: a store build, signed with the keys in the environment
//   --sign          mac: insist on a Developer ID (a certificate in the environment switches
//                   signing on by itself); without one the app is ad-hoc signed
//   --packaged      web: build with relative URLs, the way the shells load it
//
// Everything lands in release/ (ignored by git). docs/BUILDING.md has the long version.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const TARGETS = {
  web: {},
  linux: { host: 'linux', shells: ['tauri', 'electron'] },
  mac: { host: 'darwin', shells: ['tauri', 'electron'] },
  windows: { host: 'win32', shells: ['tauri', 'electron'] },
  android: { shells: ['capacitor'] },
  ios: { host: 'darwin', shells: ['capacitor'] },
};
const HOST_NAMES = { linux: 'Linux', darwin: 'a Mac', win32: 'Windows' };

const argv = process.argv.slice(2);
const target = argv.shift();
const flag = (name) => {
  const i = argv.indexOf(name);
  if (i < 0) return false;
  argv.splice(i, 1);
  return true;
};
const option = (name) => {
  const i = argv.indexOf(name);
  if (i < 0) return undefined;
  return argv.splice(i, 2)[1];
};
const fail = (message) => {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
};

if (!TARGETS[target]) {
  fail(`usage: node tools/build.js <${Object.keys(TARGETS).join('|')}> [options]`);
}
const spec = TARGETS[target];
const shell = option('--shell') ?? spec.shells?.[0];
const release = flag('--release');
const sign = flag('--sign');
const bundles = option('--bundles');
const packaged = flag('--packaged') || target !== 'web';
if (spec.shells && !spec.shells.includes(shell)) {
  fail(`${target} builds with ${spec.shells.join(' or ')}, not ${shell}.`);
}
if (spec.host && spec.host !== process.platform) {
  fail(
    `${target} builds have to be made on ${HOST_NAMES[spec.host]}.` +
      (target === 'mac'
        ? ' An app packaged anywhere else carries no code signature, and Macs refuse to open it.'
        : '') +
      `\n  Push a tag (git tag v1.2 && git push --tags) or run the "builds" workflow by hand on GitHub,` +
      `\n  and download the result from the run. See docs/BUILDING.md.`,
  );
}

const root = path.resolve(__dirname, '..');
const out = path.join(root, 'release');
const { version, buildNumber, marketing } = require('./stamp.js');
console.log(`Vibe Tycoon ${version} → ${target}${shell ? ` (${shell})` : ''}`);

const run = (cmd, args, { env = {}, cwd = root, check = true } = {}) => {
  const r = spawnSync(cmd, args, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    cwd,
    env: { ...process.env, ...env },
  });
  if (check && r.status !== 0) process.exit(r.status ?? 1);
  return r.status === 0;
};
/** Copies a build product into release/ under a name that says what it is. */
const collect = (from, name) => {
  if (!from || !fs.existsSync(from))
    return fail(`expected ${from ? path.relative(root, from) : name}, but it is not there`);
  fs.mkdirSync(out, { recursive: true });
  fs.cpSync(from, path.join(out, name), { recursive: true, force: true });
  console.log(`  release/${name}`);
};

// ---------------------------------------------------------------- the game itself

// The shells load the game from their own files, so its URLs must be relative; the website is
// served from the top of its domain.
run('npx', ['ng', 'build', ...(packaged ? ['--base-href', './'] : [])]);
if (target === 'web') process.exit(0);
fs.mkdirSync(out, { recursive: true });

// ---------------------------------------------------------------- the shell around it

const builders = {
  electron() {
    const args = [
      'electron-builder',
      `--${{ mac: 'mac', windows: 'win', linux: 'linux' }[target]}`,
      '--config',
      'platforms/electron/electron-builder.yml',
      `-c.extraMetadata.version=${version}`,
      '--publish',
      'never',
    ];
    let adHoc = false;
    if (target === 'mac') {
      if (sign || process.env.CSC_LINK || process.env.CSC_NAME) {
        // a Developer ID: hardened runtime, and notarized if the Apple credentials are set too
        args.push('-c.mac.hardenedRuntime=true');
        if (!process.env.APPLE_ID && !process.env.APPLE_API_KEY) {
          console.warn('! No Apple credentials in the environment: signed, but not notarized.');
        }
      } else {
        // No Developer ID. An unsigned app does not run at all on Apple Silicon, so sign it
        // ad-hoc: it runs, after the person opening it has told Gatekeeper they mean it.
        adHoc = true;
        args.push('-c.mac.identity=-', '-c.mac.hardenedRuntime=false', '-c.mac.notarize=false');
      }
    }
    if (target === 'linux') {
      // a .deb has to name a maintainer with an email address; it comes from the environment
      // ("Name <address>") so it is not written into the repository
      if (process.env.VIBE_MAINTAINER)
        args.push(`-c.linux.maintainer=${process.env.VIBE_MAINTAINER}`);
      else {
        console.warn('! VIBE_MAINTAINER is not set: building the AppImage only (a .deb needs it).');
        args.push('-c.linux.target=AppImage');
      }
    }
    run('npx', [...args, ...argv]);
    // auto-update leftovers nobody needs here
    for (const f of fs.readdirSync(out)) {
      if (f.endsWith('.blockmap') || f === 'builder-debug.yml' || /^latest.*\.yml$/.test(f)) {
        fs.rmSync(path.join(out, f));
      }
    }
    if (target === 'mac') checkMacApp(path.join(out, 'mac-universal', 'Vibe Tycoon.app'), adHoc);
  },

  tauri() {
    if (!run('cargo', ['--version'], { check: false })) {
      fail('The Tauri shell needs Rust: install it from https://rustup.rs (docs/BUILDING.md).');
    }
    const config = { version };
    const env = {};
    const args = ['tauri', 'build'];
    let adHoc = false;
    if (target === 'mac') {
      args.push('--target', 'universal-apple-darwin', '--bundles', 'app,dmg');
      // the certificate may arrive under the names electron-builder uses; Tauri wants its own
      const e = process.env;
      if (e.CSC_LINK && !e.APPLE_CERTIFICATE) {
        env.APPLE_CERTIFICATE = e.CSC_LINK;
        env.APPLE_CERTIFICATE_PASSWORD = e.CSC_KEY_PASSWORD ?? '';
      }
      if (e.APPLE_APP_SPECIFIC_PASSWORD && !e.APPLE_PASSWORD) {
        env.APPLE_PASSWORD = e.APPLE_APP_SPECIFIC_PASSWORD;
      }
      adHoc = !e.APPLE_SIGNING_IDENTITY && !e.APPLE_CERTIFICATE && !env.APPLE_CERTIFICATE;
      if (adHoc && sign) {
        fail(
          '--sign needs a Developer ID: APPLE_SIGNING_IDENTITY (a certificate in your keychain)\n' +
            '  or APPLE_CERTIFICATE + APPLE_CERTIFICATE_PASSWORD in the environment (docs/BUILDING.md).',
        );
      }
      // No Developer ID: an unsigned app does not run at all on Apple Silicon, so sign it ad-hoc
      if (adHoc) config.bundle = { macOS: { signingIdentity: '-' } };
      else if (!e.APPLE_ID && !e.APPLE_API_KEY) {
        console.warn('! No Apple credentials in the environment: signed, but not notarized.');
      }
      // Tauri lays the DMG window out by scripting Finder and waits for Finder to save it; on
      // recent macOS that wait can hang. CI=true skips the layout. DMG_LAYOUT=1 brings it back.
      if (!e.DMG_LAYOUT) env.CI = 'true';
    } else if (target === 'windows') {
      args.push('--bundles', 'nsis');
    } else {
      args.push('--bundles', bundles ?? 'deb,appimage');
    }
    run('npx', [...args, '--config', JSON.stringify(config), ...argv], { env });
    const built = path.join(
      root,
      'platforms/tauri/target',
      target === 'mac' ? 'universal-apple-darwin' : '',
      'release',
    );
    const arch = { x64: 'x64', arm64: 'arm64' }[process.arch] ?? process.arch;
    /** the one file with this extension in a bundle folder, if that kind of bundle was made */
    const only = (kind, ext) => {
      const dir = path.join(built, 'bundle', kind);
      const file = fs.existsSync(dir) && fs.readdirSync(dir).find((f) => f.endsWith(ext));
      return file ? path.join(dir, file) : null;
    };
    if (target === 'mac') {
      collect(path.join(built, 'bundle/macos/Vibe Tycoon.app'), 'Vibe Tycoon.app');
      collect(only('dmg', '.dmg'), `Vibe-Tycoon-${version}-mac-universal.dmg`);
      checkMacApp(path.join(out, 'Vibe Tycoon.app'), adHoc);
    } else if (target === 'windows') {
      collect(only('nsis', '.exe'), `Vibe-Tycoon-${version}-windows-${arch}-setup.exe`);
      // the program on its own, for Steam or a zip: it needs the WebView2 runtime, which
      // Windows 11 and an up-to-date Windows 10 already have
      collect(path.join(built, 'vibe-tycoon.exe'), `Vibe-Tycoon-${version}-windows-${arch}.exe`);
    } else {
      const made = [
        [only('appimage', '.AppImage'), 'AppImage'],
        [only('deb', '.deb'), 'deb'],
      ].filter(([file]) => file);
      if (!made.length) fail('Tauri made no Linux package.');
      for (const [file, ext] of made) collect(file, `Vibe-Tycoon-${version}-linux-${arch}.${ext}`);
    }
  },

  capacitor() {
    run('npx', ['cap', 'sync', target]);
    if (target === 'android') {
      const dir = path.join(root, 'platforms/android');
      const sdk = androidSdk();
      // a JRE can run Gradle but cannot compile the app: check before Gradle says so in riddles
      if (!run('javac', ['-version'], { check: false })) {
        fail(
          'No JDK found (javac is missing). Install JDK 21, e.g. `sudo apt install openjdk-21-jdk`.',
        );
      }
      const gradle = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
      const props = [`-PvibeVersionName=${version}`, `-PvibeVersionCode=${buildNumber}`];
      if (release) {
        for (const name of ['VIBE_KEYSTORE', 'VIBE_KEYSTORE_PASSWORD', 'VIBE_KEY_ALIAS']) {
          if (!process.env[name])
            fail(`--release needs ${name} in the environment (docs/BUILDING.md).`);
        }
        run(gradle, ['bundleRelease', 'assembleRelease', ...props, ...argv], {
          cwd: dir,
          env: sdk,
        });
        const outputs = path.join(dir, 'app/build/outputs');
        collect(
          path.join(outputs, 'bundle/release/app-release.aab'),
          `Vibe-Tycoon-${version}-android.aab`,
        );
        collect(
          path.join(outputs, 'apk/release/app-release.apk'),
          `Vibe-Tycoon-${version}-android.apk`,
        );
      } else {
        run(gradle, ['assembleDebug', ...props, ...argv], { cwd: dir, env: sdk });
        collect(
          path.join(dir, 'app/build/outputs/apk/debug/app-debug.apk'),
          `Vibe-Tycoon-${version}-android-debug.apk`,
        );
      }
    } else {
      const project = ['-project', 'platforms/ios/App/App.xcodeproj', '-scheme', 'App'];
      const versions = [`MARKETING_VERSION=${marketing}`, `CURRENT_PROJECT_VERSION=${buildNumber}`];
      const derived = path.join(root, 'platforms/ios/build');
      if (release) {
        if (!process.env.APPLE_TEAM_ID)
          fail('--release needs APPLE_TEAM_ID in the environment (docs/BUILDING.md).');
        const archive = path.join(out, `Vibe-Tycoon-${version}-ios.xcarchive`);
        run('xcodebuild', [
          ...project,
          '-configuration',
          'Release',
          '-destination',
          'generic/platform=iOS',
          '-archivePath',
          archive,
          '-allowProvisioningUpdates',
          `DEVELOPMENT_TEAM=${process.env.APPLE_TEAM_ID}`,
          ...versions,
          ...argv,
          'archive',
        ]);
        console.log(
          `  release/${path.basename(archive)}  (open it in Xcode's Organizer to upload)`,
        );
      } else {
        // no signing needed: proves the app compiles, and runs in the simulator
        run('xcodebuild', [
          ...project,
          '-configuration',
          'Debug',
          '-sdk',
          'iphonesimulator',
          '-derivedDataPath',
          derived,
          'CODE_SIGNING_ALLOWED=NO',
          ...versions,
          ...argv,
          'build',
        ]);
        collect(
          path.join(derived, 'Build/Products/Debug-iphonesimulator/App.app'),
          `Vibe Tycoon (iOS simulator).app`,
        );
      }
    }
  },
};

/** Where the Android SDK is: ANDROID_HOME if set, else wherever Android Studio puts it. */
function androidSdk() {
  if (process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT) return {};
  const home = require('os').homedir();
  const guess = {
    linux: path.join(home, 'Android/Sdk'),
    darwin: path.join(home, 'Library/Android/sdk'),
    win32: path.join(process.env.LOCALAPPDATA ?? home, 'Android/Sdk'),
  }[process.platform];
  if (guess && fs.existsSync(guess)) return { ANDROID_HOME: guess };
  return fail(
    'No Android SDK found. Install Android Studio, or set ANDROID_HOME (docs/BUILDING.md).',
  );
}

/**
 * The check that used to be missing: is this .app something a Mac will actually open? Fails the
 * build if the signature is absent or broken, and says what the person receiving it has to do.
 */
function checkMacApp(app, adHoc) {
  if (!run('codesign', ['--verify', '--deep', '--strict', '--verbose=2', app], { check: false })) {
    fail(
      `${path.basename(app)} is not validly signed: it would be "damaged" on someone else's Mac.`,
    );
  }
  if (!adHoc) {
    const ok = run('spctl', ['--assess', '--type', 'execute', '--verbose', app], { check: false });
    console.log(
      ok
        ? '✔ Signed and accepted by Gatekeeper: opens with a double-click on any Mac.'
        : '! Signed, but Gatekeeper does not accept it yet (not notarized?). See docs/BUILDING.md.',
    );
    return;
  }
  fs.writeFileSync(
    path.join(out, 'HOW-TO-OPEN-ON-MAC.txt'),
    [
      `Vibe Tycoon ${version}: opening it on a Mac`,
      '',
      'This build is not notarized by Apple, so macOS asks you to confirm it once.',
      '',
      '1. Open the .dmg and drag Vibe Tycoon to Applications.',
      '2. Double-click it. macOS says it cannot be opened. Click Done.',
      '3. Open System Settings → Privacy & Security, scroll down to',
      '   "Vibe Tycoon was blocked", and click Open Anyway. Confirm with your password.',
      '   (On macOS 14 and older: right-click the app and choose Open instead.)',
      '',
      'Or, in Terminal, once:   xattr -dr com.apple.quarantine "/Applications/Vibe Tycoon.app"',
      '',
      'After that it opens normally.',
      '',
    ].join('\n'),
  );
  console.log(
    '✔ Ad-hoc signed: it runs, but whoever downloads it must approve it once\n' +
      '  (release/HOW-TO-OPEN-ON-MAC.txt goes with it). A Developer ID removes that step.',
  );
}

builders[shell]();
