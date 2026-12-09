// Small DOM helpers shared by the pages that build their content in code.

// el('li', { class: 'x', 'aria-label': 'y' }, child, 'text'). Falsy children are skipped.
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'data') Object.assign(node.dataset, value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(
    ...children.filter((child) => child !== null && child !== undefined && child !== false),
  );
  return node;
}

// Shares text with the system sheet, or copies it when there is none or the sheet fails (some
// browsers expose navigator.share but refuse it). Returns 'native' or 'copy', or null when the
// person closed the sheet. Throws only when copying fails too.
export async function shareText(text) {
  if (navigator.share) {
    try {
      await navigator.share({ text });
      return 'native';
    } catch (error) {
      if (error?.name === 'AbortError') return null;
    }
  }
  await navigator.clipboard.writeText(text);
  return 'copy';
}
