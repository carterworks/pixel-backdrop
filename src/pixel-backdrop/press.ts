// `command-bar` and `play-toolbar` are carter.works's own elements.
const PAGE_CONTENT =
  "a, button, input, textarea, select, label, summary, [contenteditable], [tabindex], command-bar, play-toolbar, dialog, main, header";

export function isToyPress(event: PointerEvent) {
  const contact = event.pointerType === "touch" || event.pointerType === "pen";
  if (event.button !== 0 || (contact && !event.isPrimary)) return false;
  return !(
    event.target instanceof Element && event.target.closest(PAGE_CONTENT)
  );
}
