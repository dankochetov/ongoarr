import { Banner } from './Banner'

type PreviewFailureProps = {
  /** The error text of the failed preview request. */
  message: string
  isExpanded: boolean
  onToggle: () => void
  /** True while the preview loads again over the rows that the banner stands above. */
  isRetryBusy?: boolean
  /** Disables every button of the banner. */
  isDisabled?: boolean
  onRetry: () => void
  /** Without it the banner has 'Try again' alone, like above the rows of a later preview that failed. */
  onChangeSeries?: () => void
}

export function PreviewFailure(props: PreviewFailureProps) {
  const { message, isExpanded, onToggle, isRetryBusy = false, isDisabled = false, onRetry, onChangeSeries } = props
  return (
    <Banner
      tone="bad"
      icon="alert"
      role="alert"
      title="The preview did not load"
      message={message}
      isExpanded={isExpanded}
      isDisabled={isDisabled}
      onToggle={onToggle}
      actions={[
        { label: 'Try again', icon: 'refresh', isBusy: isRetryBusy, isDisabled, onClick: onRetry },
        ...(onChangeSeries === undefined ? [] : [{ label: 'Choose another series', onClick: onChangeSeries }]),
      ]}
    />
  )
}
