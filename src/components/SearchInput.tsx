import { useLayoutEffect, useRef, type ComponentPropsWithoutRef, type RefObject } from 'react'

interface Props extends Omit<ComponentPropsWithoutRef<'input'>, 'type' | 'value' | 'onChange' | 'onInput'> {
	inputRef: RefObject<HTMLInputElement | null>
	value: string
	onValueChange: (text: string) => void
}

// Let the browser own the live edit. An arriving directory, a focus change or
// a map redraw must not rewrite pre-edit text. Sync external changes (Back,
// choosing an example, clearing the query) only when the query itself changes.
export default function SearchInput({ inputRef, value, onValueChange, onKeyDown, onBlur, ...props }: Props) {
	const composing = useRef(false)
	useLayoutEffect(() => {
		const input = inputRef.current
		if (input && !composing.current && input.value !== value) input.value = value
	}, [inputRef, value])
	function commit(input: HTMLInputElement) {
		if (input.value !== value) onValueChange(input.value)
	}
	return (
		<input
			{...props}
			type="search"
			ref={inputRef}
			defaultValue={value}
			onCompositionStart={() => {
				composing.current = true
			}}
			onCompositionEnd={(event) => {
				composing.current = false
				commit(event.currentTarget)
			}}
			onInput={(event) => {
				if (!composing.current && !(event.nativeEvent as InputEvent).isComposing) commit(event.currentTarget)
			}}
			onBlur={(event) => {
				if (composing.current) {
					composing.current = false
					commit(event.currentTarget)
				}
				onBlur?.(event)
			}}
			onKeyDown={(event) => {
				if (composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
					if (event.key === 'Enter' && event.currentTarget.form) event.preventDefault()
					event.stopPropagation()
					return
				}
				onKeyDown?.(event)
			}}
		/>
	)
}
