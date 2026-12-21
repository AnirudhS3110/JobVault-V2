import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import {
  EDIT,
  FIELD_LABELS,
  REMOVE,
  SAVE,
  SECTION_TITLE,
} from '@/features/job-preferences/job-preferences-copy'
import { matchesKeys, type MatchesState } from '@/features/matches/matches-api'
import { LOAD_WAIT } from '@/test/add-job-helpers'
import { fakeAiKeyServer, makeAiKey } from '@/test/ai-key-handlers'
import { meSignedIn } from '@/test/auth-handlers'
import { fakeJobPreferencesServer, makeJobPreferences } from '@/test/job-preferences-handlers'
import { makeMatch, makeMatchRun } from '@/test/matches-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'

async function openProfile(initial = makeJobPreferences()) {
  const prefs = fakeJobPreferencesServer(initial)
  const keys = fakeAiKeyServer(makeAiKey())
  server.use(meSignedIn(), ...prefs.handlers, ...keys.handlers)
  const view = renderApp('/profile')
  const section = await screen.findByRole('region', { name: SECTION_TITLE }, LOAD_WAIT)
  await within(section).findByRole('button', { name: EDIT }, LOAD_WAIT)
  return { prefs, section, ...view }
}

const oldMatches = (): MatchesState => ({
  available: true,
  matches: [makeMatch({ score: 90 })],
  run: makeMatchRun(),
})

describe('the cached matches list when job preferences change on Profile', () => {
  it('is emptied when the preferences are removed', async () => {
    const user = userEvent.setup()
    const { prefs, section, queryClient } = await openProfile()
    queryClient.setQueryData(matchesKeys.all, oldMatches())

    await user.click(within(section).getByRole('button', { name: REMOVE }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: REMOVE }))

    await waitFor(() => expect(prefs.state.preferences).toBeNull(), LOAD_WAIT)
    await waitFor(() => {
      const cached = queryClient.getQueryData<MatchesState>(matchesKeys.all)
      expect(cached?.matches).toEqual([])
      expect(cached?.run).toBeNull()
    }, LOAD_WAIT)
    expect(queryClient.getQueryState(matchesKeys.all)?.isInvalidated).toBe(true)
  })

  it('is marked out of date when the preferences are saved', async () => {
    const user = userEvent.setup()
    const { prefs, section, queryClient } = await openProfile()
    queryClient.setQueryData(matchesKeys.all, oldMatches())

    await user.click(within(section).getByRole('button', { name: EDIT }))
    const summary = await within(section).findByLabelText(FIELD_LABELS.summary, undefined, LOAD_WAIT)
    await user.clear(summary)
    await user.type(summary, 'Changed preferences')
    await user.click(within(section).getByRole('button', { name: SAVE }))

    await waitFor(() => expect(prefs.saved).toHaveLength(1), LOAD_WAIT)
    await waitFor(() => expect(queryClient.getQueryState(matchesKeys.all)?.isInvalidated).toBe(true), LOAD_WAIT)
  })
})
