import { describe, it, expect } from 'vitest'
import { EMAIL_IN_USE_ERROR, planEntrantUpdate } from '../entrant-admin'

const current = { name: 'Pat', email: 'pat@example.com' }

describe('planEntrantUpdate', () => {
  it('leaves out an email that is the same after normalizing', () => {
    expect(planEntrantUpdate(current, { email: ' Pat@Example.COM ' })).toEqual({ ok: true, patch: {}, emailChanged: false })
  })
  it('puts a new address in the patch, lowercased, and flags the change', () => {
    expect(planEntrantUpdate(current, { email: ' New@Example.com ' })).toEqual({ ok: true, patch: { email: 'new@example.com' }, emailChanged: true })
  })
  it('normalizes a name', () => {
    expect(planEntrantUpdate(current, { name: '  Pat   S. ' })).toEqual({ ok: true, patch: { name: 'Pat S.' }, emailChanged: false })
  })
  it('leaves out a name that is unchanged', () => {
    expect(planEntrantUpdate(current, { name: ' Pat ' })).toEqual({ ok: true, patch: {}, emailChanged: false })
  })
  it('refuses an empty or too long name', () => {
    expect(planEntrantUpdate(current, { name: '' })).toEqual({ ok: false, status: 400, error: 'Enter a name.' })
    expect(planEntrantUpdate(current, { name: '   ' })).toEqual({ ok: false, status: 400, error: 'Enter a name.' })
    expect(planEntrantUpdate(current, { name: 'x'.repeat(61) })).toEqual({ ok: false, status: 400, error: 'Enter a name.' })
    expect(planEntrantUpdate(current, { name: 7 })).toEqual({ ok: false, status: 400, error: 'Enter a name.' })
    expect(planEntrantUpdate(current, { name: 'x'.repeat(60) })).toMatchObject({ ok: true })
  })
  it('refuses a bad email', () => {
    expect(planEntrantUpdate(current, { email: 'nope' })).toEqual({ ok: false, status: 400, error: "That doesn't look like an email address." })
    expect(planEntrantUpdate(current, { email: 5 })).toMatchObject({ ok: false, status: 400 })
  })
  it('an empty input is an empty patch', () => {
    expect(planEntrantUpdate(current, {})).toEqual({ ok: true, patch: {}, emailChanged: false })
  })
  it('has the in-use wording', () => {
    expect(EMAIL_IN_USE_ERROR).toBe('Someone else in this pool already uses that email.')
  })
})
