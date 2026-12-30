/**
 * The browser side of `kit shots`: finding the parts of the Wagtail admin and the website to
 * capture. Kept apart from the command so the page scripts can be read in one place. Every
 * function here but HIDE_DEV_TOOLBAR runs inside the page, so each one is self-contained.
 *
 * The admin's markup these rely on (Wagtail 7.4):
 *   [data-field][data-contentpath="<name>"]       a field of the edited model, by its name
 *   [data-field-wrapper]                          a field with its help text and input
 *   section.w-panel [data-panel-heading-text]     a section of the form and its heading
 *   #id_<name>-FORMS > [data-inline-panel-child]  the rows of an inline panel
 *   [data-streamfield-stream-container] > [data-streamfield-child]   the blocks of a StreamField
 *   [role=tab][aria-controls], [role=tabpanel]    the editor's tabs
 *   [data-side-panel="<key>"] h2, [data-side-panel-toggle="<key>"]   side panels and their buttons
 */

/** Hides Astro's dev toolbar, which isn't part of the site. Runs in every frame, previews too. */
export const HIDE_DEV_TOOLBAR = `
document.addEventListener('DOMContentLoaded', () => {
  const s = document.createElement('style');
  s.textContent = 'astro-dev-toolbar, astro-dev-overlay { display: none !important; }';
  document.head.appendChild(s);
});`;

/**
 * Finds a part of an editor and marks it (data-kit-target) for hideFloating and markedRect:
 * fields (by name, from first to last), a row of an inline panel or StreamField ([name, n]), or a
 * section of the form by its heading. Returns { tab } with the id of the tab to open first when
 * the part is on a tab that isn't showing (null when it is), or { error }.
 * @param {{ fields?: string[], row?: [string, number], section?: string }} part
 */
