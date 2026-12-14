#!/usr/bin/env node
// Fails when the committed AndroidManifest.xml differs from what `expo prebuild` makes from app.json and the config plugins (G-A1).
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Run as a script, so the script's own path gives the repo root.
const here = path.dirname(path.resolve(process.argv[1]));
const root = path.resolve(here, '..');
const MANIFEST = 'android/app/src/main/AndroidManifest.xml';
// Drift that predates this check and waits on a decision (spec D-4); only new drift fails. Refresh with --write-baseline.
const BASELINE = path.join(here, 'android-manifest-baseline.json');
const writeBaseline = process.argv.includes('--write-baseline');

// Prebuild runs on a copy of the tracked files, so the committed android/ folder is never touched.
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'manifest-check-'));
try {
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  for (const file of tracked) {
    if (file.startsWith('android/') || file.startsWith('ios/')) continue;
    const to = path.join(work, file);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(root, file), to);
  }
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(work, 'node_modules'), 'dir');
  execFileSync('npx', ['expo', 'prebuild', '--platform', 'android', '--no-install'], {
    cwd: work,
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, CI: '1', EXPO_NO_TELEMETRY: '1' },
  });

  const normalize = (xml) => xml.replace(/\r\n/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
  const committed = normalize(fs.readFileSync(path.join(root, MANIFEST), 'utf8'));
  const generated = normalize(fs.readFileSync(path.join(work, MANIFEST), 'utf8'));
  const known = fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, 'utf8')) : { only_in_prebuild: [], only_in_android: [] };
  const allMissing = generated.filter((l) => !committed.includes(l));
  const allExtra = committed.filter((l) => !generated.includes(l));
  if (writeBaseline) {
    fs.writeFileSync(BASELINE, `${JSON.stringify({ only_in_prebuild: allMissing, only_in_android: allExtra }, null, 2)}\n`);
    console.log(`Wrote ${allMissing.length + allExtra.length} known differences to ${path.relative(root, BASELINE)}.`);
    process.exit(0);
  }
  const missing = allMissing.filter((l) => !known.only_in_prebuild.includes(l));
  const extra = allExtra.filter((l) => !known.only_in_android.includes(l));
  if (missing.length || extra.length) {
    console.error(`${MANIFEST} has drifted from the config plugins.`);
    for (const l of missing) console.error(`  only in prebuild:  ${l}`);
    for (const l of extra) console.error(`  only in android/:  ${l}`);
    console.error('Make the change in app.json or a plugin and in android/, so the next prebuild keeps it.');
    process.exit(1);
  }
  const baselined = allMissing.length + allExtra.length;
  console.log(`${MANIFEST} matches prebuild${baselined ? ` apart from ${baselined} known differences in the baseline` : ''}.`);
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
