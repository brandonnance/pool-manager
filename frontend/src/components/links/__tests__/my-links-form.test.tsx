import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MyLinksForm } from '../my-links-form'
import { LostLink } from '../lost-link'

const fetchMock = vi.fn()
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock) })
afterEach(() => vi.unstubAllGlobals())
const answers = (status: number, body: unknown) => fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }))
const go = () => screen.getByRole('button', { name: 'Email me my links' })

describe('MyLinksForm', () => {
  it('sends the typed address and says the same thing whether or not it is in a pool', async () => {
    answers(200, { ok: true })
    render(<MyLinksForm />)
    await userEvent.type(screen.getByLabelText('Your email'), 'pat@example.com')
    await userEvent.click(go())
    expect(fetchMock).toHaveBeenCalledWith('/api/my-links', expect.objectContaining({ method: 'POST', body: JSON.stringify({ email: 'pat@example.com' }) }))
    const said = await screen.findByRole('status')
    expect(said).toHaveTextContent(/if pat@example\.com is in a pool/i)
    expect(said).toHaveTextContent(/junk/i)
  })

  it('lets someone who typed it wrong go back', async () => {
    answers(200, { ok: true })
    render(<MyLinksForm />)
    await userEvent.type(screen.getByLabelText('Your email'), 'pat@exmaple.com')
    await userEvent.click(go())
    await userEvent.click(await screen.findByRole('button', { name: 'Use another email' }))
    expect(screen.getByLabelText('Your email')).toHaveValue('pat@exmaple.com')
  })

  it('shows what the site answered when it refuses, and keeps the address', async () => {
    answers(429, { error: 'That’s a lot of tries.' })
    render(<MyLinksForm />)
    await userEvent.type(screen.getByLabelText('Your email'), 'pat@example.com')
    await userEvent.click(go())
    expect(await screen.findByRole('alert')).toHaveTextContent('That’s a lot of tries.')
    expect(screen.getByLabelText('Your email')).toHaveValue('pat@example.com')
  })

  it('says so when the site cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'))
    render(<MyLinksForm />)
    await userEvent.type(screen.getByLabelText('Your email'), 'pat@example.com')
    await userEvent.click(go())
    expect(await screen.findByRole('alert')).toHaveTextContent(/try again/i)
  })

  it('for a known address it is one button, with nothing to type', async () => {
    answers(200, { ok: true })
    render(<MyLinksForm email="pat@example.com" />)
    expect(screen.queryByRole('textbox')).toBeNull()
    await userEvent.click(go())
    expect(fetchMock.mock.calls[0][1].body).toBe(JSON.stringify({ email: 'pat@example.com' }))
    expect(await screen.findByRole('status')).toHaveTextContent('on the way to pat@example.com')
    expect(screen.queryByRole('button', { name: 'Use another email' })).toBeNull()
  })
})

it('LostLink opens the same box in a window', async () => {
  render(<LostLink />)
  expect(screen.queryByRole('dialog')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Lost your link?' }))
  expect(screen.getByRole('dialog', { name: 'Lost your link?' })).toBeInTheDocument()
  expect(screen.getByLabelText('Your email')).toBeInTheDocument()
})
