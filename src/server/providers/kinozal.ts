import type { Config } from '../config'
import { createJackettProvider } from './jackett'
import type { NetworkCalls } from './jackett'
import type { Provider } from './provider'

type KinozalConfig = Pick<Config, 'jackettUrl' | 'jackettApiKey' | 'jackettKinozalIndexer'>

export function createKinozalProvider(config: KinozalConfig, calls?: NetworkCalls): Provider {
  const settings = { name: 'kinozal', indexer: config.jackettKinozalIndexer, hasForums: false } as const
  return createJackettProvider(config, settings, calls)
}
