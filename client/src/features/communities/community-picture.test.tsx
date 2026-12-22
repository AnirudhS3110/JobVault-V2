import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CommunityAvatar } from '@/features/communities/community-avatar'
import {
  ADD_PICTURE,
  CHANGE_PICTURE,
  PICTURE_INPUT_LABEL,
  PICTURE_TOO_LARGE_ERROR,
  PICTURE_TYPE_ERROR,
  PICTURE_UNREADABLE_ERROR,
  REMOVE_PICTURE,
} from '@/features/communities/communities-copy'
import { env } from '@/lib/env'
import { meSignedIn } from '@/test/auth-handlers'
import { COMMUNITY_ID, fakeCommunityServer, makeCommunity } from '@/test/communities-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'

const { cropPictureMock } = vi.hoisted(() => ({ cropPictureMock: vi.fn() }))
vi.mock('@/features/communities/crop-picture', () => ({ cropPicture: cropPictureMock }))

const WAIT = { timeout: 5000 }
const SLOW = 30_000
const SETTINGS_PATH = `/communities/${COMMUNITY_ID}?tab=settings`
const MAX_SOURCE_BYTES = 10 * 1024 * 1024

beforeEach(() => {
  server.use(meSignedIn())
  cropPictureMock.mockReset()
})

function croppedJpeg(): Blob {
  return new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' })
}

async function openSettings(overrides: Parameters<typeof makeCommunity>[0] = {}) {
  const fake = fakeCommunityServer({ community: makeCommunity(overrides) })
  server.use(...fake.handlers)
  renderApp(SETTINGS_PATH)
  await screen.findByRole('heading', { level: 1, name: 'Batch 2027' }, WAIT)
  return fake
}

describe('CommunityAvatar', () => {
  it('shows initials with colours chosen by the id when there is no picture', () => {
    const { container, rerender } = render(
      <CommunityAvatar community={makeCommunity({ name: 'Frontend Devs' })} size={52} />,
    )
    expect(screen.getByText('FD')).toBeInTheDocument()
    const className = container.firstElementChild?.className ?? ''
    expect(className).toContain('bg-status-')
    expect(container.querySelector('img')).toBeNull()

    rerender(<CommunityAvatar community={makeCommunity({ name: 'Renamed' })} size={52} />)
    expect(container.firstElementChild?.className).toBe(className)
  })

  it('loads the versioned picture and falls back to initials when it fails', () => {
    const { container } = render(
      <CommunityAvatar community={makeCommunity({ pictureVersion: 'v1' })} size={56} />,
    )
    const image = container.querySelector('img')
    expect(image).not.toBeNull()
    expect(image).toHaveAttribute('src', `${env.apiBaseUrl}/communities/${COMMUNITY_ID}/picture?v=v1`)

    fireEvent.error(image!)
    expect(container.querySelector('img')).toBeNull()
    expect(container).toHaveTextContent('B2')
    expect(container.firstElementChild?.className).toMatch(/bg-status-/)
  })
})

