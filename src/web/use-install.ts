import { useEffect, useRef, useState } from 'react'
import { detectDevice, loadIsInstallBannerHidden, saveIsInstallBannerHidden } from './install'
import type { InstallState } from './install'
import type { ChoiceStorage } from './banner-choice'

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<unknown>
}

function readIsInstalled(): boolean {
  // Safari on iOS has no display mode query for an app on the home screen, but it sets this property.
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
}

/** The event is sent once, so the listener stands from the start of the page and keeps the event until the owner needs it. */
export function useInstall(getStorage: () => ChoiceStorage) {
  const promptEvent = useRef<InstallPromptEvent | null>(null)
  const [state, setState] = useState<InstallState>(() => ({
    device: detectDevice(navigator.userAgent, navigator.maxTouchPoints),
    isInstalled: readIsInstalled(),
    isSecureContext: window.isSecureContext,
    canPrompt: false,
    isBannerHidden: loadIsInstallBannerHidden(getStorage),
  }))

  useEffect(() => {
    const keepPromptEvent = (event: Event) => {
      event.preventDefault()
      promptEvent.current = event as InstallPromptEvent
      setState((current) => ({ ...current, canPrompt: true }))
    }
    const markInstalled = () => {
      promptEvent.current = null
      setState((current) => ({ ...current, isInstalled: true, canPrompt: false }))
    }
    window.addEventListener('beforeinstallprompt', keepPromptEvent)
    window.addEventListener('appinstalled', markInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', keepPromptEvent)
      window.removeEventListener('appinstalled', markInstalled)
    }
  }, [])

  return {
    state,
    hideBanner: () => {
      setState((current) => ({ ...current, isBannerHidden: true }))
      saveIsInstallBannerHidden(getStorage)
    },
    /**
     * The browser lets a page use the event one time, so the event is dropped before the prompt starts.
     * The promise resolves with true when the owner chose, and with false when the browser refused the prompt.
     */
    prompt: async (): Promise<boolean> => {
      const event = promptEvent.current
      if (event === null) return false
      promptEvent.current = null
      try {
        await event.prompt()
        await event.userChoice
        return true
      } catch {
        return false
      } finally {
        setState((current) => ({ ...current, canPrompt: false }))
      }
    },
  }
}
