import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { aiKeyKeys } from '@/features/ai-key/ai-key-api'
import {
  clearResumeDraft,
  fetchResume,
  readResumeAgain,
  removeResume,
  resumeKeys,
  uploadResume,
  type ResumeState,
} from '@/features/resume/resume-api'
import { DRAFT_CLEAR_FAILED, REMOVED, REMOVE_FAILED } from '@/features/resume/resume-copy'
import { describeError } from '@/lib/describe-error'
import { isApiError } from '@/services/api-error'

/** Reading checks the resume every 2 seconds; only while it is queued or processing (docs/API.md "Resume"). */
export const RESUME_POLL_MS = 2000

const isUnfinished = (status: string) => status === 'QUEUED' || status === 'PROCESSING'

/** The signed-in person's resume and draft. Polling stops by itself once the read ends or the page is left. */
export function useResume() {
  return useQuery({
    queryKey: resumeKeys.all,
    queryFn: ({ signal }) => fetchResume(signal),
    staleTime: 0,
    refetchInterval: ({ state }) => {
      const resume = state.data?.resume
      if (!resume || !isUnfinished(resume.status)) return false
      return RESUME_POLL_MS
    },
  })
}

function refreshAfterKeyError(queryClient: ReturnType<typeof useQueryClient>, error: unknown): void {
  if (isApiError(error) && error.code === 'AI_KEY_REQUIRED') {
    void queryClient.invalidateQueries({ queryKey: aiKeyKeys.all })
  }
}

function refreshResume(queryClient: ReturnType<typeof useQueryClient>): void {
  void queryClient.invalidateQueries({ queryKey: resumeKeys.all })
}

export function useUploadResume() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (file: File) => uploadResume(file),
    onSuccess: async (state) => {
      // An answer to an earlier question must not overwrite the new state.
      await queryClient.cancelQueries({ queryKey: resumeKeys.all })
      queryClient.setQueryData<ResumeState>(resumeKeys.all, state)
    },
    onError: (error) => {
      refreshAfterKeyError(queryClient, error)
      if (isApiError(error) && error.code === 'RESUME_UNAVAILABLE') refreshResume(queryClient)
    },
  })
}

export function useReadResume() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: readResumeAgain,
    onSuccess: async (state) => {
      await queryClient.cancelQueries({ queryKey: resumeKeys.all })
      queryClient.setQueryData<ResumeState>(resumeKeys.all, state)
    },
    onError: (error) => {
      refreshAfterKeyError(queryClient, error)
      if (
        isApiError(error) &&
        (error.code === 'NOT_FOUND' || error.code === 'RESUME_BUSY' || error.code === 'RESUME_UNAVAILABLE')
      ) {
        refreshResume(queryClient)
      }
    },
  })
}

/** Clears the draft. A failure does not stop the person: they already saved or discarded it in this visit. */
export function useClearResumeDraft() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: clearResumeDraft,
    onSuccess: async () => {
      await queryClient.cancelQueries({ queryKey: resumeKeys.all })
      queryClient.setQueryData<ResumeState>(resumeKeys.all, (state) =>
        state && state.resume ? { ...state, resume: { ...state.resume, draft: null } } : state,
      )
    },
    onError: (error) => {
      toast.error(DRAFT_CLEAR_FAILED, { description: describeError(error) })
    },
  })
}

export function useRemoveResume() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: removeResume,
    onSuccess: async () => {
      await queryClient.cancelQueries({ queryKey: resumeKeys.all })
      queryClient.setQueryData<ResumeState>(resumeKeys.all, (state) => ({
        available: state?.available ?? true,
        resume: null,
      }))
      toast.success(REMOVED)
    },
    onError: (error) => {
      toast.error(REMOVE_FAILED, { description: describeError(error) })
    },
  })
}
