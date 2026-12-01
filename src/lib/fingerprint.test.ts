import test from 'node:test';
import assert from 'node:assert/strict';
import { canonical, fingerprint } from './fingerprint.ts';

test('canonical JSON ignores key order; fingerprints are stable and sensitive', async () => {
  assert.equal(canonical({ b: 1, a: [1, { d: 2, c: 3 }] }), '{"a":[1,{"c":3,"d":2}],"b":1}');
  assert.equal(await fingerprint({ a: 1, b: 2 }), await fingerprint({ b: 2, a: 1 }));
  assert.notEqual(await fingerprint({ a: 1 }), await fingerprint({ a: 1.0001 }));
  assert.equal((await fingerprint('abc')).length, 64);
  assert.equal(await fingerprint('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
