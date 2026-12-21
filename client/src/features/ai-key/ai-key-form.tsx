import { zodResolver } from '@hookform/resolvers/zod'
import { ExternalLink as ExternalLinkIcon } from 'lucide-react'
import { useId } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { AI_STUDIO_URL, GET_KEY, KEY_HELP, KEY_INVALID, KEY_LABEL, SAVE_KEY, SAVING_KEY } from '@/features/ai-key/ai-key-copy'
import { useSaveAiKey } from '@/features/ai-key/use-ai-key'
import { JobFormField } from '@/features/jobs/job-form-field'
import { describeError } from '@/lib/describe-error'
import { isApiError } from '@/services/api-error'

// The server's rule (docs/API.md "AI key"). Whether it is a real key is for Google to say.
const aiKeyFormSchema = z.object({
  apiKey: z.string().trim().min(20, KEY_INVALID).max(300, KEY_INVALID).regex(/^[A-Za-z0-9._-]+$/, KEY_INVALID),
})
type AiKeyFormValues = z.infer<typeof aiKeyFormSchema>

function saveErrorMessage(error: unknown): string {
  return isApiError(error) && error.code === 'VALIDATION_ERROR' ? KEY_INVALID : describeError(error)
}

/** The two steps: a link to Google AI Studio to create a key, and a field to paste it into. */
export function AiKeyForm() {
  const id = useId()
  const save = useSaveAiKey()
  const { register, handleSubmit, reset, formState } = useForm<AiKeyFormValues>({
    resolver: zodResolver(aiKeyFormSchema),
    defaultValues: { apiKey: '' },
  })
  const message = formState.errors.apiKey?.message ?? (save.isError ? saveErrorMessage(save.error) : undefined)

  const submit = ({ apiKey }: AiKeyFormValues) => {
    save.mutate(apiKey, {
      onSuccess: () => {
        reset()
        save.reset()
      },
    })
  }

  return (
    <form onSubmit={(event) => void handleSubmit(submit)(event)} noValidate className="flex flex-col gap-4">
      <div>
        <Button asChild variant="outline">
          <a href={AI_STUDIO_URL} target="_blank" rel="noopener noreferrer">
            {GET_KEY}
            <ExternalLinkIcon aria-hidden="true" />{' '}
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </Button>
      </div>
      <JobFormField id={id} label={KEY_LABEL} help={KEY_HELP} error={message}>
        <Input
          id={id}
          type="password"
          // Browsers ignore "off" for passwords and would offer to fill in or save one.
          autoComplete="new-password"
          spellCheck={false}
          aria-invalid={message ? true : undefined}
          aria-describedby={`${id}-help`}
          {...register('apiKey', { onChange: () => save.isError && save.reset() })}
        />
      </JobFormField>
      <div>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? SAVING_KEY : SAVE_KEY}
        </Button>
      </div>
    </form>
  )
}
