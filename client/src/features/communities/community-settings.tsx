import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { Button } from '@/components/ui/button'
import { deleteCommunity, updateCommunity, type CommunityText } from '@/features/communities/communities-api'
import {
  DELETE_COMMUNITY,
  DELETE_DESCRIPTION,
  DELETE_SECTION_DESCRIPTION,
  DELETE_SECTION_TITLE,
  DELETED,
  deleteTitle,
  DETAILS_TITLE,
  SAVE_SETTINGS,
  SAVING_SETTINGS,
  SETTINGS_SAVED,
  SHARING_OPTIONS,
  SHARING_TITLE,
} from '@/features/communities/communities-copy'
import { CommunityForm } from '@/features/communities/community-form'
import { CommunityPictureForm } from '@/features/communities/community-picture-form'
import { SHARING_POLICIES, type Community, type SharingPolicy } from '@/features/communities/community-schemas'
import { useCommunityAction } from '@/features/communities/use-communities'

/** The sharing rule. A choice is saved at once; until the server agrees the radio shows what was asked for. */
function SharingRule({ community }: { community: Community }) {
  const save = useCommunityAction((sharingPolicy: SharingPolicy) => updateCommunity(community.id, { sharingPolicy }), {
    success: SETTINGS_SAVED,
  })
  const current = save.isPending ? save.variables : community.sharingPolicy

  return (
    <fieldset disabled={save.isPending} className="flex max-w-xl flex-col gap-3">
      <legend className="pb-1 text-lg font-semibold">{SHARING_TITLE}</legend>
      {SHARING_POLICIES.map((policy) => (
        <label
          key={policy}
          className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-card px-4 py-3 has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50"
        >
          <input
            type="radio"
            name="sharing-policy"
            value={policy}
            checked={current === policy}
            onChange={() => save.mutate(policy)}
            className="mt-1 size-4 shrink-0 accent-primary max-lg:size-6"
          />
          <span className="flex flex-col gap-0.5">
            <span className="font-medium">{SHARING_OPTIONS[policy].label}</span>
            <span className="text-sm text-muted-foreground">{SHARING_OPTIONS[policy].help}</span>
          </span>
        </label>
      ))}
    </fieldset>
  )
}

/** For the admin: who can share, the name and description, and deleting the community. */
export function CommunitySettings({ community }: { community: Community }) {
  const navigate = useNavigate()
  const [deleteOpen, setDeleteOpen] = useState(false)
  const save = useCommunityAction((text: CommunityText) => updateCommunity(community.id, text), { success: SETTINGS_SAVED })
  const remove = useCommunityAction(() => deleteCommunity(community.id), { success: DELETED })

  return (
    <div className="flex flex-col gap-10">
      <CommunityPictureForm community={community} />
      <SharingRule community={community} />
      <section aria-labelledby="community-details" className="flex flex-col gap-4">
        <h2 id="community-details" className="text-lg font-semibold">
          {DETAILS_TITLE}
        </h2>
        <CommunityForm
          initial={community}
          submitLabel={SAVE_SETTINGS}
          submittingLabel={SAVING_SETTINGS}
          isSubmitting={save.isPending}
          onSubmit={(text) => save.mutate(text)}
        />
      </section>
      <section aria-labelledby="delete-community" className="flex flex-col items-start gap-3">
        <div>
          <h2 id="delete-community" className="text-lg font-semibold">
            {DELETE_SECTION_TITLE}
          </h2>
          <p className="text-sm text-muted-foreground">{DELETE_SECTION_DESCRIPTION}</p>
        </div>
        <Button variant="destructive" onClick={() => setDeleteOpen(true)}>
          {DELETE_COMMUNITY}
        </Button>
      </section>
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={deleteTitle(community.name)}
        description={DELETE_DESCRIPTION}
        confirmLabel={DELETE_COMMUNITY}
        destructive
        isPending={remove.isPending}
        onConfirm={() => remove.mutate(undefined, { onSuccess: () => void navigate('/communities', { replace: true }) })}
      />
    </div>
  )
}
