/**
 * Automated tests for the Phase 4 reminder rules.
 * Run: npm run test:reminders
 *
 * The "sent" set below stands in for the database's exactly-once rule
 * (unique item + recipient + interval + channel + due date in notification_log).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  daysBetween,
  describeDays,
  itemDueDate,
  planReminders,
  reminderInterval,
  todayIn,
  type PlannedReminder,
  type ReminderItem,
  type ReminderMember
} from './reminderRules.ts'

const ORG = 'org-1'
const member = (id: string, role = 'user', department_ids = ['legal'], extra: Partial<ReminderMember> = {}): ReminderMember => ({
  id, organization_id: ORG, email: `${id}@example.org`, full_name: id, role, is_active: true, is_super_admin: false, department_ids, ...extra
})
const owner = member('owner')
const backup = member('backup')
const admin = member('admin', 'admin', [])
const outsider = member('outsider', 'user', ['hr'])
const members = [owner, backup, admin, outsider]

const item = (extra: Partial<ReminderItem> = {}): ReminderItem => ({
  id: 'item-1', organization_id: ORG, title: 'Worker’s comp policy', department_id: 'legal',
  expiration_date: '2027-03-15', next_due_date: null, does_not_expire: false, admin_only: false,
  owner_user_id: owner.id, backup_owner_user_id: backup.id, ...extra
})

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
const keyOf = (p: PlannedReminder) => [p.item.id, p.recipient.id, p.intervalKey, p.channel, p.dueDate].join('|')

/** One daily run: returns only what is new (not already in `sent`), then records it. */
function runDay(sent: Set<string>, items: ReminderItem[], today: string): PlannedReminder[] {
  const fresh = planReminders(items, members, today).filter(p => !sent.has(keyOf(p)))
  fresh.forEach(p => sent.add(keyOf(p)))
  return fresh
}

test('reminder steps: 90, 60, 30, 14, 7, due date, then weekly overdue', () => {
  assert.equal(reminderInterval(120), null)
  assert.equal(reminderInterval(91), null)
  assert.equal(reminderInterval(90), 'd90')
  assert.equal(reminderInterval(61), 'd90')
  assert.equal(reminderInterval(60), 'd60')
  assert.equal(reminderInterval(45), 'd60')
  assert.equal(reminderInterval(30), 'd30')
  assert.equal(reminderInterval(14), 'd14')
  assert.equal(reminderInterval(7), 'd7')
  assert.equal(reminderInterval(1), 'd7')
  assert.equal(reminderInterval(0), 'due')
  assert.equal(reminderInterval(-1), 'overdue_1')
  assert.equal(reminderInterval(-7), 'overdue_1')
  assert.equal(reminderInterval(-8), 'overdue_8')
  assert.equal(reminderInterval(-15), 'overdue_15')
})

test('each interval triggers exactly one message per person and channel, over a whole countdown', () => {
  const sent = new Set<string>()
  const it = item()
  const all: PlannedReminder[] = []
  for (let offset = -100; offset <= 21; offset++) all.push(...runDay(sent, [it], addDays('2027-03-15', offset)))

  const ownerEmails = all.filter(p => p.recipient.id === owner.id && p.channel === 'email').map(p => p.intervalKey)
  assert.deepEqual(ownerEmails, ['d90', 'd60', 'd30', 'd14', 'd7', 'due', 'overdue_1', 'overdue_8', 'overdue_15'])
  const ownerInApp = all.filter(p => p.recipient.id === owner.id && p.channel === 'in_app').map(p => p.intervalKey)
  assert.deepEqual(ownerInApp, ownerEmails)
})

test('each step is sent on its exact day', () => {
  const sent = new Set<string>()
  const it = item()
  for (const [offset, key] of [[-90, 'd90'], [-60, 'd60'], [-30, 'd30'], [-14, 'd14'], [-7, 'd7'], [0, 'due'], [1, 'overdue_1'], [8, 'overdue_8']] as const) {
    // Fill in the quiet days before this step, then check the step's own day
    const day = addDays('2027-03-15', offset)
    const fresh = runDay(sent, [it], day).filter(p => p.recipient.id === owner.id && p.channel === 'email')
    assert.deepEqual(fresh.map(p => p.intervalKey), [key], `on ${day}`)
  }
})

test('running the job twice the same day sends nothing new', () => {
  const sent = new Set<string>()
  const it = item()
  const first = runDay(sent, [it], '2027-02-13') // 30 days before
  assert.ok(first.length > 0)
  assert.deepEqual(runDay(sent, [it], '2027-02-13'), [])
})

