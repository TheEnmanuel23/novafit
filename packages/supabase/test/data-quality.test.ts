import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computePlanAmounts } from '../src/utils/plan-price'
import { isLikelySameMember, matchesClientSearch } from '../src/utils/member-duplicates'

const month = { key: 'month', price: 800 }
const day = { key: 'day', price: 50 }

test('plan amounts: list price without discount', () => {
  assert.deepEqual(computePlanAmounts(month, { visits: 30, price: 800 }), { listPrice: 800, amountCharged: 800 })
})
test('plan amounts: promotion and hand-lowered price both show as charged below list', () => {
  assert.deepEqual(computePlanAmounts(month, { visits: 30, price: 800, promotionDiscount: 400 }), { listPrice: 800, amountCharged: 400 })
  assert.deepEqual(computePlanAmounts(month, { visits: 30, price: 600 }), { listPrice: 800, amountCharged: 600 })
})
test('plan amounts: day plans multiply, higher prices never give a negative discount', () => {
  assert.deepEqual(computePlanAmounts(day, { visits: 3, price: 150 }), { listPrice: 150, amountCharged: 150 })
  assert.deepEqual(computePlanAmounts(month, { visits: 30, price: 900 }), { listPrice: 900, amountCharged: 900 })
  assert.deepEqual(computePlanAmounts(month, { visits: 30, price: NaN }), { listPrice: 800, amountCharged: 0 })
})
test('duplicates: same name ignoring case, accents and spaces, or same phone', () => {
  assert.ok(isLikelySameMember({ name: 'José  Pérez ' }, { name: 'jose perez' }))
  assert.ok(isLikelySameMember({ name: 'Ana', phone: '+505 8888-1234' }, { name: 'Ana R', phone: '88881234' }))
  assert.ok(!isLikelySameMember({ name: 'Ana' }, { name: 'Ana Rivera' }))
  assert.ok(!isLikelySameMember({ name: 'Ana', phone: '' }, { name: 'Eva', phone: null }))
  assert.ok(!isLikelySameMember({ name: 'Ana', phone: '8888' }, { name: 'Eva', phone: '8888' }))
})
test('client search ignores accents', () => {
  assert.ok(matchesClientSearch({ name: 'Moisés López', username: 'ABCD-1234' }, 'moises lo'))
  assert.ok(matchesClientSearch({ name: 'X', username: 'ABCD-1234' }, 'abcd'))
  assert.ok(!matchesClientSearch({ name: 'X', username: 'ABCD-1234' }, 'zz'))
})
