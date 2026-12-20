import { useEffect, useRef } from 'react'

export default function ShareLinkField({ url, label, selectOnOpen = false }: {
  url: string; label: string; selectOnOpen?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (selectOnOpen) input.current?.focus()
  }, [url, selectOnOpen])

  const select = (field: HTMLInputElement) => {
    field.select()
    field.scrollLeft = 0
  }
  return <input ref={input} className="share-link-field" type="text" readOnly aria-label={label} value={url}
    onFocus={event => select(event.currentTarget)} onClick={event => {
      const field = event.currentTarget
      // A click on an existing selection can collapse it after the click handler.
      requestAnimationFrame(() => { if (field === document.activeElement) select(field) })
    }}/>
}
