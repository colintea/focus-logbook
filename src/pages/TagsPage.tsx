import { type FormEvent, type KeyboardEvent, type RefObject, useEffect, useEffectEvent, useRef, useState } from 'react'
import { BinIcon, PencilIcon } from '../components/icons.tsx'
import { useStatusRegion } from '../components/useStatusRegion.ts'
import { useSessionLog, useSessionLogActions, useSessionLogSource } from '../storage/useSessionLog.ts'
import {
  type NewTagView,
  runTagsPageCommand,
  TAGS_PAGE_AT_REST,
  TAGS_PAGE_WORDS,
  type TagsPage as TagsPageState,
  type TagsPageContext,
  type TagsPageEvent,
  type TagsPageFocus,
  type TagsPageRow,
  tagsPageContext,
  tagsPageStep,
  tagsPageView,
  timerSessionOf,
} from '../timer/tagsPage.ts'
import { useTimer } from '../timer/useTimer.ts'
import { usePageTitle } from './usePageTitle.ts'
import './TagsPage.css'

const NEW_MESSAGE_ID = 'tags-new-message'

/** Puts an element in a map by tag ID while it is in the page (a React 19 callback ref with cleanup). */
function keepIn<T>(map: RefObject<Map<string, T>>, tagId: string) {
  return (element: T | null) => {
    if (element === null) {
      return undefined
    }
    map.current.set(tagId, element)
    return () => {
      map.current.delete(tagId)
    }
  }
}

/** Esc in the row being edited: Cancel while renaming, Keep while confirming (spec 6.6). */
function escapeIn(dispatch: (event: TagsPageEvent) => void) {
  return (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      dispatch({ type: 'escape' })
    }
  }
}

interface NewTagFieldProps {
  readonly view: NewTagView
  readonly field: RefObject<HTMLInputElement | null>
  readonly dispatch: (event: TagsPageEvent) => void
}

/**
 * The New tag field and Add (D-102, D-110). Enter adds. At 30 tags both are
 * greyed out but stay focusable, with the limit under the field and as their
 * tooltip; the field takes no typing then (read-only, aria-disabled).
 */
function NewTagField({ view, field, dispatch }: NewTagFieldProps) {
  const { greyed, message } = view
  const tooltip = greyed && message !== null ? (
    <span className="tooltip" aria-hidden="true">
      {message}
    </span>
  ) : null
  return (
    <form
      className="tags-new"
      data-greyed={greyed}
      onSubmit={(event: FormEvent) => {
        event.preventDefault()
        dispatch({ type: 'add' })
      }}
    >
      <div className="tags-new-row">
        <label className="tags-new-label has-tooltip">
          <input
            ref={field}
            className="tags-new-field"
            type="text"
            aria-label={TAGS_PAGE_WORDS.newTag}
            placeholder={TAGS_PAGE_WORDS.newTag}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="done"
            value={view.text}
            readOnly={greyed}
            aria-disabled={greyed ? true : undefined}
            aria-invalid={!greyed && message !== null}
            aria-describedby={message !== null ? NEW_MESSAGE_ID : undefined}
            onChange={(event) => dispatch({ type: 'new_text', text: event.target.value })}
          />
          {tooltip}
        </label>
        <button
          type="submit"
          className="tags-add has-tooltip"
          aria-disabled={greyed ? true : undefined}
          aria-describedby={greyed ? NEW_MESSAGE_ID : undefined}
        >
          {TAGS_PAGE_WORDS.add}
          {tooltip}
        </button>
      </div>
      {message !== null && (
        <p id={NEW_MESSAGE_ID} className="tags-message" data-limit={greyed}>
          {message}
        </p>
      )}
    </form>
  )
}

interface RowProps {
  readonly row: TagsPageRow
  readonly dispatch: (event: TagsPageEvent) => void
  readonly pencils: RefObject<Map<string, HTMLButtonElement>>
  readonly bins: RefObject<Map<string, HTMLButtonElement>>
  readonly renameField: RefObject<HTMLInputElement | null>
  readonly keep: RefObject<HTMLButtonElement | null>
}

