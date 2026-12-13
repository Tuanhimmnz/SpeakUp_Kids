const { withAndroidManifest, withAppBuildGradle, withDangerousMod, withEntitlementsPlist, withInfoPlist } = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');

function validateBuildApiBase(value) {
  if (value === undefined) return;
  let url;
  try { url = new URL(value); }
  catch { throw new Error('INVALID_API_BASE'); }
  if (value !== value.trim() || url.username || url.password || url.search || url.hash || !/^\/v1\/?$/.test(url.pathname)) throw new Error('INVALID_API_BASE');
  const host = url.hostname;
  const octets = /^\d+\.\d+\.\d+\.\d+$/.test(host) ? host.split('.').map(Number) : [];
  const loopback = host === 'localhost' || host === '[::1]' || octets[0] === 127;
  const privateAddress = octets[0] === 10 || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) || (octets[0] === 192 && octets[1] === 168);
  const localName = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.local$/.test(host);
  if (!loopback && !privateAddress && !localName) throw new Error('LOCAL_API_REQUIRED');
  const allowInsecureLan = process.env.EXPO_PUBLIC_ALLOW_INSECURE_LAN === '1' && (privateAddress || localName) && url.protocol === 'http:';
  if (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:') && !allowInsecureLan) throw new Error('HTTPS_API_REQUIRED');
}

function applyIosInfoPlistPrivacy(plist) {
  plist.NSMicrophoneUsageDescription = plist.NSMicrophoneUsageDescription || 'SpeakUp cần mic khi bạn chủ động luyện nói.';
  plist.NSLocalNetworkUsageDescription = plist.NSLocalNetworkUsageDescription || 'SpeakUp kết nối máy chủ luyện nói trong mạng nội bộ do người lớn quản lý.';
  plist.NSAppTransportSecurity = {
    ...(typeof plist.NSAppTransportSecurity === 'object' && plist.NSAppTransportSecurity !== null ? plist.NSAppTransportSecurity : {}),
    NSAllowsArbitraryLoads: false,
    NSAllowsLocalNetworking: true,
  };
  delete plist.UIBackgroundModes;
  return plist;
}

function applyIosEntitlementsPrivacy(entitlements) {
  delete entitlements['com.apple.developer.icloud-container-identifiers'];
  delete entitlements['com.apple.developer.ubiquity-kvstore-identifier'];
  delete entitlements['com.apple.developer.associated-domains'];
  return entitlements;
}

function withLocalPrivacy(config) {
  validateBuildApiBase(process.env.EXPO_PUBLIC_API_BASE_URL);
  config = withInfoPlist(config, value => {
    applyIosInfoPlistPrivacy(value.modResults);
    return value;
  });
  config = withEntitlementsPlist(config, value => {
    applyIosEntitlementsPrivacy(value.modResults);
    return value;
  });
  config = withAppBuildGradle(config, value => {
    if (!value.modResults.contents.includes('CMAKE_OBJECT_PATH_MAX')) {
      value.modResults.contents = value.modResults.contents.replace('defaultConfig {', 'defaultConfig {\n        externalNativeBuild { cmake { arguments "-DCMAKE_OBJECT_PATH_MAX=240" } }');
    }
    if (!value.modResults.contents.includes('buildStagingDirectory')) {
      value.modResults.contents = value.modResults.contents.replace('android {', 'android {\n    externalNativeBuild { cmake { buildStagingDirectory (System.getenv("SPEAKUP_CXX_DIR") ?: "' + require('node:path').resolve(__dirname, '../../../.local/cxx').replaceAll('\\', '/') + '") } }');
    }
    return value;
  });
  config = withAndroidManifest(config, value => {
    const application = value.modResults.manifest.application[0].$;
    application['android:allowBackup'] = 'false';
    application['android:networkSecurityConfig'] = '@xml/network_security_config';
    return value;
  });
  return withDangerousMod(config, ['android', async value => {
    const directory = path.join(value.modRequest.platformProjectRoot, 'app/src/main/res/xml');
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(path.join(directory, 'network_security_config.xml'), '<?xml version="1.0" encoding="utf-8"?><network-security-config><base-config cleartextTrafficPermitted="false"/><domain-config cleartextTrafficPermitted="true"><domain includeSubdomains="false">127.0.0.1</domain><domain includeSubdomains="false">localhost</domain></domain-config></network-security-config>');
    return value;
  }]);
}

withLocalPrivacy.applyIosInfoPlistPrivacy = applyIosInfoPlistPrivacy;
withLocalPrivacy.applyIosEntitlementsPrivacy = applyIosEntitlementsPrivacy;
module.exports = withLocalPrivacy;
