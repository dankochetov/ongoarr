import { useEffect, useState } from 'react'
import type { ConnectionTestResult, SaveSettingsRequest, SettingsAnswer, SettingsOptionsAnswer, TestNotificationsRequest, TestSettingsRequest } from '../api'
import { SettingsModal } from '../components/SettingsModal'
import { SetupModal } from '../components/SetupModal'
import type { InstallState } from '../install'
import { useSettingsScreen } from '../use-settings-screen'
import { useSetupScreen } from '../use-setup-screen'

/** The default page runs as an installed app, so 'Settings' shows no row 'Install as app'. */
const INSTALLED_APP: InstallState = { device: 'other', isInstalled: true, isSecureContext: true, canPrompt: false, isBannerHidden: false }

/** A page with the button that opens 'Settings', so that a story can check the focus after the close. */
export function SettingsModalHarness({
  startsOpen = false,
  install = INSTALLED_APP,
  onSaved = () => {},
}: {
  startsOpen?: boolean
  install?: InstallState
  onSaved?: () => void
}) {
  const [isOpen, setIsOpen] = useState(startsOpen)
  const screen = useSettingsScreen(isOpen, () => setIsOpen(false), onSaved)
  return (
    <>
      <button type="button" onClick={() => setIsOpen(true)}>
        Open Settings
      </button>
      <SettingsModal {...screen} install={install} onPromptInstall={async () => true} />
    </>
  )
}

/** A page with the button that opens the setup, as the banner of the missing settings does. */
export function SetupModalHarness({ missing, startsOpen = true, onSaved = () => {} }: { missing: readonly string[]; startsOpen?: boolean; onSaved?: () => void }) {
  const screen = useSetupScreen(onSaved)
  useEffect(() => {
    if (startsOpen) screen.open(missing)
  }, [])
  return (
    <>
      <button type="button" onClick={() => screen.open(missing)}>
        Continue setup
      </button>
      <SetupModal {...screen} />
    </>
  )
}

export type SaveReply =
  | { status: 200; answer: SettingsAnswer; tests?: ConnectionTestResult[] }
  | { status: 400; error: string; setting?: string }

type TestReply = { status: 200; result: ConnectionTestResult } | { status: 400; error: string; setting?: string }

/** Stands in for the service while a story runs. It returns the function that puts the real fetch back. */
export function stubSettingsApi(
  answer: SettingsAnswer,
  save: (request: SaveSettingsRequest) => SaveReply | Promise<SaveReply>,
  options: SettingsOptionsAnswer = { sonarr: { rootFolders: [], qualityProfiles: [] }, radarr: null },
  onReadOptions: () => void = () => {},
  onTest: (request: TestSettingsRequest) => TestReply | Promise<TestReply> = failTheTest,
  onTestNotifications: (request: TestNotificationsRequest) => TestReply | Promise<TestReply> = failTheTest,
) {
  const realFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.origin)
    if (url.pathname === '/api/settings/options') {
      onReadOptions()
      return Response.json(options)
    }
    if (url.pathname === '/api/settings/test-notifications') {
      const reply = await onTestNotifications(JSON.parse(String(init?.body)) as TestNotificationsRequest)
      return reply.status === 200
        ? Response.json(reply.result)
        : Response.json({ error: reply.error, setting: reply.setting }, { status: 400 })
    }
    if (url.pathname === '/api/settings/test') {
      const reply = await onTest(JSON.parse(String(init?.body)) as TestSettingsRequest)
      return reply.status === 200
        ? Response.json(reply.result)
        : Response.json({ error: reply.error, setting: reply.setting }, { status: 400 })
    }
    if (url.pathname !== '/api/settings') return realFetch(input, init)
    if (init?.method !== 'POST') return Response.json(answer)
    const reply = await save(JSON.parse(String(init.body)) as SaveSettingsRequest)
    return reply.status === 200
      ? Response.json({ ...reply.answer, tests: reply.tests ?? [] })
      : Response.json({ error: reply.error, setting: reply.setting }, { status: 400 })
  }
  return () => {
    globalThis.fetch = realFetch
  }
}

function failTheTest(): never {
  throw new Error('The story does not expect a test request.')
}
