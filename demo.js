/** Rewrites the given query parameters in place, without a history entry. */
function setParams(entries) {
  const url = new URL(location.href);
  for (const [key, value] of entries) url.searchParams.set(key, value);
  history.replaceState(history.state, "", url);
}

/** Shows and hides the settings card from its toggle button, kept in the URL as `settings`. */
export function settingsToggle(toggle, card) {
  const show = (shown) => {
    card.hidden = !shown;
    toggle.setAttribute("aria-expanded", shown);
    setParams([["settings", shown ? "shown" : "hidden"]]);
  };
  show(new URLSearchParams(location.search).get("settings") !== "hidden");
  toggle.onclick = () => show(card.hidden);
}

/**
 * Mirrors each control's value in the URL under its id, so a copied link
 * opens on the same settings. Restores them from the URL first; a value the
 * control cannot hold, such as a select's missing option, is ignored.
 */
export function urlSettings(controls) {
  const params = new URLSearchParams(location.search);
  for (const control of controls) {
    const value = params.get(control.id);
    if (value === null) continue;
    if (control.type === "checkbox") control.checked = value === "on";
    else if (
      !(control instanceof HTMLSelectElement) ||
      [...control.options].some((option) => option.value === value)
    )
      control.value = value;
  }
  const save = () =>
    setParams(
      controls.map((control) => [
        control.id,
        control.type === "checkbox" ? (control.checked ? "on" : "off") : control.value,
      ]),
    );
  for (const control of controls)
    control.addEventListener(control.type === "range" ? "input" : "change", save);
  save();
}

/** Counts frames into the `.fps` meter: the rate, its 1% low and the last 30 s. */
export function frameMeter(meter) {
  const [rate, low, history] = ["fps-rate", "fps-low", "fps-history"].map(
    (id) => meter.querySelector(`#${id}`),
  );
  const SAMPLE_MS = 500;
  const HISTORY_MS = 30_000;
  const SLOTS = HISTORY_MS / SAMPLE_MS;
  const pad = (fps) => String(Math.round(fps)).padStart(3, " ");
  const gaps = [];
  const rates = [];
  let counted = 0;
  let since;
  let last;
  const count = (now) => {
    if (last !== undefined && now > last) {
      gaps.push({ at: now, ms: now - last });
      counted += 1;
    }
    last = now;
    since ??= now;
    if (now - since >= SAMPLE_MS) {
      while (gaps[0]?.at <= now - HISTORY_MS) gaps.shift();
      rates.push((counted * 1000) / (now - since));
      if (rates.length > SLOTS) rates.shift();
      const slowest = gaps
        .map(({ ms }) => ms)
        .sort((a, b) => b - a)
        .slice(0, Math.ceil(gaps.length / 100));
      const peak = Math.max(...rates);
      rate.textContent = `FPS: ${pad(rates.at(-1))}`;
      low.textContent = `1% low: ${pad((slowest.length * 1000) / slowest.reduce((sum, ms) => sum + ms, 0))}`;
      history.setAttribute(
        "points",
        rates
          .flatMap((value, index) => {
            const x = SLOTS - rates.length + index;
            const y = (peak - value) / peak;
            return [`${x},${y}`, `${x + 1},${y}`];
          })
          .join(" "),
      );
      meter.hidden = false;
      counted = 0;
      since = now;
    }
    requestAnimationFrame(count);
  };
  requestAnimationFrame(count);
}
