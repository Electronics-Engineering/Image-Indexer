/** A button that opens a menu below it. The keyboard works as in the menus of other programs. */

/**
 * @param {HTMLElement} button
 * @param {HTMLElement} menu  every button in it is an entry
 */
export function openMenu(button, menu) {
  const show = (isOpen) => {
    menu.hidden = !isOpen;
    button.setAttribute('aria-expanded', String(isOpen));
  };
  const entries = () => [...menu.querySelectorAll('button')].filter((entry) => !entry.hidden);

  button.addEventListener('click', () => {
    show(menu.hidden);
    if (!menu.hidden) entries()[0].focus();
  });
  menu.addEventListener('click', ({ target }) => {
    if (!target.closest('button')) return;
    show(false);
    button.focus();
  });
  menu.addEventListener('keydown', (event) => {
    const all = entries(), at = all.indexOf(document.activeElement);
    const to = { ArrowDown: at + 1, ArrowUp: at + all.length - 1, Home: 0, End: all.length - 1 }[event.key];
    if (to !== undefined) all[to % all.length].focus();
    else if (event.key === 'Escape') {
      show(false);
      button.focus();
    } else {
      if (event.key === 'Tab') show(false); // and the focus goes on
      return;
    }
    event.preventDefault();
  });
  addEventListener('pointerdown', ({ target }) => {
    if (!menu.contains(target) && !button.contains(target)) show(false);
  });
}
