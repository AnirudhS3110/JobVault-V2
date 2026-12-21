import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  ENTER_BY_HAND,
  SIDE_DOOR_QUESTION,
  URL_HELP,
  URL_LABEL,
  URL_REQUIRED,
  URL_SUBMIT,
  URL_SUBMITTING,
  URL_TOO_LONG,
} from '@/features/extraction/extraction-copy'
import { URL_INVALID } from '@/features/jobs/job-form-copy'
import { JobFormField } from '@/features/jobs/job-form-field'
import { isPlainHttpUrl } from '@/features/jobs/job-form-schema'
import { JOB_LIMITS } from '@/features/jobs/job-limits'

const urlFormSchema = z.object({
  url: z.string().trim().min(1, URL_REQUIRED).max(JOB_LIMITS.url, URL_TOO_LONG).refine(isPlainHttpUrl, URL_INVALID),
})
type UrlFormValues = z.infer<typeof urlFormSchema>

interface UrlFormProps {
  /** Starts reading the checked, trimmed link. */
  onSubmit: (url: string) => void
  isSubmitting: boolean
  /** The server's complaint about the link, shown on the field until the person edits it. */
  serverError?: string
  /** What is in the box at the start, when the person typed a link before this form was last shown. */
  defaultUrl?: string
  /** The person edited the link (this is the text now), so an earlier complaint no longer applies. */
  onEdit?: (url: string) => void
  /** Opens the manual form; the link typed so far comes along when it is usable. */
  onEnterByHand: (url: string) => void
}

/**
 * The one main path of the page: a link and a button. Entering the job by hand is always one click away, because some
 * sites can never be read (docs/PRD.md section 3.2).
 */
export function UrlForm({ onSubmit, isSubmitting, serverError, defaultUrl = '', onEdit, onEnterByHand }: UrlFormProps) {
  const { register, handleSubmit, getValues, formState } = useForm<UrlFormValues>({
    resolver: zodResolver(urlFormSchema),
    defaultValues: { url: defaultUrl },
  })
  const message = formState.errors.url?.message ?? serverError

  const typedUrl = () => {
    const value = getValues('url').trim()
    return isPlainHttpUrl(value) ? value : ''
  }

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <form
        onSubmit={(event) => void handleSubmit((values) => onSubmit(values.url))(event)}
        noValidate
        className="flex flex-col gap-4 rounded-lg border border-border bg-card p-5 sm:p-6"
      >
        <JobFormField id="extraction-url" label={URL_LABEL} help={URL_HELP} error={message}>
          <Input
            id="extraction-url"
            type="url"
            inputMode="url"
            autoComplete="off"
            placeholder="https://"
            aria-invalid={message ? true : undefined}
            aria-describedby="extraction-url-help"
            {...register('url', { onChange: (event: { target: { value: string } }) => onEdit?.(event.target.value) })}
          />
        </JobFormField>
        <div>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? URL_SUBMITTING : URL_SUBMIT}
          </Button>
        </div>
      </form>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-4">
        <p className="text-muted-foreground">{SIDE_DOOR_QUESTION}</p>
        <Button type="button" variant="outline" onClick={() => onEnterByHand(typedUrl())}>
          {ENTER_BY_HAND}
        </Button>
      </div>
    </div>
  )
}
