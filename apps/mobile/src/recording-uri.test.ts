import test from 'node:test';
import assert from 'node:assert/strict';
import { isSafeRecordingUri, recordingDirectoryNames } from './recording-uri';

test('recordingDirectoryNames returns Audio for Android and ExpoAudio for iOS', () => {
  assert.deepEqual(recordingDirectoryNames('android'), ['Audio']);
  assert.deepEqual(recordingDirectoryNames('ios'), ['ExpoAudio', 'Audio']);
});

test('isSafeRecordingUri accepts valid Android Audio and iOS ExpoAudio cache URIs including /private/var symlink and rejects traversal or external paths', () => {
  const cacheUri = 'file:///var/mobile/Containers/Data/Application/1234/Library/Caches/';
  assert.equal(
    isSafeRecordingUri(cacheUri, 'file:///var/mobile/Containers/Data/Application/1234/Library/Caches/ExpoAudio/recording-550e8400-e29b-41d4-a716-446655440000.m4a'),
    true,
  );
  assert.equal(
    isSafeRecordingUri(cacheUri, 'file:///private/var/mobile/Containers/Data/Application/1234/Library/Caches/ExpoAudio/recording-550e8400-e29b-41d4-a716-446655440000.m4a'),
    true,
  );
  assert.equal(
    isSafeRecordingUri(cacheUri, 'file:///var/mobile/Containers/Data/Application/1234/Library/Caches/Audio/recording-550e8400-e29b-41d4-a716-446655440000.m4a'),
    true,
  );
  for (const unsafe of [
    '',
    'file:///var/mobile/Containers/Data/Application/1234/Library/Caches/ExpoAudio/../secret.m4a',
    'file:///var/mobile/Containers/Data/Application/1234/Library/Caches/ExpoAudio/other-file.m4a',
    'file:///var/mobile/Containers/Data/Application/1234/Documents/ExpoAudio/recording-123.m4a',
    'file:///var/mobile/Containers/Data/Application/1234/Library/Caches/ExpoAudio/recording-123.m4a?token=abc',
    'https://example.com/ExpoAudio/recording-123.m4a',
  ]) {
    assert.equal(isSafeRecordingUri(cacheUri, unsafe), false, unsafe);
  }
});
