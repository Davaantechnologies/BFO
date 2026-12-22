import test from 'node:test';
import assert from 'node:assert/strict';
import { hasRequiredAuthIdentity } from '../src/lib/member-provisioning';

test('allows a linked Supabase Auth profile', () => {
  assert.equal(hasRequiredAuthIdentity('supabase', { auth_user_id: '29ff4000-1d85-4a2b-86a5-7fea5bdbad35' }), true);
});

test('blocks missing or empty Supabase Auth mappings', () => {
  assert.equal(hasRequiredAuthIdentity('supabase', null), false);
  assert.equal(hasRequiredAuthIdentity('supabase', { auth_user_id: null }), false);
  assert.equal(hasRequiredAuthIdentity('supabase', { auth_user_id: '  ' }), false);
});

test('preserves legacy local-account provisioning outside Supabase Auth mode', () => {
  assert.equal(hasRequiredAuthIdentity('legacy', null), true);
  assert.equal(hasRequiredAuthIdentity(undefined, undefined), true);
});
