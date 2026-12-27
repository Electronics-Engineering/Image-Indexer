/** A button that can't be pressed yet, says why, and fills up from the left until it can. */
export class FillingButton {
  /** @param {HTMLButtonElement} button  with an <i> that fills up, and a <span> for the text */
  constructor(button) {
    this.button = button;
    this.filling = button.querySelector('i');
    this.label = button.querySelector('span');
  }

  ready(text, isPossible = true) {
    this.button.disabled = !isPossible;
    this.button.classList.remove('soon', 'busy');
    this.write(text);
  }

  /** It can't be used for a moment. That isn't worth showing, or the button would flicker. */
  hold() {
    this.button.disabled = true;
    this.button.classList.add('soon');
  }

  /** @param {number} share  0 to 1 @param {number} [duration]  how long it takes to get there, in milliseconds */
  fill(text, share, duration = 0) {
    this.button.disabled = true;
    this.button.classList.add('busy');
    this.filling.style.transitionDuration = duration > 0 ? `${Math.round(duration)}ms` : '';
    this.filling.style.transform = `scaleX(${share})`;
    this.write(text);
  }

  write(text) {
    if (this.label.textContent !== text) this.label.textContent = text;
  }
}
