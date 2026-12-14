// A webmail's session headers (Gmail's x-gmail-btai / xsrf token) belong to the whole session, not to the path
// they were seen on. Replay prefers the copy kept for the exact path, so a fresh capture on another path left the
// search path with its stale copy: the session was renewed and the search still refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeCapture } from '../src/lib/authstore.js';

const T = '2026-01-01T00:00:00.000Z';

test('a session-wide header captured on one path refreshes every path that carries it', () => {
  const prev = { merged: { 'x-btai': 'old', accept: '*/*' }, byPath: { '/sync/bv': { 'x-btai': 'old', 'content-type': 'a' }, '/other': { accept: 'x' } }, ctx: {}, at: {} };
  const cur = mergeCapture(prev, '/sync/s', { 'x-btai': 'new' }, T, ['x-btai']);
  assert.equal(cur.merged['x-btai'], 'new');
  assert.equal(cur.byPath['/sync/s']['x-btai'], 'new');
  assert.equal(cur.byPath['/sync/bv']['x-btai'], 'new', 'the search path no longer keeps its stale copy');
  assert.equal(cur.byPath['/sync/bv']['content-type'], 'a', 'its own other headers stay');
  assert.ok(!('x-btai' in cur.byPath['/other']), 'a path that never carried it is not given it');
});

test('without session-wide headers, capture stays per path, as before', () => {
  const prev = { merged: {}, byPath: { '/a': { authorization: 'A' } }, ctx: {}, at: {} };
  const cur = mergeCapture(prev, '/b', { authorization: 'B' }, T);
  assert.equal(cur.byPath['/a'].authorization, 'A');
  assert.equal(cur.byPath['/b'].authorization, 'B');
  assert.equal(cur.merged.authorization, 'B');
  assert.equal(cur.at['/b'], T); assert.equal(cur.at.__merged, T);
});

test('a first capture starts from nothing', () => {
  const cur = mergeCapture(null, '/p', { h: '1' }, T, ['h']);
  assert.deepEqual(cur.byPath, { '/p': { h: '1' } });
});
