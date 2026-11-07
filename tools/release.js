// Builds a desktop package with a fresh build-time version: `node tools/release.js electron --mac`
// or `node tools/release.js tauri --target universal-apple-darwin`. Everything after the tool name
// is passed through to electron-builder / tauri.
const { spawnSync } = require('child_process');
const path = require('path');

const [tool, ...args] = process.argv.slice(2);
if (!['electron', 'tauri'].includes(tool)) {
  console.error('usage: node tools/release.js <electron|tauri> [tool args]');
  process.exit(2);
}
const version = require('./stamp.js');
console.log(`Vibe Tycoon ${version}`);

const run = (cmd, cmdArgs) => {
  const r = spawnSync(cmd, cmdArgs, { stdio: 'inherit', shell: process.platform === 'win32', cwd: path.resolve(__dirname, '..') });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
run('npx', ['ng', 'build', '--base-href', './']);
if (tool === 'electron') run('npx', ['electron-builder', ...args, `-c.extraMetadata.version=${version}`]);
else run('npx', ['tauri', 'build', ...args, '--config', JSON.stringify({ version })]);
