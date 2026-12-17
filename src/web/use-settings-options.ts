import { useEffect, useRef, useState } from 'react'
import { sendSettingsOptionsRequest } from './api'
import type { SettingsOptionsAnswer } from './api'

/**
 * The root folders and the quality profiles that Sonarr and Radarr report. This is its own request, so a slow library
 * never delays 'Settings'. The value is null while the request runs. reload gives the new answer too.
 */
export function useSettingsOptions(isOpen: boolean) {
  const [options, setOptions] = useState<SettingsOptionsAnswer | null>(null)
  // Rises with each request and each close, so that only the newest request sets the value.
  const requestNumber = useRef(0)

  async function load(): Promise<SettingsOptionsAnswer> {
    requestNumber.current += 1
    const number = requestNumber.current
    setOptions(null)
    const result = await sendSettingsOptionsRequest()
    const answer: SettingsOptionsAnswer =
      'answer' in result ? result.answer : { sonarr: { errorText: result.errorText }, radarr: { errorText: result.errorText } }
    if (requestNumber.current === number) setOptions(answer)
    return answer
  }

  useEffect(() => {
    if (isOpen) void load()
    else requestNumber.current += 1
  }, [isOpen])

  return { options, reload: load }
}
