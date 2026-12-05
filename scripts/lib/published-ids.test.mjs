import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkPublishedIds } from './published-ids.ts'

test('a new release can add places but cannot orphan or duplicate a saved ID', () => {
  checkPublishedIds(['new', 'old'], ['old'])
  assert.throws(() => checkPublishedIds(['new'], ['old']), /Missing published place IDs: old/)
  assert.throws(() => checkPublishedIds(['old', 'old'], ['old']), /Duplicate place ID/)
})
