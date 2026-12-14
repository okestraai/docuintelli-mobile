// Android settings the generated project must keep: no backups, certificate pinning, narrow storage access, release signing and minification.
const { withAndroidManifest, withAppBuildGradle, withDangerousMod, withGradleProperties } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const STORAGE = ['android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE'];

function withManifestHardening(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    const app = manifest.application[0];
    app.$['android:allowBackup'] = 'false';
    app.$['android:networkSecurityConfig'] = '@xml/network_security_config';
    // Storage permissions only matter before Android 13; newer versions use the system pickers.
    for (const perm of manifest['uses-permission'] ?? []) {
      if (STORAGE.includes(perm.$['android:name'])) perm.$['android:maxSdkVersion'] = '32';
    }
    // A SIM or network change must not rebuild the screen: a rebuild during startup leaves it blank.
    const main = (app.activity ?? []).find((a) => a.$['android:name'] === '.MainActivity');
    if (!main) throw new Error('withAndroidHardening: MainActivity not found in AndroidManifest.xml');
    const changes = (main.$['android:configChanges'] ?? '').split('|').filter(Boolean);
    for (const c of ['mcc', 'mnc']) if (!changes.includes(c)) changes.push(c);
    main.$['android:configChanges'] = changes.join('|');
    return cfg;
  });
}

function withNetworkSecurityFile(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const dir = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/res/xml');
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(path.join(cfg.modRequest.projectRoot, 'plugins/android/network_security_config.xml'), path.join(dir, 'network_security_config.xml'));
      return cfg;
    },
  ]);
}

const RELEASE_SIGNING = `        release {
            def ksFile = System.getenv('KEYSTORE_PATH') ?: findProperty('DOCUINTELLI_KEYSTORE_FILE') ?: false
            if (ksFile) {
                storeFile file(ksFile)
                storePassword System.getenv('KEYSTORE_PASSWORD') ?: findProperty('DOCUINTELLI_KEYSTORE_PASSWORD') ?: ''
                keyAlias System.getenv('KEY_ALIAS') ?: findProperty('DOCUINTELLI_KEY_ALIAS') ?: 'docuintelli'
                keyPassword System.getenv('KEY_PASSWORD') ?: findProperty('DOCUINTELLI_KEY_PASSWORD') ?: ''
            }
        }
`;

// Local release builds sign with the keystore named in the environment; EAS builds bring their own credentials.
function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let gradle = cfg.modResults.contents;
    if (gradle.includes("System.getenv('KEYSTORE_PATH')")) return cfg;
    const debugBlock = /(signingConfigs \{\s*debug \{[^}]*\}\n)/;
    if (!debugBlock.test(gradle)) throw new Error('withAndroidHardening: signingConfigs block not found in app/build.gradle');
    gradle = gradle.replace(debugBlock, `$1${RELEASE_SIGNING}`);
    const releaseUse = /(buildTypes \{[\s\S]*?release \{[\s\S]*?)signingConfig signingConfigs\.debug/;
    if (!releaseUse.test(gradle)) throw new Error('withAndroidHardening: release signingConfig not found in app/build.gradle');
    gradle = gradle.replace(releaseUse, '$1signingConfig signingConfigs.release.storeFile ? signingConfigs.release : signingConfigs.debug');
    cfg.modResults.contents = gradle;
    return cfg;
  });
}

function withMinify(config) {
  return withGradleProperties(config, (cfg) => {
    const key = 'android.enableMinifyInReleaseBuilds';
    cfg.modResults = cfg.modResults.filter((p) => !(p.type === 'property' && p.key === key));
    cfg.modResults.push({ type: 'property', key, value: 'true' });
    return cfg;
  });
}

module.exports = (config) => withMinify(withReleaseSigning(withNetworkSecurityFile(withManifestHardening(config))));
