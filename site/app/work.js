/**
 * Gives the work to workers: the picture on screen first, then all the others.
 *
 * While somebody holds a slider, there are only quick jobs for the picture on screen, and each may finish, so that steps
 * in between are visible on every computer and for every picture. The next job then takes the newest settings. Once the
 * slider is let go, only the last settings count: a job with older ones ends at once, and the best result is looked for.
 *
 * The other pictures are worked on at the same time, if the computer has the cores for that. Small ones need hardly any
 * memory, so there are as many at once as there is room for. Of large ones, there are only a few.
 *
 * Without a connection, or after an update of the page, there may be no more workers to be had. The first one is there from
 * the beginning, so it does all of the work then.
 */

import { LOST, hire } from './hire.js';

/**
 * Pictures with more pixels than this take long to write: their worker is replaced instead of waited for. They also need
 * much memory.
 */
const LARGE = 1.5e6;
/** How long the settings must rest until the other pictures are worked on. */
const CALM = 600;
/** With fewer cores than this, the picture on screen gets all of them. */
const ROOMY = 4;
/** With more workers than this, each of them gets slower. */
const MANY = 8;

let lastJob = 0;

const isPhone = () => Boolean(globalThis.matchMedia?.('(pointer: coarse)').matches);
const cores = () => globalThis.navigator?.hardwareConcurrency || 2;

/** One worker and what it is doing. */
class Hand {
  constructor(receive) {
    this.receive = receive;
    this.message = null; // the job in work
    this.writing = false;
    this.pixels = 0; // of the picture in work
    this.helpers = []; // other workers that this one gives parts of its work to
    this.hire();
  }

  hire() {
    const worker = hire();
    this.worker = worker;
    const isOld = () => this.worker !== worker; // there is already another one, so nobody listens to this one any more
    worker.onmessage = ({ data }) => {
      if (isOld()) return;
      if (data.kind === 'hire') {
        this.help(data.count);
        return;
      }
      if (data.job !== this.message?.job) { // too late
        data.bitmap?.close();
        return;
      }
      if (data.kind === 'writing') this.writing = true;
      const { message } = this;
      if (data.kind === 'written' || data.kind === 'failed' || (data.kind === 'after' && data.isLast)) this.message = null;
      if (data.isLost) this.end(); // it is there, but of no use
      this.receive(data, message);
    };
    worker.onerror = (event) => {
      event.preventDefault();
      if (isOld()) return;
      const { message } = this;
      this.end(); // only the next job gets a new one. If it couldn't be loaded, this would go on for ever
      if (message) this.receive({ job: message.job, kind: 'failed', message: event.message || LOST, isLost: !event.message }, message);
    };
  }

  /**
   * Hire helpers. The worker talks to them directly, but it can't hire them itself: in Firefox, a worker that starts others
   * gets stuck for ever once in a while.
   */
  help(count) {
    const { worker } = this;
    for (let i = 0; i < count; i++) {
      const helper = hire(), number = this.helpers.push(helper);
      const { port1, port2 } = new MessageChannel();
      helper.onerror = (event) => {
        event.preventDefault();
        helper.terminate();
        if (this.worker === worker) worker.postMessage({ lost: number, reason: event.message || LOST });
      };
      helper.postMessage({ master: port1 }, [port1]);
      worker.postMessage({ helper: port2, number }, [port2]);
    }
  }

  /** Whether it takes long until the worker can listen again, and another one could be loaded instead. */
  get isStuck() {
    return this.writing && this.pixels > LARGE && globalThis.navigator?.onLine !== false;
  }

  /** The worker ends at once, whatever it does, and its helpers with it. */
  end() {
    for (const worker of [this.worker, ...this.helpers]) worker?.terminate();
    this.helpers = [];
    this.worker = null;
    this.message = null;
    this.writing = false;
    this.pixels = 0;
  }

  /** Begin again with a fresh worker. */
  replace() {
    this.end();
    this.hire();
  }

  /** @param {import('./worker.js').Job} message  its file can also be a function that makes one first, and never fails */
  start(message) {
    if (this.message && this.isStuck) this.replace();
    if (!this.worker) this.hire();
    const job = ++lastJob;
    this.message = { ...message, job };
    this.writing = false;
    if (typeof message.file !== 'function') this.worker.postMessage(this.message);
    else message.file().then((file) => { if (this.message?.job === job) this.worker.postMessage({ ...this.message, file }); });
  }

  stop() {
    if (!this.message) return;
    if (this.isStuck) this.replace();
    else this.worker.postMessage({ job: ++lastJob, stop: true });
    this.message = null;
  }
}

export class Work {
  /**
   * @param {Object} page
   * @param {(picture: number, data: Object, key: string) => void} page.news  gets everything that a worker says about a picture
   * @param {() => string} page.original  what the worker called the original that is on screen now
   * @param {(picture: number) => number | undefined} page.pixels  how large a picture is, once that is known
   */
  constructor({ news, original = () => '', pixels = () => undefined }) {
    Object.assign(this, { news, original, pixels });
    this.waiting = null; // the newest job for the picture on screen
    this.queue = []; // the other pictures that need work
    this.canHire = true;
    this.front = new Hand((data, message) => this.fromFront(data, message));
    this.others = [];
  }

