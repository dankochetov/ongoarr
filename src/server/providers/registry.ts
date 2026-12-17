import { getTopicKey } from '../../shared/topic-key'
import { getMissingSettingError } from '../config'
import type { Config } from '../config'
import { OwnerError } from '../errors'
import type { Source } from '../schema'
import type { NetworkCalls } from './jackett'
import { createKinozalProvider } from './kinozal'
import { createNyaaProvider } from './nyaa'
import { downloadTorrent, getCheckedTorrent, isHttpLink } from './link-download'
import { isIndexerDownloadLink } from './provider'
import type { FailedRead, FetchedTorrent, Provider, ProviderName, TorrentRequest } from './provider'
import { createRutrackerProvider } from './rutracker'

export type ProviderRegistry = ReturnType<typeof createProviderRegistry>

/** The registry holds only the providers that configuration turned on, so the service never calls another one. */
export function createProviderRegistry(
  providers: readonly Provider[],
  downloadLink: (url: string) => Promise<FetchedTorrent>,
) {
  const findProvider = (name: ProviderName | null) => providers.find((provider) => provider.name === name)
  return {
    providers,
    findProviderOfSource: (source: Pick<Source, 'provider'>) => findProvider(source.provider),
    startRound() {
      for (const provider of providers) provider.startRound?.()
    },
    getFailedReads(): (FailedRead & { provider: ProviderName })[] {
      return providers.flatMap((provider) => {
        const failedRead = provider.getFailedRead?.() ?? null
        return failedRead === null ? [] : [{ provider: provider.name, ...failedRead }]
      })
    },
    /**
     * Gets the torrent through the provider when it is on and can download. A link without a provider is
     * downloaded directly. A link of a provider that is off and a Jackett link are never downloaded, because only
     * a provider that is on calls Jackett or its tracker.
     */
    async getTorrent(providerName: ProviderName | null, request: TorrentRequest): Promise<FetchedTorrent> {
      const provider = findProvider(providerName)
      if (provider?.capabilities.includes('torrentDownload')) return provider.getTorrent(request)
      const { url, topicUrl } = request
      if (providerName === null && isHttpLink(url) && !isIndexerDownloadLink(url)) return downloadLink(url)
      const topicKey = getTopicKey(topicUrl) ?? getTopicKey(url)
      if (topicKey === null && !isHttpLink(url)) {
        throw new OwnerError('The URL is neither a torrent link nor a tracker topic.')
      }
      throw new OwnerError(
        `No provider that is on can get ${topicKey === null ? 'the release' : `the topic ${topicKey}`}. ` +
          "Add the provider of its tracker to PROVIDERS in 'Settings', or use a download link of the release.",
      )
    },
  }
}

type ProvidersConfig = Parameters<typeof createRutrackerProvider>[0] &
  Parameters<typeof createKinozalProvider>[0] &
  Pick<Config, 'providers' | 'jackettApiKey'>

const ASYNC_PROVIDER_METHODS = ['searchTitle', 'getTorrent', 'searchById', 'getTrackList', 'checkIndexer', 'readForumFeed', 'getForumHashes']

/** A provider that reads through Jackett, while Jackett has no API key: every read is refused and no request leaves. */
function refuseWithoutJackettKey(provider: Provider): Provider {
  const error = getMissingSettingError('JACKETT_API_KEY')
  return new Proxy(provider, {
    get: (target, property) =>
      typeof property === 'string' && ASYNC_PROVIDER_METHODS.includes(property) && property in target
        ? () => Promise.reject(error)
        : Reflect.get(target, property),
  })
}

export function createConfiguredProviders(config: ProvidersConfig, calls?: NetworkCalls): ProviderRegistry {
  const hasJackettKey = config.jackettApiKey !== ''
  const withJackett = (provider: Provider) => (hasJackettKey ? provider : refuseWithoutJackettKey(provider))
  const factories: Record<ProviderName, () => Provider> = {
    rutracker: () => withJackett(createRutrackerProvider(config, calls)),
    kinozal: () => withJackett(createKinozalProvider(config, calls)),
    nyaa: () => createNyaaProvider(calls),
  }
  const providers = config.providers.flatMap((name) => factories[name]())
  const downloadLink = calls === undefined ? downloadTorrent : (url: string) => getCheckedTorrent(url, calls.getFile)
  return createProviderRegistry(providers, downloadLink)
}
