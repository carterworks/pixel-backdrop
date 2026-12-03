/** Shows and hides the settings card from its toggle button. */
export function settingsToggle(toggle, card) {
  toggle.onclick = () => {
    card.hidden = !card.hidden;
    toggle.setAttribute("aria-expanded", !card.hidden);
  };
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
