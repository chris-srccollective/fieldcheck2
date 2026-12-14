// Default Expo config. When FC_PREVIEW=1 (browser preview build), expo-router is swapped
// for a small shim so the preview runs inside a sandboxed page.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);

if (process.env.FC_PREVIEW === '1') {
  const shim = path.resolve(__dirname, 'preview/router-shim.ts');
  const upstream = config.resolver.resolveRequest;
  config.resolver.resolveRequest = (context, moduleName, platform) => {
    if (moduleName === 'expo-router') return { type: 'sourceFile', filePath: shim };
    return upstream ? upstream(context, moduleName, platform) : context.resolveRequest(context, moduleName, platform);
  };
}

module.exports = config;
