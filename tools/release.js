// Builds a desktop package with a fresh build-time version: `node tools/release.js electron --mac`
// or `node tools/release.js tauri --target universal-apple-darwin`. Everything after the tool name
// is passed through to electron-builder / tauri. Whatever gets built ends up in release/ (ignored
// by git): electron-builder writes there itself, and Tauri's bundles are copied in from
// src-tauri/target/.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const [tool, ...args] = process.argv.slice(2);
if (!['electron', 'tauri'].includes(tool)) {
  console.error('usage: node tools/release.js <electron|tauri> [tool args]');
  process.exit(2);
}
const root = path.resolve(__dirname, '..');
const release = path.join(root, 'release');
const version = require('./stamp.js');
console.log(`Vibe Tycoon ${version}`);

const run = (cmd, cmdArgs, env = {}) => {
  const r = spawnSync(cmd, cmdArgs, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    cwd: root,
    env: { ...process.env, ...env },
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
run('npx', ['ng', 'build', '--base-href', './']);
fs.mkdirSync(release, { recursive: true });

if (tool === 'electron') {
  run('npx', ['electron-builder', ...args, `-c.extraMetadata.version=${version}`]);
  // auto-update leftovers nobody needs here
  for (const f of fs.readdirSync(release)) {
    if (f.endsWith('.blockmap') || f === 'builder-debug.yml') fs.rmSync(path.join(release, f));
  }
} else {
  // On macOS Tauri lays the DMG window out by scripting Finder, then waits for Finder to save the
  // layout; on recent macOS that wait can hang with the window left open. CI=true makes Tauri skip
  // the Finder step (the DMG just opens with the default layout). DMG_LAYOUT=1 brings it back.
  const env = process.platform === 'darwin' && !process.env.DMG_LAYOUT ? { CI: 'true' } : {};
  run('npx', ['tauri', 'build', ...args, '--config', JSON.stringify({ version })], env);
  // the bundles live under src-tauri/target/<triple?>/release/bundle/<kind>/; gather them
  const kinds = {
    dmg: /\.dmg$/,
    macos: /\.app$/,
    nsis: /\.exe$/,
    msi: /\.msi$/,
    appimage: /\.AppImage$/,
    deb: /\.deb$/,
    rpm: /\.rpm$/,
  };
  const target = path.join(root, 'src-tauri', 'target');
  const bundleDirs = [];
  const walk = (dir, depth) => {
    if (depth > 3 || !fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      if (e.name === 'bundle') bundleDirs.push(path.join(dir, e.name));
      else if (e.name === 'release' || e.name.includes('-'))
        walk(path.join(dir, e.name), depth + 1);
    }
  };
  walk(target, 0);
  const copied = [];
  for (const bundle of bundleDirs) {
    for (const [kind, match] of Object.entries(kinds)) {
      const dir = path.join(bundle, kind);
      if (!fs.existsSync(dir)) continue;
      for (const f of fs.readdirSync(dir)) {
        // installers carry the version in their name; the bare .app does not, so take it as is
        if (!match.test(f) || (kind !== 'macos' && !f.includes(version))) continue;
        fs.cpSync(path.join(dir, f), path.join(release, f), { recursive: true, force: true });
        copied.push(f);
      }
    }
  }
  console.log(
    copied.length
      ? `\nrelease/: ${copied.join(', ')}`
      : '\nno bundles found under src-tauri/target',
  );
}
