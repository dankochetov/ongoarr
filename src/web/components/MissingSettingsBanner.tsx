import type { MissingSetting } from '../../shared/settings'
import { Banner } from './Banner'

type MissingSettingsBannerProps = {
  settings: readonly MissingSetting[]
  onContinueSetup: () => void
}

export function getMissingSettingsTitle(settings: readonly MissingSetting[]): string {
  const labels = settings.map(({ label }) => label)
  return labels.length === 1
    ? `The service does no work, because the ${labels[0]} is not set.`
    : `The service does no work, because these settings are not set: ${labels.join(', ')}.`
}

export function MissingSettingsBanner({ settings, onContinueSetup }: MissingSettingsBannerProps) {
  if (settings.length === 0) return null
  return (
    <Banner
      tone="warn"
      icon="alert"
      title={getMissingSettingsTitle(settings)}
      message="Continue the setup to enter the missing values. The service starts to work after you save them."
      actions={[{ label: 'Continue setup', icon: 'arrow', onClick: onContinueSetup }]}
      role="note"
      // The message has at most 160 characters, so the banner shows no button that expands it.
      isExpanded={false}
      onToggle={() => {}}
    />
  )
}
