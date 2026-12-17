/**
 * Automated tests for the Phase 5 status cards (CHG-0007).
 * Run: npm run test:status-cards
 *
 * Item statuses here stand in for what the compliance_items_with_status view
 * returns from each item's dates.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarizeStatusCard, type StatusCardItem } from '../src/utils/statusCard.ts'

const item = (id: string, status: StatusCardItem['status'], due_date: string | null, extra: Partial<StatusCardItem> = {}): StatusCardItem => ({
  id,
  title: id,
  status,
  due_date,
  needs_date: false,
  owner_user_id: `${id}-owner`,
  ...extra
})

test('no linked items: says so instead of claiming Current', () => {
  const result = summarizeStatusCard([])
  assert.equal(result.state, 'no_items')
  assert.equal(result.nextItem, null)
})

test('PCI: both items far out is Current, next due is the earlier one with its owner', () => {
  const result = summarizeStatusCard([
    item('attestation', 'current', '2027-10-01'),
    item('scan', 'current', '2027-07-01')
  ])
  assert.equal(result.state, 'current')
  assert.equal(result.nextItem?.id, 'scan')
  assert.equal(result.nextItem?.owner_user_id, 'scan-owner')
})

test('PCI: moving the scan due date inside 90 days flips the card to Due Soon', () => {
  const result = summarizeStatusCard([
    item('attestation', 'current', '2027-10-01'),
    item('scan', 'due_soon', '2027-01-15')
  ])
  assert.equal(result.state, 'due_soon')
  assert.equal(result.nextItem?.id, 'scan')
})

test('PCI: a past due date flips the card to Overdue', () => {
  const result = summarizeStatusCard([
    item('attestation', 'due_soon', '2027-02-01'),
    item('scan', 'overdue', '2026-12-16')
  ])
  assert.equal(result.state, 'overdue')
  assert.equal(result.nextItem?.id, 'scan')
})

test('an item without a date shows Needs date, unless another is due soon or overdue', () => {
  const missing = item('scan', 'no_expiration', null, { needs_date: true })
  const one = summarizeStatusCard([missing, item('attestation', 'current', '2027-10-01')])
  assert.equal(one.state, 'needs_date')
  assert.deepEqual(one.missingDates.map(i => i.id), ['scan'])
  assert.equal(one.nextItem?.id, 'attestation')

  const two = summarizeStatusCard([missing, item('attestation', 'due_soon', '2027-01-10')])
  assert.equal(two.state, 'due_soon')
  assert.equal(two.missingDates.length, 1)
})

test('Arizona: the single annual report item drives the card', () => {
  assert.equal(summarizeStatusCard([item('az', 'current', '2027-09-30')]).state, 'current')
  assert.equal(summarizeStatusCard([item('az', 'due_soon', '2027-02-28')]).state, 'due_soon')
  assert.equal(summarizeStatusCard([item('az', 'overdue', '2026-11-30')]).state, 'overdue')
  assert.equal(summarizeStatusCard([item('az', 'no_expiration', null, { needs_date: true })]).state, 'needs_date')
})

test('items that never expire count as current and have no next date', () => {
  const result = summarizeStatusCard([item('bylaws', 'no_expiration', null)])
  assert.equal(result.state, 'current')
  assert.equal(result.nextItem, null)
})
