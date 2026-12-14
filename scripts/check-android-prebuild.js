#!/usr/bin/env node
// Generates the Android project from app.json and the plugins, and fails if any setting the app relies on is missing.
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Run as a script, so the script's own path gives the repo root.
const root = path.resolve(path.dirname(path.resolve(process.argv[1])), '..');
const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8')).expo;

const REQUIRED = {
  'app/src/main/AndroidManifest.xml': [
    ['backups off', 'android:allowBackup="false"'],
    ['certificate pinning', 'android:networkSecurityConfig="@xml/network_security_config"'],
    ['update URL from app.json', `android:value="${app.updates.url}"`],
    ['share entry alias (A-13)', 'android:name=".ShareEntry"'],
    ['text selection entry', 'android.intent.action.PROCESS_TEXT'],
    ['pinned share entry (G-A5)', 'android:resource="@xml/share_targets"'],
    ['microphone blocked', 'android:name="android.permission.RECORD_AUDIO" tools:node="remove"'],
    ['overlay blocked', 'android:name="android.permission.SYSTEM_ALERT_WINDOW" tools:node="remove"'],
    ['https app links', 'android:host="docuintelli.com"'],
    ['SIM change keeps the screen', 'uiMode|mcc|mnc"'],
  ],
  'app/src/main/res/xml/share_targets.xml': [['share target on the alias', 'android:targetClass="com.docuintelli.app.ShareEntry"']],
  'app/src/main/res/xml/network_security_config.xml': [['pinned domain', '<domain includeSubdomains="false">docuintelli.com</domain>']],
  'app/build.gradle': [['release signing from the environment', "System.getenv('KEYSTORE_PATH')"]],
  'gradle.properties': [['release minification', 'android.enableMinifyInReleaseBuilds=true']],
};

// Prebuild runs on a copy of the tracked files, so nothing local leaks in.
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'prebuild-check-'));
try {
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  for (const file of tracked) {
    const from = path.join(root, file);
    if (!fs.existsSync(from)) continue;
    const to = path.join(work, file);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  }
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(work, 'node_modules'), 'dir');
  execFileSync('npx', ['expo', 'prebuild', '--platform', 'android', '--no-install'], {
    cwd: work,
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, CI: '1', EXPO_NO_TELEMETRY: '1' },
  });

  const missing = [];
  for (const [file, checks] of Object.entries(REQUIRED)) {
    const full = path.join(work, 'android', file);
    const text = fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : '';
    for (const [what, needle] of checks) if (!text.includes(needle)) missing.push(`${what} (${file})`);
  }
  if (missing.length) {
    console.error('The generated Android project is missing:');
    for (const m of missing) console.error(`  ${m}`);
    console.error('Fix app.json or the plugin that sets it; android/ is generated and not committed.');
    process.exit(1);
  }
  console.log(`Generated Android project has all ${Object.values(REQUIRED).flat().length} required settings.`);
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