export function markPart({ fields, row, section }) {
  const clean = (t) => (t ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  // the edited model's own fields, not those of a row or a block with the same name
  const own = (el) => !el.closest('[data-inline-panel-child], [data-streamfield-child]');
  const field = (name) => [...document.querySelectorAll('[data-field][data-contentpath]')].find((el) => el.dataset.contentpath === name && own(el));
  // a field with its label: the largest box around it that holds no other field
  const block = (el) => {
    const wrapper = el.closest('[data-field-wrapper]') ?? el;
    let box = wrapper;
    for (let p = box.parentElement; p && !p.matches('[role=tabpanel], form, main, .w-form-width'); p = p.parentElement) {
      if ([...p.querySelectorAll('[data-field-wrapper]')].some((w) => !wrapper.contains(w))) break;
      box = p;
    }
    return box;
  };
  const headingOf = (s) => clean(s.querySelector(':scope > .w-panel__header [data-panel-heading-text]')?.textContent);
  let els;
  if (fields) {
    const found = fields.map(field);
    const missing = [...new Set(fields.filter((_, i) => !found[i]))];
    if (missing.length) {
      const names = [...new Set([...document.querySelectorAll('[data-field][data-contentpath]')].filter(own).map((el) => el.dataset.contentpath))];
      return { error: `this screen shows no field ${missing.map((m) => `"${m}"`).join(', ')}. Its fields: ${names.join(', ') || 'none'}` };
    }
    els = found.map(block);
  } else if (row) {
    const [name, index] = row;
    let items;
    const formset = document.getElementById(`id_${name}-FORMS`);
    if (formset) {
      items = [...formset.querySelectorAll(':scope > [data-inline-panel-child]')].filter((c) => !c.classList.contains('deleted') && getComputedStyle(c).display !== 'none');
    } else {
      const stream = field(name)?.querySelector('[data-streamfield-stream-container]');
      if (!stream) return { error: `"${name}" is neither an inline panel nor a StreamField on this screen` };
      items = [...stream.querySelectorAll(':scope > [data-streamfield-child]')];
    }
    if (index >= items.length) return { error: `"${name}" has ${items.length} rows, so there is no row ${index} (rows count from 0)` };
    els = [items[index].querySelector(':scope > section.w-panel') ?? items[index]];
  } else {
    const sections = [...document.querySelectorAll('section.w-panel')];
    const found = sections.find((s) => headingOf(s) === clean(section));
    if (!found) {
      const top = sections.filter((s) => own(s) && headingOf(s)).map((s) => s.querySelector('[data-panel-heading-text]').textContent.trim());
      return { error: `no side panel or section "${section}" on this screen. Its sections: ${[...new Set(top)].join(', ') || 'none'}` };
    }
    els = [found];
  }
  for (const el of document.querySelectorAll('[data-kit-target]')) el.removeAttribute('data-kit-target');
  for (const el of els) el.setAttribute('data-kit-target', '');
  const tabpanel = els[0].closest('[role=tabpanel]');
  if (tabpanel?.hidden) return { tab: document.querySelector(`[role=tab][aria-controls="${tabpanel.id}"]`)?.id ?? null };
  return { tab: null };
}

/** Marks an element as the part to capture (for a selector or a side panel). */
export function mark(el) {
  for (const old of document.querySelectorAll('[data-kit-target]')) old.removeAttribute('data-kit-target');
  el.setAttribute('data-kit-target', '');
}

/**
 * Draws a ring around an element (a shot's `mark`), to show readers where to click. The ring is
 * drawn on a layer over the page, so the page's layout doesn't move, and is kept on its element
 * while the page scrolls or the window grows. It disappears while the element is hidden (for
 * example the sidebar, hidden while a part of the admin is captured). Returns the number of rings.
 */
export function ringAround(el) {
  let layer = document.querySelector('[data-kit-mark-layer]');
  if (!layer) {
    layer = document.createElement('div');
    layer.setAttribute('data-kit-mark-layer', '');
    layer.style.cssText = 'position: fixed; inset: 0; z-index: 2147483647; pointer-events: none; overflow: hidden;';
    document.body.appendChild(layer);
    const rings = [];
    // the gap between the element and the ring, and the ring's width, in CSS pixels
    const gap = 4;
    const width = 3;
    const place = () => {
      for (const { target, ring } of rings) {
        const r = target.getBoundingClientRect();
        const shown = target.isConnected && r.width > 0 && r.height > 0 && target.checkVisibility({ visibilityProperty: true, opacityProperty: true });
        ring.style.display = shown ? 'block' : 'none';
        if (!shown) continue;
        // kept inside the window, so a ring around something at its edge (a sidebar item) shows whole
        const out = gap + width;
        const left = Math.max(r.left - out, 1);
        const top = Math.max(r.top - out, 1);
        const right = Math.min(r.right + out, innerWidth - 1);
        const bottom = Math.min(r.bottom + out, innerHeight - 1);
        Object.assign(ring.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
      }
    };
    layer.kitAdd = (target) => {
      const ring = document.createElement('div');
      // a strong orange that reads on the admin's white, its dark sidebar and its teal buttons,
      // with a thin white edge for dark backgrounds and photographs
      ring.style.cssText = `position: absolute; box-sizing: border-box; border: ${width}px solid #ff6a00; border-radius: 8px; box-shadow: 0 0 0 1.5px rgba(255, 255, 255, 0.9), inset 0 0 0 1px rgba(255, 255, 255, 0.6);`;
      layer.appendChild(ring);
      rings.push({ target, ring });
      place();
    };
    addEventListener('scroll', place, { capture: true, passive: true });
    addEventListener('resize', place);
    const follow = () => {
      place();
      requestAnimationFrame(follow);
    };
    requestAnimationFrame(follow);
  }
  layer.kitAdd(el);
  return layer.children.length;
}

/**
 * Hides the page's fixed and sticky parts (the admin's sticky header and action bar, the
 * sidebar, a site's floating header or cookie bar) that are neither inside nor around the marked
 * parts, so they don't cover them. Layout doesn't change. The rings of `mark` stay.
 */
export function hideFloating() {
  const targets = [...document.querySelectorAll('[data-kit-target]')];
  let hidden = 0;
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('[data-kit-mark-layer]')) continue;
    const { position } = getComputedStyle(el);
    if ((position === 'fixed' || position === 'sticky') && !targets.some((t) => el.contains(t) || t.contains(el))) {
      el.style.setProperty('visibility', 'hidden', 'important');
      hidden++;
    }
  }
  return hidden;
}

/**
 * Readies a side panel for its shot: hides the grip that resizes the panels (it sits on the
 * panel's left edge), and shortens a preview that reaches below the window, so what the website
 * pins to the bottom of its window (the starter's Preview badge) shows whole. Run again after the
 * window's height changes.
 */
export function preparePanel() {
  for (const grip of document.querySelectorAll('.form-side__resize-grip-container')) grip.style.setProperty('visibility', 'hidden', 'important');
  const frame = document.querySelector('[data-kit-target] iframe');
  if (!frame) return null;
  frame.style.removeProperty('height');
  const r = frame.getBoundingClientRect();
  if (r.bottom <= innerHeight || !frame.offsetHeight) return null;
  // a device-size preview is scaled down with a transform: its height is in unscaled pixels
  const scale = r.height / frame.offsetHeight;
  frame.style.setProperty('height', `${Math.floor((innerHeight - r.top - 8) / scale)}px`, 'important');
  return { before: Math.round(r.bottom), after: Math.round(frame.getBoundingClientRect().bottom) };
}

