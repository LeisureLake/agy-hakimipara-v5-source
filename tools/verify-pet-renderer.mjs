import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { rendererSource } from '../.runtime-ts/sidecars/pet/lib/renderer-source.mjs';
const read = (n) => readFileSync('.runtime-ts/sidecars/pet/renderer/' + n + '.js', 'utf8');
const old = execFileSync('git', ['-C', '../agyhakimipara', 'show', 'v4.9.10:sidecars/pet/renderer/pet.js'], {
  encoding: 'utf8',
});
const current = ['v5-cards', 'v5-chat', 'v5-frame', 'v5-motion', 'v5-panel', 'v5-state', 'pet']
  .map(read)
  .join('\n');
async function simulate(code, options, rigFailure = false) {
  const trace = [],
    nodes = [],
    frames = [],
    noop = () => {},
    record =
      (kind) =>
      (...args) =>
        trace.push([kind, ...args]);
  let now = 1000;
  class Element {
    constructor(tag) {
      this.tagName = tag;
      this.style = {};
      this.dataset = {};
      this.attrs = {};
      this.listeners = {};
      this.children = [];
      this.offsetWidth = 255;
      this.offsetHeight = 320;
      this.isConnected = true;
      this.value = '';
      this.scrollTop = 0;
      const classes = new Set();
      this.classList = {
        add: (k) => classes.add(k),
        remove: (k) => classes.delete(k),
        contains: (k) => classes.has(k),
        toggle: (k, on) => (on ? classes.add(k) : classes.delete(k)),
      };
      nodes.push(this);
    }
    addEventListener(key, fn) {
      (this.listeners[key] ??= []).push(fn);
    }
    emit(key, event) {
      for (const fn of this.listeners[key] || []) fn(event);
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    }
    removeAttribute(k) {
      delete this.attrs[k];
    }
    getContext() {
      return { clearRect: noop, drawImage: noop };
    }
    attachShadow() {
      return new Element('shadow');
    }
    appendChild(child) {
      this.children.push(child);
      return child;
    }
    append(...children) {
      this.children.push(...children);
    }
    replaceChildren(...children) {
      this.children = children;
    }
    remove() {
      this.isConnected = false;
    }
    get firstChild() {
      return this.children[0];
    }
    querySelectorAll(sel) {
      return this.children.filter((n) => n.className === sel.slice(1));
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
    contains() {
      return false;
    }
    elementFromPoint() {
      return null;
    }
    focus() {}
    select() {}
    setPointerCapture() {}
    releasePointerCapture() {}
    hasPointerCapture() {
      return true;
    }
    getBoundingClientRect() {
      return { top: 0, left: 0, width: 300, height: 270 };
    }
  }
  const document = Object.assign(new Element('document'), {
    documentElement: new Element('html'),
    hidden: false,
    createElement: (tag) => new Element(tag),
    createTextNode: (s) => s,
    getElementById: () => null,
    hasFocus: () => true,
  });
  const desk = {
    onCursor: noop,
    onDisplay: noop,
    onCommand: noop,
    setInteractive: record('interactive'),
    setFocus: record('focus'),
    setHidden: record('hidden'),
    setLabels: record('labels'),
  };
  const window = Object.assign(new Element('window'), {
    innerWidth: 1200,
    innerHeight: 820,
    devicePixelRatio: 1.25,
    hagemiDesktop: desk,
  });
  const fx = { resize: record('fxSize'), clear: record('clear'), draw: () => ({}), burst: record('burst') };
  const rig = { resize: record('rigSize'), destroy: record('destroy'), draw: record('draw') };
  const animator = {
    busy: false,
    setTalking: noop,
    clearOverride: noop,
    setReducedMotion: noop,
    override: record('override'),
    play: record('play'),
    setMood: noop,
    setState: noop,
    update: () => ({ activeName: 'idle', poseName: 'idle', P: { lookX: 0, lookY: 0, head: 0 } }),
  };
  const HAGEMI = {
    util: {
      clamp: (v, a, b) => Math.max(a, Math.min(v, b)),
      rand: (a, b) => (a + b) / 2,
      lerp: (a, b, t) => a + (b - a) * t,
    },
    STAGE: { w: 500, h: 580, cx: 250 },
    MARGIN: 32,
    rigData: {},
    createRig: () => (rigFailure ? null : rig),
    createFx: () => fx,
    createAnimator: () => animator,
  };
  const context = {
    HAGEMI,
    window,
    document,
    Element,
    HTMLElement: Element,
    navigator: { language: 'en', platform: 'Windows' },
    performance: { now: () => now },
    AbortController,
    CSSStyleSheet: class {
      replaceSync() {}
    },
    matchMedia: () => new Element('media'),
    setInterval: () => 1,
    clearInterval: noop,
    setTimeout: () => 2,
    clearTimeout: noop,
    requestAnimationFrame: (fn) => frames.push(fn),
    cancelAnimationFrame: noop,
  };
  vm.runInNewContext(code, context);
  const pet = await HAGEMI.boot(record('send'), options);
  if (rigFailure) {
    assert.equal(pet, null);
    return trace;
  }
  const host = nodes.find((n) => n.id === 'hagemi-pet-host');
  const hit = nodes.find((n) => n.className === 'hit');
  trace.push([host.dataset.home, pet.position]);
  pet.receive({ t: 'hello', settings: { size: 'l', ai: { models: ['one', 'two'] } } });
  function draw() {
    now += 50;
    frames.shift()(now);
    trace.push(['position', pet.position]);
  }
  draw();
  const pointer = (name, x, y) =>
    hit.emit(name, {
      button: 0,
      pointerId: 3,
      clientX: x,
      clientY: y,
      preventDefault: noop,
      stopPropagation: noop,
    });
  pointer('pointerdown', 620, 400);
  assert.equal(host.dataset.dragging, '1');
  pointer('pointermove', 690, 440);
  draw();
  pointer('pointerup', 690, 440);
  draw();
  assert.equal(host.dataset.dragging, undefined);
  pet.openPanel();
  pet.receive({ t: 'settings', settings: { size: 'xs' } });
  pet.openChat();
  pet.receive({ t: 'chat', chat: { messages: [], busy: false, model: 'one' } });
  pet.receive({ t: 'settings', settings: { hidden: true } });
  draw();
  trace.push(['nodes', nodes.map((n) => [n.tagName, n.className, n.textContent, n.attrs])]);
  pet.dispose();
  pet.dispose();
  assert.equal(host.isConnected, false);
  assert.equal(trace.filter((x) => x[0] === 'destroy').length, 1);
  return trace;
}
for (const options of [{}, { embedded: true }, { standalone: true }, { desktop: true }]) {
  const { source } = rendererSource(options);
  new vm.Script(source);
  for (const name of [
    'createPetBase',
    'createPetChat',
    'createPetAnimation',
    'createPetPanel',
    'createPetLayout',
    'createPetPointer',
    'createPetUpdate',
  ])
    assert(source.includes('function ' + name + '('), name);
  for (const failure of [false, true]) {
    const normalize = async (source) => JSON.parse(JSON.stringify(await simulate(source, options, failure)));
    assert.deepEqual(await normalize(current), await normalize(old));
  }
  console.log('Matched pet host', options);
}
