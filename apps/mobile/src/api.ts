import { fetch } from 'expo/fetch';
import { Directory, File, Paths } from 'expo-file-system';
import { MAX_AUDIO_BYTES } from '@speakup/contracts';
import type { Gateway } from './practice';
import { normalizeMobileCatalogRequestPath, resolveApiBase } from './api-base';
import {
  classifyMobileHttpStatusErrorCode,
  parseMobileGatewayResponsePayload,
} from './messages';
import { RECORDING_SUBDIRS, isSafeRecordingUri } from './recording-uri';

export { classifyMobileHttpStatusErrorCode, parseMobileGatewayResponsePayload };

export const API_BASE = resolveApiBase(process.env.EXPO_PUBLIC_API_BASE_URL);

export function removeRecording(uri: string) {
  const file = new File(uri);
  if (!isSafeRecordingUri(Paths.cache.uri, file.uri)) throw new Error('UNSAFE_RECORDING_PATH');
  if (file.exists) file.delete();
}

export function clearRecordings() {
  for (const subdir of RECORDING_SUBDIRS) {
    const directory = new Directory(Paths.cache, subdir);
    if (!directory.exists) continue;
    for (const entry of directory.list()) {
      if (entry instanceof File && isSafeRecordingUri(Paths.cache.uri, entry.uri)) {
        removeRecording(entry.uri);
      }
    }
  }
}

export function gateway(token: string): Gateway {
  return { async request(path, method = 'GET', body, extra = {}, signal) {
    const control = new AbortController();
    const timeout = setTimeout(() => control.abort(), 20000);
    const onAbort = () => control.abort();
    if (signal) {
      if (signal.aborted) {
        clearTimeout(timeout);
        throw new Error('NETWORK_UNAVAILABLE');
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      let payload: string | Uint8Array<ArrayBuffer> | undefined;
      let contentType = 'application/json';
      if (body && typeof body === 'object' && 'recordingUri' in body) {
        const file = new File(String(body.recordingUri));
        if (!isSafeRecordingUri(Paths.cache.uri, file.uri) || !file.exists) throw new Error('RECORDING_DISCARDED');
        if (file.size < 1) throw new Error('INVALID_AUDIO');
        if (file.size > MAX_AUDIO_BYTES) throw new Error('PAYLOAD_TOO_LARGE');
        payload = await file.bytes(); contentType = 'audio/mp4';
      } else if (body !== undefined) payload = JSON.stringify(body);
      const effectivePath = normalizeMobileCatalogRequestPath(path, method);
      const response = await fetch(API_BASE + effectivePath, { method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), 'Content-Type': contentType, ...extra }, body: payload, signal: control.signal, redirect: 'error' });
      let rawBodyText = '';
      try {
        rawBodyText = await response.text();
      } catch {
        if (!response.ok) {
          throw new Error(classifyMobileHttpStatusErrorCode(response.status));
        }
        throw new Error('NETWORK_UNAVAILABLE');
      }
      return parseMobileGatewayResponsePayload({
        ok: response.ok,
        status: response.status,
        rawBodyText,
      });
    } catch (error) {
      if (error instanceof Error && /^[A-Z0-9_]+$/.test(error.message)) throw error;
      throw new Error('NETWORK_UNAVAILABLE');
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', onAbort);
    }
  } };
}
