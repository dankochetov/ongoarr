import './TopBar.css'
import type { Ref } from 'react'
import { LIBRARY_PATH } from '../../shared/detail-paths'
import { ON_AIR_PATH } from '../route'
import type { Theme } from '../theme'
import { ActivityButton } from './ActivityButton'
import { AppName } from './AppName'
import { CommandField } from './CommandField'
import { IconButton } from './IconButton'
import { PageLink } from './PageLink'
import { ThemeSwitch } from './ThemeSwitch'

type TopBarProps = {
  isApplePlatform: boolean
  downloadingCount: number
  /** The number of the failed jobs that need attention. */
  failedCount: number
  theme: Theme
  currentPage: 'onAir' | 'library'
  commandFieldRef?: Ref<HTMLButtonElement>
  onOpenPalette: () => void
  onOpenAdd: () => void
  onOpenActivity: () => void
  onToggleTheme: () => void
  onOpenSettings: () => void
  onNavigate: (path: string) => void
}

export function TopBar(props: TopBarProps) {
  const { isApplePlatform, theme, commandFieldRef, onOpenPalette, onToggleTheme } = props
  return (
    <header className="top-bar">
      <div className="top-bar-content">
        <AppName name="Ongoarr" href={ON_AIR_PATH} onOpen={() => props.onNavigate(ON_AIR_PATH)} />
        <nav className="top-bar-links" aria-label="Pages">
          <PageLink
            href={ON_AIR_PATH}
            className="top-bar-link"
            isCurrent={props.currentPage === 'onAir'}
            onOpen={() => props.onNavigate(ON_AIR_PATH)}
          >
            On air
          </PageLink>
          <PageLink
            href={LIBRARY_PATH}
            className="top-bar-link"
            isCurrent={props.currentPage === 'library'}
            onOpen={() => props.onNavigate(LIBRARY_PATH)}
          >
            Library
          </PageLink>
        </nav>
        <CommandField ref={commandFieldRef} isApplePlatform={isApplePlatform} onOpen={onOpenPalette} />
        <div className="top-bar-tools">
          <IconButton icon="plus" ariaLabel="Add a series or a movie" onClick={props.onOpenAdd} />
          <ActivityButton
            downloadingCount={props.downloadingCount}
            failedCount={props.failedCount}
            onOpen={props.onOpenActivity}
          />
          <IconButton className="top-bar-settings" icon="gear" ariaLabel="Settings" onClick={props.onOpenSettings} />
          <ThemeSwitch theme={theme} onToggle={onToggleTheme} />
        </div>
      </div>
    </header>
  )
}
