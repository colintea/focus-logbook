/** Is this a real pointer? Tooltips show on hover only for one, so a tap on a touchscreen leaves none behind (D-180). */
export function canHover(event: { readonly pointerType: string }): boolean {
  return event.pointerType !== 'touch' && window.matchMedia('(hover: hover)').matches
}