test('before the due date only the owner is notified; overdue escalates to backup owner and admins', () => {
  const before = planReminders([item()], members, '2027-02-13')
  assert.deepEqual([...new Set(before.map(p => p.recipient.id))], [owner.id])

  const overdue = planReminders([item()], members, '2027-03-16')
  const who = (role: string) => overdue.filter(p => p.recipientRole === role).map(p => `${p.recipient.id}:${p.channel}`)
  assert.deepEqual(who('owner'), ['owner:email', 'owner:in_app'])
  assert.deepEqual(who('backup'), ['backup:email', 'backup:in_app'])
  assert.deepEqual(who('admin'), ['admin:admin_summary'])
  assert.ok(overdue.every(p => p.intervalKey === 'overdue_1'))
  assert.ok(!overdue.some(p => p.recipient.id === outsider.id))
})

test('changing the due date resets the cadence', () => {
  const sent = new Set<string>()
  let it = item()
  for (let offset = -100; offset <= 0; offset++) runDay(sent, [it], addDays('2027-03-15', offset))
  // Renewed on the due date: new expiration a year later
  it = item({ expiration_date: '2028-03-15' })
  const all: PlannedReminder[] = []
  for (let offset = -100; offset <= 0; offset++) all.push(...runDay(sent, [it], addDays('2028-03-15', offset)))
  const ownerEmails = all.filter(p => p.recipient.id === owner.id && p.channel === 'email').map(p => p.intervalKey)
  assert.deepEqual(ownerEmails, ['d90', 'd60', 'd30', 'd14', 'd7', 'due'])
})

test('an item added late gets the latest step once, never a backlog', () => {
  const sent = new Set<string>()
  const it = item()
  const firstDay = runDay(sent, [it], '2027-01-29') // 45 days before
  assert.deepEqual(firstDay.filter(p => p.channel === 'email').map(p => p.intervalKey), ['d60'])
  assert.deepEqual(runDay(sent, [it], '2027-01-30'), [])
})

test('items that do not expire, have no date, or no owner send nothing personal', () => {
  assert.deepEqual(planReminders([item({ does_not_expire: true, expiration_date: null })], members, '2027-03-16'), [])
  assert.deepEqual(planReminders([item({ expiration_date: null })], members, '2027-03-16'), [])
  const noOwner = planReminders([item({ owner_user_id: null, backup_owner_user_id: null })], members, '2027-03-16')
  assert.deepEqual(noOwner.map(p => `${p.recipient.id}:${p.channel}`), ['admin:admin_summary'])
})

test('inactive people, people without department access, and non-admins on admin-only items are skipped', () => {
  const inactive = { ...owner, is_active: false }
  assert.deepEqual(planReminders([item()], [inactive, backup, admin], '2027-02-13'), [])

  const noAccess = { ...owner, department_ids: ['hr'] }
  assert.deepEqual(planReminders([item()], [noAccess, backup, admin], '2027-02-13'), [])

  const adminOnly = planReminders([item({ admin_only: true })], members, '2027-03-16')
  assert.deepEqual([...new Set(adminOnly.map(p => p.recipient.id))], [admin.id])
})

test('an admin who owns the item gets the owner reminder, not a duplicate admin summary', () => {
  const plan = planReminders([item({ owner_user_id: admin.id })], members, '2027-03-16')
  assert.deepEqual(plan.filter(p => p.recipient.id === admin.id).map(p => p.channel), ['email', 'in_app'])
})

test('the due date is the earlier of expiration and next due date', () => {
  assert.equal(itemDueDate({ expiration_date: '2027-03-15', next_due_date: '2027-01-15' }), '2027-01-15')
  assert.equal(itemDueDate({ expiration_date: null, next_due_date: '2027-01-15' }), '2027-01-15')
  assert.equal(itemDueDate({ expiration_date: null, next_due_date: null }), null)
})

test('today is Arizona time, and day counts and wording are right', () => {
  // 06:30 UTC on Dec 10 is still Dec 9 in Arizona (UTC-7, no daylight saving)
  assert.equal(todayIn(new Date('2026-12-10T06:30:00Z')), '2026-12-09')
  assert.equal(todayIn(new Date('2026-07-10T06:30:00Z')), '2026-07-09')
  assert.equal(daysBetween('2026-12-09', '2027-03-15'), 96)
  assert.equal(describeDays(30), '30 days remaining')
  assert.equal(describeDays(1), '1 day remaining')
  assert.equal(describeDays(0), 'Due today')
  assert.equal(describeDays(-8), '8 days overdue')
})
