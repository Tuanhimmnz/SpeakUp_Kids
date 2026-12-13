import test from 'node:test';
import assert from 'node:assert/strict';
import withLocalPrivacy from '../plugins/withLocalPrivacy.cjs';

test('build-time privacy plugin rejects empty or public EXPO_PUBLIC_API_BASE_URL before native bundle runs', () => {
  const previous = process.env.EXPO_PUBLIC_API_BASE_URL;
  try {
    for (const invalid of ['', 'not-a-url', 'http://user:pass@localhost:4000/v1', 'http://localhost:4000/v2']) {
      process.env.EXPO_PUBLIC_API_BASE_URL = invalid;
      assert.throws(() => withLocalPrivacy({ name: 'SpeakUp Kids', slug: 'speakup-kids' }), { message: 'INVALID_API_BASE' });
    }
    for (const nonLocal of ['https://example.com/v1', 'https://demo.ngrok.app/v1', 'https://0.0.0.0/v1']) {
      process.env.EXPO_PUBLIC_API_BASE_URL = nonLocal;
      assert.throws(() => withLocalPrivacy({ name: 'SpeakUp Kids', slug: 'speakup-kids' }), { message: 'LOCAL_API_REQUIRED' });
    }
    delete process.env.EXPO_PUBLIC_ALLOW_INSECURE_LAN;
    process.env.EXPO_PUBLIC_API_BASE_URL = 'http://192.168.1.10:4000/v1';
    assert.throws(() => withLocalPrivacy({ name: 'SpeakUp Kids', slug: 'speakup-kids' }), { message: 'HTTPS_API_REQUIRED' });
  } finally {
    delete process.env.EXPO_PUBLIC_ALLOW_INSECURE_LAN;
    if (previous === undefined) delete process.env.EXPO_PUBLIC_API_BASE_URL;
    else process.env.EXPO_PUBLIC_API_BASE_URL = previous;
  }
});

test('iOS privacy plist and entitlements helpers strip background modes and cloud entitlements', () => {
  const plist = withLocalPrivacy.applyIosInfoPlistPrivacy({
    UIBackgroundModes: ['audio'],
    NSAppTransportSecurity: { NSAllowsArbitraryLoads: true },
  });
  assert.equal(plist.UIBackgroundModes, undefined);
  assert.deepEqual(plist.NSAppTransportSecurity, {
    NSAllowsArbitraryLoads: false,
    NSAllowsLocalNetworking: true,
  });
  assert.equal(typeof plist.NSMicrophoneUsageDescription, 'string');
  assert.equal(typeof plist.NSLocalNetworkUsageDescription, 'string');

  const entitlements = withLocalPrivacy.applyIosEntitlementsPrivacy({
    'com.apple.developer.icloud-container-identifiers': ['iCloud.test'],
    'com.apple.developer.ubiquity-kvstore-identifier': 'kv.test',
    'com.apple.developer.associated-domains': ['applinks:example.com'],
  });
  assert.deepEqual(entitlements, {});
});
