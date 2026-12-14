import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withUtf8 } from './env.ts';

test('UTF-8 yerel ayarı yoksa eklenir, varsa dokunulmaz', () => {
  assert.equal(withUtf8({}).LANG, 'en_US.UTF-8');
  assert.equal(withUtf8({ LANG: 'C' }).LC_CTYPE, 'en_US.UTF-8');
  const tr = { LANG: 'tr_TR.UTF-8' };
  assert.deepEqual(withUtf8(tr), tr);
  assert.deepEqual(withUtf8({ LC_ALL: 'en_GB.utf8' }), { LC_ALL: 'en_GB.utf8' });
});
