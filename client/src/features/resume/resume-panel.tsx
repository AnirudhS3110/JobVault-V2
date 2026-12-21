import { useQueryClient } from '@tanstack/react-query'
import { Clock, Info, Sparkles, TriangleAlert } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { aiKeyKeys } from '@/features/ai-key/ai-key-api'
import { useAiKey } from '@/features/ai-key/use-ai-key'
import { InlineNotice } from '@/features/extraction/inline-notice'
import {
  AI_HELP_LINK,
  DRAFT_NOTICE_BODY,
  DRAFT_NOTICE_TITLE,
  DRAFT_WAITING_BODY,
  DRAFT_WAITING_TITLE,
  FILE_EMPTY,
  FILE_HELP,
  FILE_LABEL,
  FILE_NOT_PDF,
  FILE_TOO_LARGE,
  INTRO,
  KEY_NEEDED_BODY,
  KEY_NEEDED_TITLE,
  LOAD_FAILED,
  PRIVACY,
  READ_AGAIN,
  READING_BODY,
  READING_TITLE,
  REMOVE,
  REMOVE_BODY,
  REMOVE_TITLE,
  REPLACE,
  REVIEW_DRAFT,
  STARTING_READ_BODY,
  STARTING_READ_TITLE,
  TITLE,
  TRY_AGAIN,
  UPLOADING_BODY,
  UPLOADING_TITLE,
  uploadedOn,
} from '@/features/resume/resume-copy'
import { checkResumeFile, type ResumeFileProblem } from '@/features/resume/resume-file'
import { describeReadFailure, describeStartError, type ResumeFailure } from '@/features/resume/resume-errors'
import { useReadResume, useRemoveResume, useResume, useUploadResume } from '@/features/resume/use-resume'
import { describeError } from '@/lib/describe-error'
import { formatDate } from '@/lib/format-date'

const PANEL_HEADING_ID = 'resume-panel-title'
const AI_HELP_HEADING_ID = 'ai-key-title'

const FILE_PROBLEM_MESSAGES: Record<ResumeFileProblem, string> = {
  empty: FILE_EMPTY,
  'not-pdf': FILE_NOT_PDF,
  'too-large': FILE_TOO_LARGE,
}

export type ResumeDraftState = 'none' | 'open' | 'waiting'

interface ResumePanelProps {
  /** What the preferences section needs from the draft: nothing, open in the form, or waiting for Review draft. */
  draftState: ResumeDraftState
  onReviewDraft: () => void
  /** Called when an upload or Read again started a new read. */
  onResumeRead: () => void
  onResumeRemoved: () => void
}

function AiHelpLink() {
  return (
    <Button asChild variant="link" className="h-auto p-0">
      <a
        href={`#${AI_HELP_HEADING_ID}`}
        onClick={(event) => {
          event.preventDefault()
          document.getElementById(AI_HELP_HEADING_ID)?.focus()
        }}
      >
        {AI_HELP_LINK}
      </a>
    </Button>
  )
}

interface ResumeFilePickerProps {
  inputId: string
  inputRef: RefObject<HTMLInputElement | null>
  disabled: boolean
  error: string | null
  onFile: (file: File | null) => void
}

