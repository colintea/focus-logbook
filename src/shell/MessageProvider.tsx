import type { ReactNode } from 'react'
import { MessageContext, useNewMessage } from './useMessage.ts'

/**
 * The message and its Undo, for the shell and the pop-out (spec 3.8, 6.5;
 * D-189). It is one message in two windows, so it is kept above both: the
 * pointer or focus on it in one stops the countdown for both, and Undo in one
 * ends it in both. Sits inside SessionLogProvider, whose changes it speaks of.
 */
export function MessageProvider({ children }: { readonly children: ReactNode }) {
  return <MessageContext value={useNewMessage()}>{children}</MessageContext>
}