describe('the community picture section', () => {
  it('is shown only to the admin', async () => {
    for (const role of ['MODERATOR', 'MEMBER'] as const) {
      const fake = fakeCommunityServer({ community: makeCommunity({ role }) })
      server.use(...fake.handlers)
      const view = renderApp(SETTINGS_PATH)
      await screen.findByRole('heading', { level: 1, name: 'Batch 2027' }, WAIT)
      expect(screen.queryByRole('heading', { name: 'Community picture' })).not.toBeInTheDocument()
      view.unmount()
    }
  }, SLOW)

  it('adds a picture, then changes or removes it', async () => {
    cropPictureMock.mockResolvedValue(croppedJpeg())
    const fake = await openSettings()
    const user = userEvent.setup()

    const section = await screen.findByRole('region', { name: 'Community picture' }, WAIT)
    expect(within(section).getByText('B2')).toBeInTheDocument()
    expect(within(section).getByText('JPG, PNG or WebP. Cropped to a square.')).toBeInTheDocument()
    expect(within(section).getByRole('button', { name: ADD_PICTURE })).toBeInTheDocument()
    expect(within(section).queryByRole('button', { name: REMOVE_PICTURE })).not.toBeInTheDocument()

    const file = new File(['source'], 'photo.png', { type: 'image/png' })
    await user.upload(within(section).getByLabelText(PICTURE_INPUT_LABEL), file)
    await waitFor(() => expect(cropPictureMock).toHaveBeenCalledWith(file), WAIT)
    await waitFor(() => expect(fake.state.picture?.contentType).toBe('image/jpeg'), WAIT)
    expect(Array.from(fake.state.picture?.bytes ?? [])).toEqual(Array.from(new Uint8Array(await croppedJpeg().arrayBuffer())))
    await waitFor(() => expect(fake.writes.some((write) => write.call === 'POST /picture')).toBe(true), WAIT)

    await waitFor(
      () => expect(within(section).getByRole('button', { name: CHANGE_PICTURE })).toBeInTheDocument(),
      WAIT,
    )
    expect(within(section).getByRole('button', { name: REMOVE_PICTURE })).toBeInTheDocument()
    const version = fake.state.community.pictureVersion
    const image = section.querySelector('img')
    expect(image).not.toBeNull()
    expect(image).toHaveAttribute('src', `${env.apiBaseUrl}/communities/${COMMUNITY_ID}/picture?v=${version}`)

    // Removing it brings back the initials and Add picture.
    await user.click(within(section).getByRole('button', { name: REMOVE_PICTURE }))
    await waitFor(
      () => expect(within(section).getByRole('button', { name: ADD_PICTURE })).toBeInTheDocument(),
      WAIT,
    )
    expect(fake.writes.some((write) => write.call === 'DELETE /picture')).toBe(true)
    expect(section.querySelector('img')).toBeNull()
    expect(within(section).getByText('B2')).toBeInTheDocument()
  }, SLOW)

  it('offers Change picture when the community already has one', async () => {
    cropPictureMock.mockResolvedValue(croppedJpeg())
    const fake = await openSettings({ pictureVersion: 'old-version' })
    const user = userEvent.setup()
    const section = await screen.findByRole('region', { name: 'Community picture' }, WAIT)

    expect(within(section).getByRole('button', { name: CHANGE_PICTURE })).toBeInTheDocument()
    expect(within(section).getByRole('button', { name: REMOVE_PICTURE })).toBeInTheDocument()
    const before = section.querySelector('img')
    expect(before).not.toBeNull()
    expect(before).toHaveAttribute('src', `${env.apiBaseUrl}/communities/${COMMUNITY_ID}/picture?v=old-version`)

    await user.upload(
      within(section).getByLabelText(PICTURE_INPUT_LABEL),
      new File(['new'], 'new.webp', { type: 'image/webp' }),
    )
    await waitFor(() => expect(fake.state.community.pictureVersion).not.toBe('old-version'), WAIT)
    await waitFor(
      () => expect(section.querySelector('img')).toHaveAttribute(
        'src',
        `${env.apiBaseUrl}/communities/${COMMUNITY_ID}/picture?v=${fake.state.community.pictureVersion}`,
      ),
      WAIT,
    )
  }, SLOW)

  it('shows an error beside the button for a wrong type, an oversized file, and an unreadable file', async () => {
    const fake = await openSettings()
    const user = userEvent.setup({ applyAccept: false })
    const section = await screen.findByRole('region', { name: 'Community picture' }, WAIT)
    const input = within(section).getByLabelText(PICTURE_INPUT_LABEL)

    await user.upload(input, new File(['gif'], 'anim.gif', { type: 'image/gif' }))
    expect(await within(section).findByText(PICTURE_TYPE_ERROR)).toBeInTheDocument()
    expect(cropPictureMock).not.toHaveBeenCalled()

    await user.upload(input, new File([new Uint8Array(MAX_SOURCE_BYTES + 1)], 'big.jpg', { type: 'image/jpeg' }))
    expect(await within(section).findByText(PICTURE_TOO_LARGE_ERROR)).toBeInTheDocument()
    expect(cropPictureMock).not.toHaveBeenCalled()

    cropPictureMock.mockRejectedValueOnce(new Error('not an image'))
    const validFile = new File(['bytes'], 'photo.jpg', { type: 'image/jpeg' })
    await user.upload(input, validFile)
    expect(await within(section).findByText(PICTURE_UNREADABLE_ERROR)).toBeInTheDocument()
    expect(input).toHaveValue('')
    expect(fake.writes.some((write) => write.call === 'POST /picture')).toBe(false)

    // The same file can be chosen again once it can be read.
    cropPictureMock.mockResolvedValueOnce(croppedJpeg())
    await user.upload(input, validFile)
    await waitFor(() => expect(fake.state.picture).not.toBeNull(), WAIT)
    expect(within(section).queryByText(PICTURE_UNREADABLE_ERROR)).not.toBeInTheDocument()
  }, SLOW)
})