/** One tag's row: the name with its pencil and bin, the rename field, or the delete confirmation (D-102, D-110). */
function RowContent({ row, dispatch, pencils, bins, renameField, keep }: RowProps) {
  const messageId = `tags-message-${row.tagId}`
  switch (row.kind) {
    case 'plain':
      return (
        <div className="tags-row-plain">
          <span className="tags-name">{row.name}</span>
          {row.actions && (
            <>
              <button
                ref={keepIn(pencils, row.tagId)}
                type="button"
                className="tags-icon-button has-tooltip"
                aria-label={row.renameName}
                onClick={() => dispatch({ type: 'rename', tagId: row.tagId })}
              >
                <PencilIcon size={16} />
                <span className="tooltip" aria-hidden="true">
                  {TAGS_PAGE_WORDS.rename}
                </span>
              </button>
              <button
                ref={keepIn(bins, row.tagId)}
                type="button"
                className="tags-icon-button has-tooltip"
                aria-label={row.deleteName}
                onClick={() => dispatch({ type: 'ask_delete', tagId: row.tagId })}
              >
                <BinIcon />
                <span className="tooltip tooltip-end" aria-hidden="true">
                  {TAGS_PAGE_WORDS.delete}
                </span>
              </button>
            </>
          )}
        </div>
      )
    case 'renaming':
      // Enter saves (the form), Esc cancels.
      return (
        <form
          className="tags-rename"
          onKeyDown={escapeIn(dispatch)}
          onSubmit={(event: FormEvent) => {
            event.preventDefault()
            dispatch({ type: 'save' })
          }}
        >
          <div className="tags-rename-row">
            <input
              ref={renameField}
              className="tags-rename-field"
              type="text"
              aria-label={row.fieldName}
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="done"
              value={row.text}
              aria-invalid={row.message !== null}
              aria-describedby={row.message !== null ? messageId : undefined}
              onChange={(event) => dispatch({ type: 'rename_text', text: event.target.value })}
            />
            <button type="submit" className="tags-save">
              {TAGS_PAGE_WORDS.save}
            </button>
            <button type="button" className="tags-cancel" onClick={() => dispatch({ type: 'cancel' })}>
              {TAGS_PAGE_WORDS.cancel}
            </button>
          </div>
          {row.message !== null && (
            <p id={messageId} className="tags-message">
              {row.message}
            </p>
          )}
        </form>
      )
    case 'confirming': {
      // Inline, like the discard prompt (D-74, D-102). Keep has focus, so a stray Enter or Space is safe; Esc keeps.
      const questionId = `tags-question-${row.tagId}`
      const sentencesId = `tags-sentences-${row.tagId}`
      return (
        <div className="tags-confirm" role="group" aria-labelledby={questionId} aria-describedby={sentencesId} onKeyDown={escapeIn(dispatch)}>
          <div className="tags-confirm-text">
            <p id={questionId} className="tags-question">
              {row.question}
            </p>
            <div id={sentencesId}>
              {row.sentences.map((sentence) => (
                <p key={sentence} className="tags-sentence">
                  {sentence}
                </p>
              ))}
            </div>
            {row.message !== null && <p className="tags-message">{row.message}</p>}
          </div>
          <div className="tags-confirm-buttons">
            <button ref={keep} type="button" className="tags-keep" onClick={() => dispatch({ type: 'keep' })}>
              {TAGS_PAGE_WORDS.keep}
            </button>
            <button type="button" className="tags-delete" onClick={() => dispatch({ type: 'confirm_delete' })}>
              {TAGS_PAGE_WORDS.delete}
            </button>
          </div>
        </div>
      )
    }
  }
}

/**
 * The Tags page (spec 6.6; D-102, D-103, D-105, D-106, D-109, D-110). Display
 * only (D-69): what it shows, what each press does, what is read out and
 * where focus goes come from tagsPage.ts; this component renders the view,
 * runs each command through the session log and moves keyboard focus.
 *
 * It works in every tab (D-81). The tags come from the session log, which
 * reads them again when another tab says they changed (D-103); each change
 * of its snapshot is followed as it happens, before React re-renders, so an
 * edit whose row another tab removed closes while focus is still in it.
 */
