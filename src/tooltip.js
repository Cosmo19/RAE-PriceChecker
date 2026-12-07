// Instant tooltips for any element with a data-tip attribute. One shared
// element and delegated listeners, so it keeps working after DataTables
// redraws rows. Line breaks in data-tip are shown.

let tip;
let current = null;

function show(el) {
  current = el;
  tip.textContent = el.dataset.tip;
  tip.hidden = false;
  const r = el.getBoundingClientRect();
  const t = tip.getBoundingClientRect();
  const gap = 6;
  let top = r.bottom + gap;
  if (top + t.height > window.innerHeight - 4) top = r.top - t.height - gap; // flip above when no room below
  let left = Math.min(Math.max(4, r.left), window.innerWidth - t.width - 4);
  tip.style.top = `${Math.max(4, top)}px`;
  tip.style.left = `${left}px`;
}

function hide() {
  current = null;
  tip.hidden = true;
}

export function initTooltips() {
  tip = document.createElement('div');
  tip.className = 'app-tip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  document.body.append(tip);

  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (el && el !== current) show(el);
    else if (!el && current) hide();
  });
  document.addEventListener('focusin', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (el) show(el);
  });
  document.addEventListener('focusout', hide);
  // Positions go stale when anything scrolls; hide rather than float in the wrong place.
  document.addEventListener('scroll', hide, true);
  window.addEventListener('blur', hide);
}
