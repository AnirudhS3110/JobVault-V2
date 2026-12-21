import { zodResolver } from '@hookform/resolvers/zod'
import { useId, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import type { CommunityText } from '@/features/communities/communities-api'
import {
  DESCRIPTION_HELP,
  DESCRIPTION_LABEL,
  DESCRIPTION_TOO_LONG,
  NAME_LABEL,
  NAME_REQUIRED,
  NAME_TOO_LONG,
} from '@/features/communities/communities-copy'
import { JobFormField } from '@/features/jobs/job-form-field'

// The server's limits (docs/API.md "Communities").
const communityFormSchema = z.object({
  name: z.string().trim().min(1, NAME_REQUIRED).max(80, NAME_TOO_LONG),
  description: z.string().trim().max(500, DESCRIPTION_TOO_LONG),
})
type CommunityFormValues = z.infer<typeof communityFormSchema>

interface CommunityFormProps {
  initial?: CommunityText
  submitLabel: string
  submittingLabel: string
  isSubmitting: boolean
  onSubmit: (text: CommunityText) => void
  /** Buttons next to the submit button. */
  actions?: ReactNode
}

/** The name and description of a community, for creating one and for changing it. */
export function CommunityForm({ initial, submitLabel, submittingLabel, isSubmitting, onSubmit, actions }: CommunityFormProps) {
  const id = useId()
  const { register, handleSubmit, formState } = useForm<CommunityFormValues>({
    resolver: zodResolver(communityFormSchema),
    defaultValues: { name: initial?.name ?? '', description: initial?.description ?? '' },
  })
  const { errors } = formState
  const submit = ({ name, description }: CommunityFormValues) => onSubmit({ name, description: description || null })

  return (
    <form onSubmit={(event) => void handleSubmit(submit)(event)} noValidate className="flex max-w-xl flex-col gap-4">
      <JobFormField id={`${id}-name`} label={NAME_LABEL} required error={errors.name?.message}>
        <Input
          id={`${id}-name`}
          autoComplete="off"
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? `${id}-name-help` : undefined}
          {...register('name')}
        />
      </JobFormField>
      <JobFormField id={`${id}-description`} label={DESCRIPTION_LABEL} help={DESCRIPTION_HELP} error={errors.description?.message}>
        <Textarea
          id={`${id}-description`}
          aria-invalid={errors.description ? true : undefined}
          aria-describedby={`${id}-description-help`}
          {...register('description')}
        />
      </JobFormField>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? submittingLabel : submitLabel}
        </Button>
        {actions}
      </div>
    </form>
  )
}
