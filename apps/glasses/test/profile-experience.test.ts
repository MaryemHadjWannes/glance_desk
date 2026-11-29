import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contextProfiles } from '@glance/shared'
import { preferences, profiles, roleGuide, spaces } from '../src/companion/profiles'

test('all seven profiles have distinct goals and valid read-only shortcuts', () => {
  const guides = contextProfiles.map(roleGuide)
  assert.equal(new Set(guides.map(guide => guide.goal)).size, contextProfiles.length)
  for (const guide of guides) {
    assert.equal(guide.shortcuts.length, 3)
    assert.ok(guide.shortcuts.every(space => Object.hasOwn(spaces, space)))
  }
})

test('every role can select any of the six spaces and preserve personal shortcuts', () => {
  for (const role of contextProfiles) {
    for (const space of Object.keys(spaces)) {
      const prefs = preferences(role, { space, commands: ['daily brief'] })
      assert.equal(prefs.space, space)
      assert.equal(prefs.label, profiles[role].label)
      assert.deepEqual(prefs.commands, ['daily brief'])
    }
  }
  assert.deepEqual(roleGuide('unknown'), roleGuide('manager'))
})
