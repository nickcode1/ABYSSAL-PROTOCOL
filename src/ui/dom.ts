export const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
};

export function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/** Light markdown: *emphasis* → <em>. */
export function richText(s: string): string {
  return esc(s).replace(/\*(.+?)\*/g, '<em>$1</em>');
}

export function hex(n: number): string {
  return '#' + n.toString(16).padStart(6, '0');
}
