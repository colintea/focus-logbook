/** Is this a real pointer, in the window `own`? Tooltips show on hover only for one, so a tap on a touchscreen leaves none behind (D-180). */
export function canHover(event: { readonly pointerType: string }, own: Pick<Window, 'matchMedia'> = window): boolean {
  return event.pointerType !== 'touch' && own.matchMedia('(hover: hover)').matches
}
