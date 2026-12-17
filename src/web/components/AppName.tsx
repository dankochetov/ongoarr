import './AppName.css'
import { PageLink } from './PageLink'

type AppNameProps = {
  name: string
  /** The page that the mark and the name open. */
  href: string
  onOpen: () => void
}

export function AppName({ name, href, onOpen }: AppNameProps) {
  return (
    // Below 768 px the name is hidden, so the link needs a name of its own.
    <PageLink href={href} className="app-name" ariaLabel={`${name}, On air`} onOpen={onOpen}>
      {/* The query is here because a browser can ignore the motion setting inside an image file. */}
      <picture className="app-name-mark">
        <source media="(prefers-reduced-motion: reduce)" srcSet="/icon.svg" />
        <img src="/icon-animated.svg" alt="" width={40} height={40} />
      </picture>
      <h1 className="visually-hidden-when-narrow">{name}</h1>
    </PageLink>
  )
}
