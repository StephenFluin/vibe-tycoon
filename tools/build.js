// One way to build everything: `node tools/build.js <target> [options]`, or `npm run build:<target>`.
//
//   web       the static site, in dist/vibe-tycoon/browser (what Firebase Hosting serves)
//   linux     AppImage + .deb            (Electron)        build on Linux
//   mac       universal .dmg + .zip      (Electron)        build on a Mac
//   windows   installer + portable .exe  (Electron)        build on Windows
//   android   .apk (or .aab with --release)  (Capacitor)   any OS with a JDK and the Android SDK
//   ios       simulator build (or archive with --release)  (Capacitor)   build on a Mac
//
// Options:
//   --shell tauri   mac / windows only: the lighter Tauri shell instead of Electron
//   --release       android / ios: a store build, signed with the keys in the environment
//   --sign          mac: sign with the Developer ID in your keychain (CSC_LINK / CSC_NAME in the
//                   environment switch this on by themselves); otherwise the app is ad-hoc signed
//   --packaged      web: build with relative URLs, the way the shells load it
//
// Everything lands in release/ (ignored by git). docs/BUILDING.md has the long version.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const TARGETS = {
  web: {},
  linux: { host: 'linux', shells: ['electron'] },
  mac: { host: 'darwin', shells: ['electron', 'tauri'] },
  windows: { host: 'win32', shells: ['electron', 'tauri'] },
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
  if (!fs.existsSync(from))
    return fail(`expected ${path.relative(root, from)}, but it is not there`);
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
    const config = { version };
    const env = {};
    const args = ['tauri', 'build'];
    let adHoc = false;
    if (target === 'mac') {
      args.push('--target', 'universal-apple-darwin', '--bundles', 'app,dmg');
      adHoc = !process.env.APPLE_SIGNING_IDENTITY && !process.env.APPLE_CERTIFICATE;
      if (adHoc) config.bundle = { macOS: { signingIdentity: '-' } };
      // Tauri lays the DMG window out by scripting Finder and waits for Finder to save it; on
      // recent macOS that wait can hang. CI=true skips the layout. DMG_LAYOUT=1 brings it back.
      if (!process.env.DMG_LAYOUT) env.CI = 'true';
    } else {
      args.push('--bundles', 'nsis');
    }
    run('npx', [...args, '--config', JSON.stringify(config), ...argv], { env });
    const bundle = path.join(
      root,
      'platforms/tauri/target',
      target === 'mac' ? 'universal-apple-darwin' : '',
      'release/bundle',
    );
    if (target === 'mac') {
      collect(path.join(bundle, 'macos', 'Vibe Tycoon.app'), 'Vibe Tycoon (Tauri).app');
      const dmg = fs.readdirSync(path.join(bundle, 'dmg')).find((f) => f.endsWith('.dmg'));
      collect(path.join(bundle, 'dmg', dmg), `Vibe-Tycoon-${version}-mac-tauri.dmg`);
      checkMacApp(path.join(out, 'Vibe Tycoon (Tauri).app'), adHoc);
    } else {
      const exe = fs.readdirSync(path.join(bundle, 'nsis')).find((f) => f.endsWith('.exe'));
      collect(path.join(bundle, 'nsis', exe), `Vibe-Tycoon-${version}-windows-tauri-setup.exe`);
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
