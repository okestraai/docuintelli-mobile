// Android phone alerts need the Firebase file. It is a secret file on Expo, never in this repo.
module.exports = ({ config }) => {
  const firebaseFile = process.env.GOOGLE_SERVICES_JSON;
  // Without it the app still builds and runs, but no alert ever reaches an Android phone.
  if (!firebaseFile && process.env.EAS_BUILD_PLATFORM === 'android') {
    throw new Error('GOOGLE_SERVICES_JSON is missing on Expo, so Android phone alerts would not work.');
  }
  return firebaseFile
    ? { ...config, android: { ...config.android, googleServicesFile: firebaseFile } }
    : config;
};
