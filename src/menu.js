// A small Fluent-style context menu. Items: { label, hint?, danger?, disabled?, action } or 'sep'.

let current = null;

export function closeMenu() {
  if (!current) return;
  const el = current;
  current = null;
  el.classList.remove('open');
  setTimeout(() => el.remove(), 150);
}

export function showMenu(x, y, items) {
  closeMenu();
  const el = document.createElement('div');
  el.className = 'ctx-menu';
  el.setAttribute('role', 'menu');
  for (const item of items) {
    if (item === 'sep') {
      el.appendChild(Object.assign(document.createElement('div'), { className: 'ctx-sep' }));
      continue;
    }
    const b = document.createElement('button');
    b.className = 'ctx-item' + (item.danger ? ' danger' : '');
    b.setAttribute('role', 'menuitem');
    b.disabled = !!item.disabled;
    const label = document.createElement('span');
    label.textContent = item.label;
    b.appendChild(label);
    if (item.hint) {
      const hint = document.createElement('small');
      hint.textContent = item.hint;
      b.appendChild(hint);
    }
    b.onclick = () => { closeMenu(); item.action?.(); };
    el.appendChild(b);
  }
  document.body.appendChild(el);
  // Keep the menu on screen.
  const r = el.getBoundingClientRect();
  el.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`;
  el.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 4))}px`;
  requestAnimationFrame(() => el.classList.add('open'));
  el.querySelector('.ctx-item:not(:disabled)')?.focus();
  current = el;
}

document.addEventListener('pointerdown', (e) => { if (current && !current.contains(e.target)) closeMenu(); }, true);
document.addEventListener('keydown', (e) => {
  if (!current) return;
  const items = [...current.querySelectorAll('.ctx-item:not(:disabled)')];
  const i = items.indexOf(document.activeElement);
  if (e.key === 'Escape') { closeMenu(); e.preventDefault(); }
  else if (e.key === 'ArrowDown') { items[(i + 1) % items.length]?.focus(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { items[(i - 1 + items.length) % items.length]?.focus(); e.preventDefault(); }
}, true);
window.addEventListener('blur', closeMenu);
window.addEventListener('resize', closeMenu);
