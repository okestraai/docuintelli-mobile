const { withMainActivity } = require('expo/config-plugins');

// Expo throws away an intent that arrives while the app is still loading. That happens when Android has closed
// the app for memory and the person then taps an alert, so hold the intent until the app can take it.
const MARK = '// held-launch-intent';
const IMPORTS = [
  'import android.content.Intent',
  'import com.facebook.react.ReactApplication',
  'import com.facebook.react.ReactInstanceEventListener',
  'import com.facebook.react.bridge.ReactContext',
];
const METHOD = `
  ${MARK}
  override fun onNewIntent(intent: Intent) {
    val host = (application as ReactApplication).reactHost
    if (host == null || host.currentReactContext != null) {
      super.onNewIntent(intent)
      return
    }
    host.addReactInstanceEventListener(object : ReactInstanceEventListener {
      override fun onReactContextInitialized(context: ReactContext) {
        host.removeReactInstanceEventListener(this)
        runOnUiThread { if (!isDestroyed) super@MainActivity.onNewIntent(intent) }
      }
    })
  }
`;

function holdLaunchIntent(source) {
  if (source.includes(MARK)) return source;
  if (/fun onNewIntent\(/.test(source)) throw new Error('withHeldLaunchIntent: MainActivity already has onNewIntent');
  const missing = IMPORTS.filter((line) => !source.includes(`${line}\n`));
  const withImports = source.replace(/^package .*\n/m, (line) => `${line}\n${missing.join('\n')}\n`);
  const out = withImports.replace(/class MainActivity\b[^{]*\{\n/, (line) => `${line}${METHOD}`);
  if (!out.includes(MARK) || !missing.every((line) => out.includes(line))) {
    throw new Error('withHeldLaunchIntent: MainActivity has an unexpected shape');
  }
  return out;
}

module.exports = function withHeldLaunchIntent(config) {
  return withMainActivity(config, (cfg) => {
    cfg.modResults.contents = holdLaunchIntent(cfg.modResults.contents);
    return cfg;
  });
};
module.exports.holdLaunchIntent = holdLaunchIntent;
