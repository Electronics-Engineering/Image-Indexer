/** Questions in a window of the page. If there are several, they come one after the other. */

const $ = (id) => document.getElementById(id);

let last = Promise.resolve();

/**
 * @param {string} text
 * @param {string} yes  what the button for it says
 * @param {string} [no]  the other button, or nothing if there is no choice
 * @returns {Promise<boolean>} whether somebody has agreed
 */
export function ask(text, yes, no = 'Cancel') {
  last = last.then(() => new Promise((resolve) => {
    const dialog = $('dialog');
    $('dialog-text').textContent = text;
    $('dialog-yes').textContent = yes;
    $('dialog-no').textContent = no;
    $('dialog-no').hidden = no === '';
    dialog.returnValue = '';
    dialog.addEventListener('close', () => {
      // The focus goes back to where it was. If that isn't possible any more, it is nowhere, and whoever has asked may take it.
      if (dialog.contains(document.activeElement)) document.activeElement.blur();
      resolve(dialog.returnValue === 'yes');
    }, { once: true });
    dialog.showModal();
  }));
  return last;
}

/** Only say something. */
export const tell = (text) => ask(text, 'OK', '');

$('about-open').addEventListener('click', () => $('about').showModal()); // about the page itself
