import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { aiKeyKeys, deleteAiKey, fetchAiKey, saveAiKey, type AiKeyState } from '@/features/ai-key/ai-key-api'
import { KEY_REMOVED, KEY_SAVED, REMOVE_FAILED } from '@/features/ai-key/ai-key-copy'
import { describeError } from '@/lib/describe-error'

/** Whether a key is saved and still works. Always asked again: reading a link can find out that Google refuses it. */
export function useAiKey() {
  return useQuery({ queryKey: aiKeyKeys.all, queryFn: ({ signal }) => fetchAiKey(signal), staleTime: 0 })
}

/**
 * Saves or replaces the key. Failures are shown on the field, not as toasts. `gcTime: 0` because the mutation cache
 * keeps what was sent: the key must not stay in memory once the form is gone.
 */
export function useSaveAiKey() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (apiKey: string) => saveAiKey(apiKey),
    gcTime: 0,
    onSuccess: async (state) => {
      // An answer to an earlier question must not overwrite the new state.
      await queryClient.cancelQueries({ queryKey: aiKeyKeys.all })
      queryClient.setQueryData<AiKeyState>(aiKeyKeys.all, state)
      toast.success(KEY_SAVED)
    },
  })
}

export function useDeleteAiKey() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: deleteAiKey,
    onSuccess: async () => {
      await queryClient.cancelQueries({ queryKey: aiKeyKeys.all })
      queryClient.setQueryData<AiKeyState>(aiKeyKeys.all, (state) => state && { ...state, key: null })
      toast.success(KEY_REMOVED)
    },
    onError: (error) => {
      toast.error(REMOVE_FAILED, { description: describeError(error) })
    },
  })
}

/**
 * Reading a link was refused for want of a working key (409), whatever the page last heard. Shows that the key is not
 * there, so the card to add one replaces the link box. No request: the server has just said it.
 */
export function useMarkAiKeyRequired() {
  const queryClient = useQueryClient()
  return async () => {
    await queryClient.cancelQueries({ queryKey: aiKeyKeys.all })
    queryClient.setQueryData<AiKeyState>(aiKeyKeys.all, (state) => (state ? { ...state, key: null } : { available: true, key: null }))
  }
}
