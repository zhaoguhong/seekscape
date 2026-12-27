type Move = { from: number; to: number }
export type OrderAction = Move | 'undo' | 'redo'

// Keep one order and a bounded list of reversible moves, even for very long
// collections. Membership, private notes and coordinates stay outside history.
export interface OrderHistory {
	ids: string[]
	steps: Move[]
	cursor: number
	last: Move
}

export function sameOrder(a: string[], b: string[]) {
	return a === b || (a.length === b.length && a.every((id, i) => id === b[i]))
}

export function movedOrder(ids: string[], { from, to }: Move) {
	const next = [...ids]
	next.splice(to, 0, ...next.splice(from, 1))
	return next
}

export function changeOrder(
	ids: string[],
	history: OrderHistory | undefined,
	action: OrderAction,
): OrderHistory | undefined {
	// Another tab or a membership edit can invalidate every stored position.
	const current = history && sameOrder(history.ids, ids) ? history : undefined
	let steps = current?.steps ?? []
	let cursor = current?.cursor ?? 0
	let last: Move
	if (action === 'undo') {
		if (!cursor) return
		const step = steps[--cursor]
		last = { from: step.to, to: step.from }
	} else if (action === 'redo') {
		if (cursor >= steps.length) return
		last = steps[cursor++]
	} else {
		if (!ids[action.from] || !ids[action.to] || action.from === action.to) return
		last = action
		steps = [...steps.slice(0, cursor), action].slice(-100)
		cursor = steps.length
	}
	return { ids: movedOrder(ids, last), steps, cursor, last }
}
