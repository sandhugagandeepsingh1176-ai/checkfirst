// Tiny DOM helper. All dynamic text goes through textContent; no innerHTML anywhere, so model
// output and message content can never inject markup or script.
type Child = Node | string | null | undefined | false;
type Attrs = Record<string, string | boolean | ((e: Event) => void) | undefined>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, ''), v);
    else if (k === 'href' && typeof v === 'string' && !/^(https:|tel:|#)/.test(v)) continue; // only safe link schemes
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children) if (c) el.append(c);
  return el;
}

export const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

export function extLink(href: string, text: string, cls = ''): HTMLAnchorElement {
  return h('a', { href, target: '_blank', rel: 'noopener noreferrer external', class: cls }, text);
}

export async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export function toast(msg: string) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout((el as unknown as { _t?: number })._t);
  (el as unknown as { _t?: number })._t = window.setTimeout(() => el.classList.remove('show'), 3500);
}

export function badge(source: 'on_device' | 'in_cloud' | 'local', labels: { onDevice: string; inCloud: string; rulesOnly: string }) {
  const text = source === 'on_device' ? labels.onDevice : source === 'in_cloud' ? labels.inCloud : labels.rulesOnly;
  return h('span', { class: `badge badge-${source}`, title: `inferenceSource: ${source}` }, h('span', { class: 'dot', 'aria-hidden': 'true' }), text);
}

/** Model output → plain text: strips markdown emphasis/headings and turns list markers into bullets (still rendered via textContent). */
export const plain = (s: string) => s.trim()
  .replace(/\*\*(.+?)\*\*|__(.+?)__/g, '$1$2')
  .replace(/^#{1,6}\s+/gm, '')
  .replace(/^\s*[*+-]\s+/gm, '• ');