export function TagsPage() {
  usePageTitle(TAGS_PAGE_WORDS.title)
  const log = useSessionLog()
  const { getSnapshot: logSnapshot, subscribe: subscribeLog } = useSessionLogSource()
  const { addTag, renameTag, deleteTag, readSessionTag } = useSessionLogActions()
  const { snapshot: timer, store } = useTimer()

  const [storedPage, setStoredPage] = useState<TagsPageState>(TAGS_PAGE_AT_REST)
  // The latest page, for a result or a change that comes before React re-renders.
  const latestPage = useRef<TagsPageState>(TAGS_PAGE_AT_REST)
  const view = tagsPageView(storedPage, tagsPageContext(log, timerSessionOf(timer)))
  // Each announcement once, even in the same words as the last: a retry that fails again is read out again (D-109).
  const spoken = useStatusRegion(view.spoken.text, view.spoken.count)

  const newField = useRef<HTMLInputElement>(null)
  const renameField = useRef<HTMLInputElement>(null)
  const keep = useRef<HTMLButtonElement>(null)
  const pencils = useRef(new Map<string, HTMLButtonElement>())
  const bins = useRef(new Map<string, HTMLButtonElement>())
  const rows = useRef(new Map<string, HTMLLIElement>())
  const pendingFocus = useRef<TagsPageFocus | null>(null)

  /** The page's context as it is right now: the tags and the timer from their stores. */
  function contextNow(): TagsPageContext {
    return tagsPageContext(logSnapshot(), timerSessionOf(store.getSnapshot()))
  }

  /** Runs an event: the page's next state, the command, and where focus goes after the render. */
  function dispatch(event: TagsPageEvent): void {
    const result = tagsPageStep(latestPage.current, event, contextNow())
    if (result.page !== latestPage.current) {
      latestPage.current = result.page
      setStoredPage(result.page)
    }
    if (result.focus !== null) {
      // Decided now, while a row another tab removed is still in the page.
      const inRow = result.onlyIfFocusIn === null || (rows.current.get(result.onlyIfFocusIn)?.contains(document.activeElement) ?? false)
      if (inRow) {
        pendingFocus.current = result.focus
      }
    }
    if (result.command !== null) {
      runTagsPageCommand({ addTag, renameTag, deleteTag, readSessionTag }, result.command, dispatch)
    }
  }

  const onLogChange = useEffectEvent(() => dispatch({ type: 'tags_changed' }))
  useEffect(() => subscribeLog(() => onLogChange()), [subscribeLog])

  useEffect(() => {
    const target = pendingFocus.current
    pendingFocus.current = null
    if (target === null) {
      return
    }
    switch (target.to) {
      case 'new_field':
        newField.current?.focus()
        break
      case 'rename_field':
        // Its text selected, so typing replaces it.
        renameField.current?.focus()
        renameField.current?.select()
        break
      case 'keep':
        keep.current?.focus()
        break
      case 'pencil':
        pencils.current.get(target.tagId)?.focus()
        break
      case 'bin':
        bins.current.get(target.tagId)?.focus()
        break
    }
  })

  return (
    <div className="tags-page">
      <header>
        <h1 className="page-title">{TAGS_PAGE_WORDS.title}</h1>
        {view.count !== null && <p className="tags-count">{view.count}</p>}
      </header>

      {!view.loading && (
        <div className="tags-body">
          {/* Read out from the status region below when it appears. */}
          {view.readOnly && (
            <p className="tags-unreadable" aria-hidden="true">
              {TAGS_PAGE_WORDS.unreadable}
            </p>
          )}
          {view.newTag !== null && <NewTagField view={view.newTag} field={newField} dispatch={dispatch} />}
          {view.empty && <p className="tags-empty">{TAGS_PAGE_WORDS.empty}</p>}
          {view.rows.length > 0 && (
            <ul className="tags-list" aria-label={TAGS_PAGE_WORDS.list}>
              {view.rows.map((row) => (
                // Keyed by tag, so a row keeps its element when it changes from plain to renaming and back.
                <li key={row.tagId} ref={keepIn(rows, row.tagId)} className="tags-row" data-kind={row.kind}>
                  <RowContent row={row} dispatch={dispatch} pencils={pencils} bins={bins} renameField={renameField} keep={keep} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Always in the page, so each message is read out when it appears. */}
      {/* Each add, rename and delete (D-110), and each message on a press or a result (D-105, D-109). */}
      <p className="visually-hidden" role="status">
        {spoken}
      </p>
      <p className="visually-hidden" role="status">
        {view.readOnly ? TAGS_PAGE_WORDS.unreadable : ''}
      </p>
    </div>
  )
}
