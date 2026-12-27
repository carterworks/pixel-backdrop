import { isToyPress } from "./press.ts";

const HOLDING = "data-backdrop-holding";

const forwarded = (type: string, event: PointerEvent) =>
  new PointerEvent(type, {
    clientX: event.clientX,
    clientY: event.clientY,
    pointerId: event.pointerId,
    pointerType: event.pointerType,
    button: event.button,
    buttons: event.buttons,
    isPrimary: event.isPrimary,
  });

export function relayPointer(canvas: EventTarget): () => void {
  let hold: PointerEvent | undefined;
  // A touch grabs at once: waiting to tell a hold from a swipe lost every quick drag to the scroll.
  let grabbed = false;

  const forward = (type: string, event: PointerEvent) =>
    canvas.dispatchEvent(forwarded(type, event));

  const endHold = () => {
    hold = undefined;
    grabbed = false;
    document.documentElement.removeAttribute(HOLDING);
  };

  const release = () => {
    const held = hold;
    endHold();
    if (held !== undefined) forward("pointercancel", held);
  };

  const onPointerMove = (event: PointerEvent) => {
    if (
      event.pointerType === "touch" &&
      !(grabbed && event.pointerId === hold?.pointerId)
    ) {
      return;
    }
    forward("pointermove", event);
  };

  const onPointerDown = (event: PointerEvent) => {
    if (!isToyPress(event)) return;
    release();
    hold = event;
    grabbed = event.pointerType === "touch";
    // Suppresses selection by style, as `preventDefault` here would break touch scrolling.
    document.documentElement.setAttribute(HOLDING, "");
    getSelection()?.removeAllRanges();
    forward("pointerdown", event);
  };

  const onPointerEnd = (event: PointerEvent) => {
    if (event.pointerId !== hold?.pointerId) return;
    endHold();
    forward(event.type, event);
  };

  // Touches carry no pointer id, so this waits for the last finger to lift.
  const onTouchEnd = (event: TouchEvent) => {
    if (grabbed && event.touches.length === 0) release();
  };

  // Only this stops a scroll in iOS Safari. `touchstart` is left alone, as cancelling it swallows the tap's click.
  const onTouchMove = (event: TouchEvent) => {
    if (grabbed && event.cancelable) event.preventDefault();
  };

  // Firefox ignores `user-select: none` for a press on <html> itself.
  const onSelectStart = (event: Event) => {
    if (hold !== undefined) event.preventDefault();
  };

  const onPointerLeave = () =>
    canvas.dispatchEvent(
      new PointerEvent("pointerleave", { pointerType: "mouse" }),
    );

  const listening = new AbortController();
  const { signal } = listening;
  const passive = { passive: true, signal };
  window.addEventListener("pointermove", onPointerMove, passive);
  window.addEventListener("pointerdown", onPointerDown, passive);
  window.addEventListener("pointerup", onPointerEnd, passive);
  window.addEventListener("pointercancel", onPointerEnd, passive);
  window.addEventListener("blur", release, passive);
  // The swap replaces <html>'s attributes, so a hold must not outlive its styles.
  document.addEventListener("astro:before-swap", release, { signal });
  // Browsers decide whether a touch may block scrolling as it begins, so this is registered up front.
  window.addEventListener("touchmove", onTouchMove, { passive: false, signal });
  window.addEventListener("touchend", onTouchEnd, passive);
  window.addEventListener("touchcancel", onTouchEnd, passive);
  document.addEventListener("mouseleave", onPointerLeave, { signal });
  document.addEventListener("selectstart", onSelectStart, { signal });

  return () => {
    release();
    listening.abort();
  };
}
