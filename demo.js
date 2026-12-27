function setParams(entries) {
  const url = new URL(location.href);
  for (const [key, value] of entries) url.searchParams.set(key, value);
  history.replaceState(history.state, "", url);
}

export function settingsToggle(card) {
  const toggle = document.createElement("button");
  toggle.id = "toggle";
  toggle.type = "button";
  toggle.setAttribute("aria-label", "Settings");
  toggle.setAttribute("aria-controls", card.id);
  toggle.innerHTML = `<svg viewBox="0 0 9 9" aria-hidden="true">
    <path d="M0 1h9v1H0zM2 0h2v3H2zM0 4h9v1H0zM5 3h2v3H5zM0 7h9v1H0zM2 6h2v3H2z" />
  </svg>`;
  document.body.append(toggle);
  const show = (shown) => {
    card.hidden = !shown;
    toggle.setAttribute("aria-expanded", shown);
    setParams([["settings", shown ? "shown" : "hidden"]]);
  };
  show(new URLSearchParams(location.search).get("settings") !== "hidden");
  toggle.onclick = () => show(card.hidden);
}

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

export function frameMeter() {
  const meter = document.createElement("div");
  meter.className = "fps";
  meter.hidden = true;
  meter.innerHTML = `<p></p><p></p>
    <svg viewBox="0 0 60 1" preserveAspectRatio="none" aria-hidden="true">
      <polyline></polyline>
    </svg>`;
  document.body.append(meter);
  const [rate, low] = meter.querySelectorAll("p");
  const history = meter.querySelector("polyline");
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