function ResumeFilePicker({ inputId, inputRef, disabled, error, onFile }: ResumeFilePickerProps) {
  const helpId = `${inputId}-help`
  const errorId = `${inputId}-error`
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={inputId}>{FILE_LABEL}</Label>
      <Input
        ref={inputRef}
        id={inputId}
        type="file"
        accept="application/pdf,.pdf"
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${helpId} ${errorId}` : helpId}
        className="h-auto py-1.5 file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-2.5 file:py-1 file:text-sm file:font-medium file:text-foreground"
        onChange={(event) => {
          const file = event.target.files?.[0] ?? null
          // Clear the choice so the same file can be picked again after an error.
          event.target.value = ''
          onFile(file)
        }}
      />
      <p id={helpId} className="text-xs text-muted-foreground">
        {FILE_HELP}
      </p>
      {error && (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

function FailureNotice({ failure, actions }: { failure: ResumeFailure; actions?: ReactNode }) {
  return (
    <InlineNotice icon={TriangleAlert} role="alert" tone="warning" title={failure.title} actions={actions}>
      {failure.body}
    </InlineNotice>
  )
}

interface StoredResumeProps {
  uploadedAt: string
  hasWorkingKey: boolean
  busy: boolean
  replaceOpen: boolean
  onReadAgain: () => void
  onReplace: () => void
  onRemove: () => void
}

function StoredResume({
  uploadedAt,
  hasWorkingKey,
  busy,
  replaceOpen,
  onReadAgain,
  onReplace,
  onRemove,
}: StoredResumeProps) {
  const date = formatDate(uploadedAt)
  return (
    <div className="flex flex-col gap-2">
      {date && <p className="text-sm text-muted-foreground">{uploadedOn(date)}</p>}
      <div className="flex flex-wrap gap-2">
        {hasWorkingKey && (
          <Button type="button" variant="outline" disabled={busy} onClick={onReadAgain}>
            {READ_AGAIN}
          </Button>
        )}
        {hasWorkingKey && (
          <Button type="button" variant="outline" disabled={busy} aria-expanded={replaceOpen} onClick={onReplace}>
            {REPLACE}
          </Button>
        )}
        <Button type="button" variant="outline" onClick={onRemove}>
          {REMOVE}
        </Button>
      </div>
    </div>
  )
}

/**
 * "Fill in from your resume" inside the job preferences section. The file is stored encrypted and read by the worker
 * with the person's own Gemini key; the draft it makes only fills the preferences form for review.
 */
export function ResumePanel({ draftState, onReviewDraft, onResumeRead, onResumeRemoved }: ResumePanelProps) {
  const resumeQuery = useResume()
  const aiKey = useAiKey()
  const upload = useUploadResume()
  const readAgain = useReadResume()
  const remove = useRemoveResume()
  const queryClient = useQueryClient()
  const fileInputId = useId()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const [showPicker, setShowPicker] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)

  const data = resumeQuery.data
  const resume = data?.available ? data.resume : null
  const status = resume?.status ?? null
  const failedCode = status === 'FAILED' ? (resume?.error?.code ?? null) : null
  const aiKeyRefreshKey = failedCode === 'AI_KEY_REJECTED' ? `${resume?.uploadedAt ?? ''}:${failedCode}` : null
  const lastAiKeyRefreshRef = useRef<string | null>(null)

  // A read that ends because Google refused the key must show that in AI help straight away.
  useEffect(() => {
    if (!aiKeyRefreshKey) {
      lastAiKeyRefreshRef.current = null
      return
    }
    if (lastAiKeyRefreshRef.current === aiKeyRefreshKey) return
    lastAiKeyRefreshRef.current = aiKeyRefreshKey
    void queryClient.invalidateQueries({ queryKey: aiKeyKeys.all })
  }, [aiKeyRefreshKey, queryClient])

  useEffect(() => {
    if (showPicker) fileInputRef.current?.focus()
  }, [showPicker])

  if (data && !data.available) return null

  if (!data) {
    if (!resumeQuery.isError) return null
    return (
      <section aria-labelledby={PANEL_HEADING_ID} className="flex flex-col gap-3 border-b pb-5">
        <h3 id={PANEL_HEADING_ID} ref={headingRef} tabIndex={-1} className="text-base font-semibold outline-none">
          {TITLE}
        </h3>
        <InlineNotice
          icon={TriangleAlert}
          role="alert"
          tone="warning"
          title={LOAD_FAILED}
          actions={
            <Button type="button" variant="outline" disabled={resumeQuery.isFetching} onClick={() => void resumeQuery.refetch()}>
              {TRY_AGAIN}
            </Button>
          }
        >
          {describeError(resumeQuery.error)}
        </InlineNotice>
      </section>
    )
  }

  const hasWorkingKey = aiKey.data?.available === true && aiKey.data.key?.status === 'ACTIVE'
  const canShowAiHelp = aiKey.data?.available !== false
  const reading = status === 'QUEUED' || status === 'PROCESSING'
  const busy = upload.isPending || readAgain.isPending || reading
  const actionFailure = upload.isError
    ? describeStartError(upload.error, 'upload')
    : readAgain.isError
      ? describeStartError(readAgain.error, 'read')
      : null
  const startFailureActions =
    actionFailure?.actions.includes('ai-help') && canShowAiHelp ? <AiHelpLink /> : undefined

  const handleReadAgain = () => {
    setFileError(null)
    upload.reset()
    readAgain.reset()
    readAgain.mutate(undefined, {
      onSuccess: () => {
        setShowPicker(false)
        onResumeRead()
      },
    })
  }

  const handleFile = (file: File | null) => {
    if (!file) return
    setFileError(null)
    upload.reset()
    readAgain.reset()
    const problem = checkResumeFile(file)
    if (problem) {
      setFileError(FILE_PROBLEM_MESSAGES[problem])
      fileInputRef.current?.focus()
      return
    }
    upload.mutate(file, {
      onSuccess: () => {
        setShowPicker(false)
        onResumeRead()
      },
      onError: () => {
        setShowPicker(true)
      },
    })
  }

  const toggleReplace = () => {
    setFileError(null)
    upload.reset()
    readAgain.reset()
    setShowPicker((open) => !open)
  }

  const handleRemoveConfirm = () => {
    remove.mutate(undefined, {
      onSuccess: () => {
        setConfirming(false)
        setShowPicker(false)
        setFileError(null)
        upload.reset()
        readAgain.reset()
        onResumeRemoved()
      },
    })
  }

  const filePickerBlock = (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">{PRIVACY}</p>
      <ResumeFilePicker
        inputId={fileInputId}
        inputRef={fileInputRef}
        disabled={busy}
        error={fileError}
        onFile={handleFile}
      />
    </div>
  )

  // Not while the key is still being looked up, or it would flash for people who have one.
  const keyNeededNotice = aiKey.isPending ? null : (
    <InlineNotice icon={Info} title={KEY_NEEDED_TITLE} actions={canShowAiHelp ? <AiHelpLink /> : undefined}>
      {KEY_NEEDED_BODY}
    </InlineNotice>
  )

  const readAgainButton = (key: string) => (
    <Button key={key} type="button" variant="outline" disabled={busy} onClick={handleReadAgain}>
      {READ_AGAIN}
    </Button>
  )

  let content: ReactNode

  if (draftState === 'open') {
    content = (
      <InlineNotice icon={Sparkles} title={DRAFT_NOTICE_TITLE}>
        {DRAFT_NOTICE_BODY}
      </InlineNotice>
    )
  } else if (draftState === 'waiting') {
    content = (
      <InlineNotice
        icon={Sparkles}
        title={DRAFT_WAITING_TITLE}
        actions={
          <Button type="button" variant="outline" onClick={onReviewDraft}>
            {REVIEW_DRAFT}
          </Button>
        }
      >
        {DRAFT_WAITING_BODY}
      </InlineNotice>
    )
  } else if (busy) {
    const statusTitle = upload.isPending ? UPLOADING_TITLE : readAgain.isPending ? STARTING_READ_TITLE : READING_TITLE
    const statusBody = upload.isPending ? UPLOADING_BODY : readAgain.isPending ? STARTING_READ_BODY : READING_BODY
    content = (
      <>
        <InlineNotice icon={Clock} title={statusTitle}>
          {statusBody}
        </InlineNotice>
        {actionFailure && <FailureNotice failure={actionFailure} actions={startFailureActions} />}
        {resume && (
          <StoredResume
            uploadedAt={resume.uploadedAt}
            hasWorkingKey={hasWorkingKey}
            busy
            replaceOpen={false}
            onReadAgain={handleReadAgain}
            onReplace={toggleReplace}
            onRemove={() => setConfirming(true)}
          />
        )}
      </>
    )
  } else if (!resume) {
    content = (
      <>
        {actionFailure && <FailureNotice failure={actionFailure} actions={startFailureActions} />}
        {hasWorkingKey ? (
          <>
            <p className="text-sm text-muted-foreground">{INTRO}</p>
            {filePickerBlock}
          </>
        ) : actionFailure?.actions.includes('ai-help') ? null : (
          keyNeededNotice
        )}
      </>
    )
  } else if (status === 'READY') {
    const pickerOpen = hasWorkingKey && showPicker
    content = (
      <>
        {actionFailure && <FailureNotice failure={actionFailure} actions={startFailureActions} />}
        {!hasWorkingKey && !actionFailure?.actions.includes('ai-help') && keyNeededNotice}
        <StoredResume
          uploadedAt={resume.uploadedAt}
          hasWorkingKey={hasWorkingKey}
          busy={false}
          replaceOpen={pickerOpen}
          onReadAgain={handleReadAgain}
          onReplace={toggleReplace}
          onRemove={() => setConfirming(true)}
        />
        {pickerOpen && filePickerBlock}
      </>
    )
  } else {
    const failure = describeReadFailure(resume.error)
    const actions: ReactNode[] = []
    if (failure.actions.includes('ai-help') && canShowAiHelp) actions.push(<AiHelpLink key="ai-help" />)
    if (failure.actions.includes('ai-help') && hasWorkingKey) actions.push(readAgainButton('read-again-key'))
    if (failure.actions.includes('read-again')) {
      if (hasWorkingKey) actions.push(readAgainButton('read-again'))
      else if (canShowAiHelp) actions.push(<AiHelpLink key="ai-help-for-retry" />)
    }
    if (failure.actions.includes('choose-file') && !hasWorkingKey && canShowAiHelp) {
      actions.push(<AiHelpLink key="ai-help-for-file" />)
    }
    const showAnotherPicker = failure.actions.includes('choose-file') && hasWorkingKey
    content = (
      <>
        {actionFailure && <FailureNotice failure={actionFailure} actions={startFailureActions} />}
        <FailureNotice failure={failure} actions={actions.length > 0 ? <>{actions}</> : undefined} />
        <div className="flex flex-col gap-2">
          {formatDate(resume.uploadedAt) && (
            <p className="text-sm text-muted-foreground">{uploadedOn(formatDate(resume.uploadedAt))}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirming(true)}>
              {REMOVE}
            </Button>
          </div>
        </div>
        {showAnotherPicker && filePickerBlock}
      </>
    )
  }

  return (
    <section aria-labelledby={PANEL_HEADING_ID} className="flex flex-col gap-3 border-b pb-5">
      <h3 id={PANEL_HEADING_ID} ref={headingRef} tabIndex={-1} className="text-base font-semibold outline-none">
        {TITLE}
      </h3>
      {content}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={REMOVE_TITLE}
        description={REMOVE_BODY}
        confirmLabel={REMOVE}
        destructive
        isPending={remove.isPending}
        onConfirm={handleRemoveConfirm}
        returnFocusRef={headingRef}
      />
    </section>
  )
}
