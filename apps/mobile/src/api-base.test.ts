import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_API_BASE, resolveApiBase } from './api-base';

test('default API preserves Android USB and same-host iOS simulator loopback', () => {
  assert.equal(resolveApiBase(undefined), 'http://127.0.0.1:4000/v1');
  assert.equal(DEFAULT_API_BASE, 'http://127.0.0.1:4000/v1');
});

test('loopback URL accepts HTTP without a global cleartext exception', () => {
  for (const host of ['127.0.0.1', 'localhost', '[::1]']) assert.equal(resolveApiBase('http://' + host + ':4000/v1/'), 'http://' + host + ':4000/v1');
});

test('iPhone may use an explicitly configured HTTPS private server', () => {
  for (const host of ['10.0.0.8', '172.16.0.8', '172.31.255.254', '192.168.1.8', 'speakup.local']) assert.equal(resolveApiBase('https://' + host + ':4443/v1/'), 'https://' + host + ':4443/v1');
});

test('private network traffic cannot use cleartext by default (Option A HTTPS default)', () => {
  for (const value of ['http://192.168.1.8:4000/v1', 'http://speakup.local/v1', 'ftp://127.0.0.1/v1']) assert.throws(() => resolveApiBase(value, { allowInsecureLan: false }), { message: 'HTTPS_API_REQUIRED' });
});

test('private network traffic allows HTTP LAN only when allowInsecureLan flag is explicitly enabled (Option B fallback)', () => {
  for (const host of ['10.0.0.8', '172.16.0.8', '192.168.1.8', 'speakup.local']) {
    assert.equal(resolveApiBase('http://' + host + ':4000/v1/', { allowInsecureLan: true }), 'http://' + host + ':4000/v1');
  }
  assert.throws(() => resolveApiBase('http://example.com:4000/v1', { allowInsecureLan: true }), { message: 'LOCAL_API_REQUIRED' });
});

test('public endpoints and cloud tunnels cannot receive practice data', () => {
  for (const host of ['example.com', 'demo.ngrok.app', '8.8.8.8', '172.32.0.8', '192.169.1.8', 'localhost.example.com', 'speakup.local.example.com', '0.0.0.0']) assert.throws(() => resolveApiBase('https://' + host + '/v1'), { message: 'LOCAL_API_REQUIRED' });
});

test('credentials, query strings, fragments and alternate paths are invalid configuration', () => {
  for (const value of ['', 'not-a-url', ' http://localhost/v1', 'http://localhost/v1 ', 'http://user:secret@localhost/v1', 'http://localhost/v1?token=secret', 'http://localhost/v1#fragment', 'http://localhost', 'http://localhost/v2', 'http://localhost/v1/children']) assert.throws(() => resolveApiBase(value), { message: 'INVALID_API_BASE' });
});