  /**
   * Work on the picture on screen.
   *
   * @param {import('./worker.js').Job} message  quick if more will follow at once, because a slider is held
   */
  look(message) {
    const { front } = this;
    const running = front.message?.shown ? front.message : null; // it may also be busy with another picture of the list
    const isSame = running?.picture === message.picture;
    const isRunning = isSame && running.key === message.key && running.isQuick === message.isQuick;
    this.waiting = isRunning ? null : message;
    if (!isSame || front.shown || !message.isQuick) this.next();
  }

  /** Start the newest job if there is one, whatever is running. */
  next() {
    const message = this.waiting;
    if (!message) return;
    this.waiting = null;
    this.front.shown = false;
    this.front.start({ ...message, original: this.original(), hands: Work.hands });
  }

  fromFront(data, message) {
    if (data.kind === 'before' || data.kind === 'after') this.front.pixels = data.bitmap.width * data.bitmap.height;
    if (data.kind === 'after') this.front.shown = true;
    if (data.kind === 'after' || data.kind === 'failed') this.next(); // before showing it, or a file would be written first
    this.news(message.picture, data, message.key);
    if (data.isLost) this.lose(data);
    if (!this.front.message && !this.waiting) this.goOn();
  }

  /** There is nothing to do for the picture on screen, or there is none any more. */
  rest() {
    this.waiting = null;
    this.front.stop();
  }

  /**
   * Work on all the other pictures. What is already in work with the same settings just goes on.
   *
   * @param {import('./worker.js').Job[]} messages
   * @param {boolean} isChanging  whether to wait until the settings rest
   */
  later(messages, isChanging) {
    const wanted = new Map(messages.map((message) => [message.picture, message]));
    for (const hand of this.others) {
      const running = hand.message;
      if (!running) continue;
      if (wanted.get(running.picture)?.key === running.key) wanted.delete(running.picture);
      else hand.stop();
    }
    this.queue = [...wanted.values()];
    this.canHire = true; // maybe there is a connection again
    clearTimeout(this.calm);
    this.calm = setTimeout(() => {
      this.calm = 0;
      this.goOn();
    }, isChanging ? CALM : 0);
  }

  /** Give work to as many workers as there is room for. */
  goOn() {
    if (this.calm) return;
    while (this.queue.length > 0) {
      const pixels = this.pixels(this.queue[0].picture) ?? Infinity; // as long as nobody knows, better be careful
      const isLarge = pixels > LARGE;
      const busy = this.others.filter(({ message }) => message);
      if (busy.length >= Math.min(this.free, isPhone() ? 3 : MANY)) return;
      if (isLarge && busy.filter((hand) => hand.pixels > LARGE).length >= Work.most) return;
      const hand = this.others.find(({ message }) => !message) ?? this.newHand() ?? (this.front.message || !this.front.worker ? null : this.front);
      if (!hand) return; // the next one that is ready takes it
      hand.start({ ...this.queue.shift(), hands: isLarge ? Math.max(1, Math.floor(this.free / Work.most) - 1) : 1 });
      hand.pixels = pixels;
    }
    // Workers keep the last picture. If it is a small one, they stay, because a new worker is slow at first.
    const isOver = ({ message, worker, pixels }) => !message && (!worker || pixels > LARGE);
    for (const hand of this.others.filter(isOver)) hand.end();
    this.others = this.others.filter(({ worker }) => worker);
  }

  newHand() {
    if (!this.canHire) return null;
    const hand = new Hand((data, message) => {
      if (data.isLost) {
        this.queue.unshift(message);
        this.lose(data);
      } else this.news(message.picture, data, message.key);
      if (!hand.message) this.goOn();
    });
    this.others.push(hand);
    return hand;
  }

  /** No more workers can be loaded now. Those that are there do all of it, and without any, nothing can be done. */
  lose(data) {
    this.canHire = false;
    this.others = this.others.filter(({ worker }) => worker);
    if (this.front.worker || this.others.length > 0) return;
    for (const { picture, key } of this.queue.splice(0)) this.news(picture, data, key);
  }

  /** How many cores there are for the other pictures now. */
  get free() {
    const isBusy = Boolean(this.front.message);
    if (isBusy && cores() < ROOMY) return 0;
    return Math.max(1, cores() - 1 - (isBusy ? Work.hands : 0));
  }

  /** How many large pictures can be in work beside the first one. Phones have many cores but little memory. */
  static get most() {
    if (isPhone()) return 1;
    return Math.max(1, Math.min(3, Math.floor(cores() / 2) - 1));
  }

  /** Helpers that the first worker may hire for a large picture. */
  static get hands() {
    return Math.max(1, Math.min(isPhone() ? 3 : 8, cores() - 1 - Work.most));
  }
}
