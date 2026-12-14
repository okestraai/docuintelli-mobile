// Adds "Explain with DocuIntelli" to Android's text-selection menu and moves the share filters onto a switchable alias.
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const ACTIVITY = '.ProcessTextActivity';
const LABEL = 'Explain with DocuIntelli';
const ALIAS = '.ShareEntry';
const SHARE_ACTIONS = ['android.intent.action.SEND', 'android.intent.action.SEND_MULTIPLE'];

function withProcessTextActivity(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application[0];
    app.activity = (app.activity ?? []).filter((a) => a.$['android:name'] !== ACTIVITY);
    app.activity.push({
      $: {
        'android:name': ACTIVITY,
        'android:label': LABEL,
        'android:exported': 'true',
        'android:excludeFromRecents': 'true',
        'android:noHistory': 'true',
        'android:theme': '@android:style/Theme.Translucent.NoTitleBar',
      },
      'intent-filter': [
        {
          action: [{ $: { 'android:name': 'android.intent.action.PROCESS_TEXT' } }],
          category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
          data: [{ $: { 'android:mimeType': 'text/plain' } }],
        },
      ],
    });
    return cfg;
  });
}

const isShareFilter = (f) => (f.action ?? []).some((a) => SHARE_ACTIONS.includes(a.$['android:name']));

// The alias lets the app hide itself from the share menu at runtime when Explain is switched off (A-13).
function withShareAlias(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application[0];
    const main = (app.activity ?? []).find((a) => a.$['android:name'] === '.MainActivity');
    const moved = (main?.['intent-filter'] ?? []).filter(isShareFilter);
    if (main) main['intent-filter'] = (main['intent-filter'] ?? []).filter((f) => !isShareFilter(f));
    const existing = (app['activity-alias'] ?? []).find((a) => a.$['android:name'] === ALIAS);
    const filters = [...(existing?.['intent-filter'] ?? []), ...moved];
    app['activity-alias'] = (app['activity-alias'] ?? []).filter((a) => a.$['android:name'] !== ALIAS);
    if (filters.length) {
      app['activity-alias'].push({ $: { 'android:name': ALIAS, 'android:targetActivity': '.MainActivity', 'android:exported': 'true' }, 'intent-filter': filters });
    }
    return cfg;
  });
}

function withProcessTextSource(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const pkg = cfg.android.package;
      const dir = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/java', ...pkg.split('.'));
      const source = fs.readFileSync(require.resolve('./ProcessTextActivity.kt'), 'utf8').replace(/^package .*$/m, `package ${pkg}`);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'ProcessTextActivity.kt'), source);
      return cfg;
    },
  ]);
}

module.exports = (config) => withShareAlias(withProcessTextSource(withProcessTextActivity(config)));
