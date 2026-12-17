import './SettingsGroupSection.css'
import './Switch.css'
import { PROVIDER_NAMES, TEST_TARGETS } from '../../shared/settings'
import type { TestTarget } from '../../shared/settings'
import type { SettingsAnswer, SettingsOptionsAnswer } from '../api'
import { summarizeTest } from '../connection-tests'
import type { TestStates } from '../connection-tests'
import { formatDateTime } from '../formats'
import { getChoiceView, getFieldText, getSecretHint, getShownProviders, getShownSwitch, toggleProvider, toggleSwitch } from '../settings-form'
import type { Edits } from '../settings-form'
import type { SettingRow, SettingsGroup } from '../settings-view'
import type { NumberedFailure } from '../use-settings-form'
import { Button } from './Button'
import { Card } from './Card'

/** What a group needs from the form of 'Settings'. */
export type SettingsFormProps = {
  answer: SettingsAnswer
  options: SettingsOptionsAnswer | null
  edits: Edits
  removedSecrets: readonly string[]
  failure: NumberedFailure | null
  /** The test of each service: running, or its result. A service without a state has no test to show. */
  tests: TestStates
  onEdit: (name: string, text: string) => void
  onSetSecretRemoval: (name: string, isRemoved: boolean) => void
  onTest: (service: TestTarget) => void
  /** Reports the Enter key in a text field. */
  onEnter: () => void
}

type ControlProps = {
  row: SettingRow
  answer: SettingsAnswer
  options: SettingsOptionsAnswer | null
  edits: Edits
  errorText: string | null
  onEdit: (name: string, text: string) => void
  onEnter: () => void
}

function TextField({ row, answer, edits, errorText, onEdit, onEnter }: ControlProps) {
  const id = `setting-${row.name}`
  const errorId = `${id}-error`
  return (
    <>
      <input
        id={id}
        type="text"
        className="text-field"
        value={getFieldText(answer, edits, row.name)}
        placeholder={row.placeholder}
        autoComplete="off"
        data-1p-ignore
        data-lpignore="true"
        spellCheck={false}
        aria-invalid={errorText !== null || undefined}
        aria-describedby={errorText === null ? undefined : errorId}
        onChange={(event) => onEdit(row.name, event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') onEnter()
        }}
      />
      {errorText !== null && (
        <p id={errorId} className="settings-error">
          {errorText}
        </p>
      )}
    </>
  )
}

function ChoiceField({ row, answer, options, edits, errorText, onEdit }: ControlProps) {
  const id = `setting-${row.name}`
  const errorId = `${id}-error`
  const reasonId = `${id}-reason`
  const view = getChoiceView(answer, options, edits, row.name)
  const reason = view.kind === 'text' ? view.reason : null
  return (
    <>
      {view.kind === 'list' ? (
        <select
          id={id}
          value={view.selected}
          aria-invalid={errorText !== null || undefined}
          aria-describedby={errorText === null ? undefined : errorId}
          onChange={(event) => onEdit(row.name, event.target.value)}
        >
          {view.entries.map((entry) => (
            <option key={entry.value} value={entry.value}>
              {entry.label}
            </option>
          ))}
        </select>
      ) : (
        <p id={id} className="settings-line settings-choice-text" aria-describedby={reason === null ? undefined : reasonId}>
          {view.text}
        </p>
      )}
      {reason !== null && (
        <p id={reasonId} className="settings-hint">
          {reason}
        </p>
      )}
      {errorText !== null && (
        <p id={errorId} className="settings-error">
          {errorText}
        </p>
      )}
    </>
  )
}

type SecretProps = ControlProps & {
  isRemoved: boolean
  onSetSecretRemoval: (name: string, isRemoved: boolean) => void
}

function SecretField({ row, answer, edits, errorText, isRemoved, onEdit, onSetSecretRemoval, onEnter }: SecretProps) {
  const id = `setting-${row.name}`
  const noteId = `${id}-note`
  const errorId = `${id}-error`
  const hint = getSecretHint(answer, edits, row.name)
  const stateText = isRemoved ? 'Will be removed when you save.' : row.text
  return (
    <>
      <div className="text-field secret-field" aria-invalid={errorText !== null || undefined}>
        <input
          id={id}
          type="password"
          value={getFieldText(answer, edits, row.name)}
          placeholder={stateText}
          autoComplete="new-password"
          data-1p-ignore
          data-lpignore="true"
          spellCheck={false}
          aria-invalid={errorText !== null || undefined}
          aria-describedby={[noteId, hint === null ? null : `${id}-hint`, errorText === null ? null : errorId].filter(Boolean).join(' ')}
          onChange={(event) => onEdit(row.name, event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') onEnter()
          }}
        />
        {isRemoved && <Button label="Keep" variant="quiet" size={36} onClick={() => onSetSecretRemoval(row.name, false)} />}
        {row.isSaved && !isRemoved && <Button label="Remove" variant="quiet" size={36} onClick={() => onSetSecretRemoval(row.name, true)} />}
      </div>
      <span id={noteId} className="visually-hidden">
        {stateText}
      </span>
      {hint !== null && (
        <p id={`${id}-hint`} className="settings-hint">
          {hint}
        </p>
      )}
      {errorText !== null && (
        <p id={errorId} className="settings-error">
          {errorText}
        </p>
      )}
    </>
  )
}

