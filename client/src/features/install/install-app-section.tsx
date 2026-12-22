import { useSyncExternalStore } from 'react'
import { Button } from '@/components/ui/button'
import {
  ANDROID_SHARE_NOTE,
  BROWSER_STEPS,
  INSTALL_APP,
  IOS_STEPS,
  SECTION_TITLE,
} from '@/features/install/install-copy'
import {
  getInstallState,
  promptInstall,
  subscribeInstallPrompt,
  type InstallState,
} from '@/features/install/install-prompt'

function useInstallState(): InstallState {
  return useSyncExternalStore(subscribeInstallPrompt, getInstallState, () => 'other')
}

/**
 * How to install JobVault as an app, for the profile page. The browser's own install prompt is a
 * button when offered; otherwise the device's menu steps are shown. Hidden inside an installed app.
 */
export function InstallAppSection() {
  const state = useInstallState()
  if (state === 'installed') return null

  const steps = state === 'ios' ? IOS_STEPS : BROWSER_STEPS

  return (
    <section
      aria-labelledby="install-app-title"
      className="mt-8 flex max-w-xl flex-col gap-4 rounded-lg border border-border bg-card p-6 text-card-foreground"
    >
      <h2 id="install-app-title" className="text-xl font-semibold">
        {SECTION_TITLE}
      </h2>
      {state === 'prompt' ? (
        <div>
          <Button type="button" onClick={() => void promptInstall()}>
            {INSTALL_APP}
          </Button>
        </div>
      ) : (
        <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-muted-foreground">
          {steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      )}
      <p className="text-sm text-muted-foreground">{ANDROID_SHARE_NOTE}</p>
    </section>
  )
}
