import { IconButton } from './IconButton'

type ThemeSwitchProps = {
  theme: 'dark' | 'light'
  onToggle: () => void
}

export function ThemeSwitch({ theme, onToggle }: ThemeSwitchProps) {
  const isDark = theme === 'dark'
  return (
    <IconButton
      icon={isDark ? 'sun' : 'moon'}
      ariaLabel={isDark ? 'Switch to the light theme' : 'Switch to the dark theme'}
      onClick={onToggle}
    />
  )
}