function SwitchField({ row, answer, edits, onEdit }: ControlProps) {
  const id = `setting-${row.name}`
  return (
    <>
      <div className="settings-line">
        <input
          type="checkbox"
          role="switch"
          className="switch"
          id={id}
          checked={getShownSwitch(answer, edits, row.name)}
          aria-describedby={`${id}-help`}
          onChange={(event) => onEdit(row.name, toggleSwitch(answer, row.name, event.target.checked))}
        />
      </div>
      <p id={`${id}-help`} className="settings-hint">
        {row.help}
      </p>
    </>
  )
}

const PROVIDER_HINT = 'At least one provider must stay on.'

function ProviderChecks({ row, answer, edits, errorText, onEdit }: ControlProps) {
  const shown = getShownProviders(answer, edits)
  const hintId = `setting-${row.name}-hint`
  const errorId = `setting-${row.name}-error`
  return (
    <>
      <div
        className="settings-providers"
        role="group"
        aria-labelledby={`setting-${row.name}-label`}
        aria-describedby={errorText === null ? hintId : `${hintId} ${errorId}`}
      >
        {PROVIDER_NAMES.map((provider) => (
          <label key={provider} className="settings-provider">
            <input
              type="checkbox"
              checked={shown.has(provider)}
              disabled={shown.size === 1 && shown.has(provider)}
              onChange={(event) => onEdit(row.name, toggleProvider(answer, edits, provider, event.target.checked))}
            />
            {provider}
          </label>
        ))}
        {getFieldText(answer, edits, row.name) !== '' && <Button label="Reset" variant="quiet" onClick={() => onEdit(row.name, '')} />}
      </div>
      <p id={hintId} className="settings-hint">
        {PROVIDER_HINT}
      </p>
      {errorText !== null && (
        <p id={errorId} className="settings-error">
          {errorText}
        </p>
      )}
    </>
  )
}

type SettingsGroupSectionProps = {
  group: SettingsGroup
  form: SettingsFormProps
}

/** One group of settings: its title, its test, and a card with one row for each setting. */
export function SettingsGroupSection({ group, form }: SettingsGroupSectionProps) {
  const { answer, options, edits, removedSecrets, failure, tests, onEdit, onSetSecretRemoval, onTest, onEnter } = form
  const headingId = `settings-group-${group.group}`
  const isTestHidden = group.group === 'notifications' && !getShownSwitch(answer, edits, 'TELEGRAM_ENABLED')
  const service = isTestHidden ? undefined : TEST_TARGETS.find((candidate) => candidate === group.group)
  const summary = summarizeTest(service === undefined ? undefined : tests[service])
  return (
    <section aria-labelledby={headingId}>
      <div className="settings-group-head">
        <h3 id={headingId} className="settings-group-title">
          {group.title}
        </h3>
        {service !== undefined && (
          <Button
            label="Test"
            accessibleName={`Test ${group.title}`}
            size={36}
            isBusy={summary?.outcome === 'running'}
            onClick={() => onTest(service)}
          />
        )}
      </div>
      {service !== undefined && (
        <p role="status" className="settings-test" data-outcome={summary?.outcome}>
          {summary?.text ?? ''}
        </p>
      )}
      {group.hint !== null && <p className="settings-hint settings-group-hint">{group.hint}</p>}
      <Card>
        <dl className="settings-list">
          {group.rows.map((row) => {
            const rowError = failure?.setting === row.name ? failure.errorText : null
            const control = { row, answer, options, edits, errorText: rowError, onEdit, onEnter }
            return (
              <div key={row.name} className="settings-row" data-control={row.control}>
                <dt id={`setting-${row.name}-label`}>
                  {row.control === 'static' || row.control === 'providers' ? row.label : <label htmlFor={`setting-${row.name}`}>{row.label}</label>}
                </dt>
                <dd data-setting={row.name}>
                  {row.control === 'text' && <TextField {...control} />}
                  {row.control === 'choice' && <ChoiceField {...control} />}
                  {row.control === 'secret' && (
                    <SecretField {...control} isRemoved={removedSecrets.includes(row.name)} onSetSecretRemoval={onSetSecretRemoval} />
                  )}
                  {row.control === 'providers' && <ProviderChecks {...control} />}
                  {row.control === 'switch' && <SwitchField {...control} />}
                  {row.control === 'static' && <p className="settings-line">{row.text}</p>}
                </dd>
              </div>
            )
          })}
        </dl>
      </Card>
      {group.lastError !== null && (
        <p className="settings-error settings-last-error">
          Last sending error, <time dateTime={group.lastError.at}>{formatDateTime(group.lastError.at, new Date())}</time>: {group.lastError.text}
        </p>
      )}
    </section>
  )
}
