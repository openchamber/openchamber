const { Arch } = require('electron-builder');
const { stageSpeechNativePackages } = require('./speech-native-packages.cjs');

module.exports = (context) => stageSpeechNativePackages({
  platform: context.electronPlatformName,
  arch: Arch[context.arch],
});
