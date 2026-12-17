import './AllLinkedHaveFilesNotice.css'
import { Banner } from './Banner'

export function AllLinkedHaveFilesNotice() {
  return (
    <div className="all-linked-have-files-notice">
      <Banner
        tone="warn"
        icon="alert"
        title="The mapping holds nothing that Sonarr is missing"
        message={
          'Every linked episode already has a file. If these files hold other episodes, change the numbering, ' +
          'or select them and map them from another episode.'
        }
        role="note"
        // The message has fewer than 160 characters, so the banner shows no button that expands it.
        isExpanded={false}
        onToggle={() => {}}
      />
    </div>
  )
}
