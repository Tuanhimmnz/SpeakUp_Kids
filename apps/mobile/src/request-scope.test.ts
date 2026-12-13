import assert from 'node:assert/strict';
import test from 'node:test';
import { RequestScope } from './request-scope';

test('late authentication cannot repopulate state after background and resume', async () => {
  const scope = new RequestScope();
  const current = scope.capture();
  let release!: (value: string) => void;
  let displayed = '';
  const delayed = new Promise<string>(resolve => { release = resolve; }).then(value => { if (current()) displayed = value; });
  scope.suspend(); scope.resume();
  release('synthetic-account'); await delayed;
  assert.equal(displayed, '');
  assert.equal(scope.capture()(), true);
});

test('switching profile invalidates an older report and does not invalidate the new one', () => {
  const scope = new RequestScope();
  const previous = scope.capture();
  scope.invalidate();
  const next = scope.capture();
  assert.equal(previous(), false); assert.equal(next(), true);
});

test('background requests remain invalid after resume and cannot clear a newer pending state', () => {
  const scope = new RequestScope();
  scope.suspend(); const background = scope.capture();
  assert.equal(background(), false);
  scope.resume(); const next = scope.capture();
  assert.equal(background(), false); assert.equal(next(), true);
  scope.suspend(); assert.equal(next(), false);
});