/**
 * The rectangle around the marked parts, after scrolling the first one near the top of the
 * window (block "start") or to its middle ("center"). For a side panel (`panel`), the panel as it
 * stands, down to the end of what it shows; `fits` is false while something in it still scrolls.
 * @param {{ pad?: number, block?: 'start' | 'center', panel?: boolean }} options
 */
export function markedRect({ pad = 0, block = 'start', panel = false }) {
  const els = [...document.querySelectorAll('[data-kit-target]')];
  if (!els.length) return { error: 'nothing to capture: the part went away (did an action close it?)' };
  if (panel) {
    const el = els[0];
    const r = el.getBoundingClientRect();
    let bottom = r.top;
    for (const child of el.querySelectorAll('*')) {
      const b = child.getBoundingClientRect();
      if (b.width && b.height && getComputedStyle(child).visibility !== 'hidden') bottom = Math.max(bottom, b.bottom);
    }
    const scrolls = [el.closest('[data-form-side]') ?? el, el, ...el.querySelectorAll('*')].some(
      (e) => e.scrollHeight > e.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(e).overflowY),
    );
    return { x: r.left, y: r.top, r: r.right, b: Math.min(r.bottom, bottom + 16), fits: !scrolls };
  }
  // instant: the admin scrolls inside its main area, smoothly, which would move the part after
  // it was measured
  els[0].scrollIntoView({ block, behavior: 'instant' });
  if (block === 'start') {
    let box = els[0].parentElement;
    while (box && !(box.scrollHeight > box.clientHeight && /(auto|scroll)/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    (box ?? document.scrollingElement).scrollBy({ top: -(pad + 8), behavior: 'instant' });
  }
  const rs = els.map((e) => e.getBoundingClientRect());
  if (rs.every((r) => !r.width || !r.height)) return { error: 'the part is on the page but hidden (in a collapsed section?)' };
  return { x: Math.min(...rs.map((r) => r.left)), y: Math.min(...rs.map((r) => r.top)), r: Math.max(...rs.map((r) => r.right)), b: Math.max(...rs.map((r) => r.bottom)) };
}

/** The editor's tabs: [{ id, label }]. */
export function tabsOf() {
  return [...document.querySelectorAll('[role=tab]')].map((t) => ({ id: t.id, label: (t.innerText ?? '').split('\n')[0].trim() }));
}

/** The editor's side panels: [{ key, title, open }]. */
export function sidePanelsOf() {
  return [...document.querySelectorAll('[data-side-panel]')].map((p) => ({
    key: p.dataset.sidePanel,
    title: (p.querySelector('h2')?.textContent ?? p.dataset.sidePanel).replace(/\s+/g, ' ').trim(),
    open: !p.hidden,
  }));
}

/** Sends the editor's form to Wagtail's preview check, as its Preview panel does, and returns the answer. */
export async function postPreview(url) {
  const form = document.querySelector('form[data-edit-form]');
  if (!form) return { error: 'this is not an editor: there is no form to preview' };
  const response = await fetch(url, { method: 'POST', body: new FormData(form) });
  if (!response.ok) return { error: `Wagtail answered ${response.status}` };
  return response.json();
}

/** Scrolls through a page so lazy images load and scroll animations finish, then back to the top. */
export async function loadWholePage() {
  const step = Math.round(innerHeight * 0.6);
  for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
    scrollTo({ top: y, behavior: 'instant' });
    await new Promise((r) => setTimeout(r, 120));
  }
  const loaded = Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((r) => { img.addEventListener('load', r); img.addEventListener('error', r); }))));
  await Promise.race([loaded, new Promise((r) => setTimeout(r, 20000))]);
  scrollTo({ top: 0, behavior: 'instant' });
}

/**
 * Waits for the web fonts and the images in view. With `all`, loads every image of the page first
 * (the admin's are lazy), so none appears later and moves what was measured.
 */
export async function settled({ all = false } = {}) {
  await document.fonts.ready;
  if (all) for (const img of document.querySelectorAll('img[loading=lazy]')) img.loading = 'eager';
  const waiting = [...document.images].filter((img) => {
    if (all) return true;
    const r = img.getBoundingClientRect();
    return r.bottom > 0 && r.top < innerHeight && r.width > 0;
  });
  const loaded = Promise.all(waiting.map((img) => (img.complete ? null : new Promise((r) => { img.addEventListener('load', r); img.addEventListener('error', r); }))));
  await Promise.race([loaded, new Promise((r) => setTimeout(r, 20000))]);
  return true;
}
