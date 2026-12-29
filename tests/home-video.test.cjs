const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/components/ui/ScrollVideoHero.tsx'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
}).outputText;

function mount({ reduced = false, saveData = false, failure } = {}) {
  const media = Object.assign(new EventTarget(), { matches: reduced });
  const connection = Object.assign(new EventTarget(), { saveData });
  const document = Object.assign(new EventTarget(), { hidden: false });
  const video = Object.assign(new EventTarget(), {
    paused: true, currentTime: 0, dataset: {}, attempts: 0,
    pause() { this.paused = true; this.dispatchEvent(new Event('pause')); },
    play() {
      this.attempts++;
      if (failure) return Promise.reject({ name: failure });
      this.paused = false;
      this.dispatchEvent(new Event('playing'));
      return Promise.resolve();
    },
    removeAttribute() { delete this.dataset.visible; },
  });
  let intersect, stateIndex, refIndex, button, player, sources, effects;
  const refs = [{ current: video }, { current: null }], state = [];
  const React = {
    createElement(type, props) {
      if (type === 'button') button = props;
      if (type === 'video') player = props;
      if (type === 'source') sources.push(props);
    },
    useRef: () => refs[refIndex++],
    useState(initial) {
      const index = stateIndex++;
      state[index] ??= initial;
      return [state[index], value => { state[index] = value; }];
    },
    useEffect(callback) { effects.push(callback); },
  };
  const exports = {};
  vm.runInNewContext(source, {
    exports, React, document, window: { matchMedia: () => media }, navigator: { connection },
    IntersectionObserver: class {
      constructor(callback) { intersect = callback; }
      observe() {}
      disconnect() { intersect = null; }
    },
    require: name => name === 'react' ? React : { default: {} },
  });
  function render(active = true) {
    stateIndex = refIndex = 0;
    effects = [];
    sources = [];
    exports.default({ videoSrc: '/site/videos/hero.mp4', webmSrc: '/site/videos/hero.webm', active });
    return button;
  }
  render();
  const cleanup = effects[0]();
  effects[1]();
  return {
    media, video, render, player, sources, cleanup,
    intersect(visible) { intersect([{ isIntersecting: visible }]); },
    select(active) { render(active); effects[1](); },
    hide(hidden) { document.hidden = hidden; document.dispatchEvent(new Event('visibilitychange')); },
    allowPlay() { failure = null; },
  };
}

test('opening video loops silently and starts when visible without a scroll gesture', () => {
  const ui = mount();
  assert.equal(ui.player.loop, true);
  assert.equal(ui.player.muted, true);
  assert.equal(ui.player.playsInline, true);
  assert.equal(ui.player.preload, 'none');
  assert.deepEqual(ui.sources.map(s => s.src), ['/site/videos/hero.mp4', '/site/videos/hero.webm']);
  assert.equal(ui.video.attempts, 0);
  ui.intersect(true);
  assert.equal(ui.video.muted, true);
  assert.equal(ui.video.paused, false);
  assert.equal(ui.video.dataset.visible, 'true');
  assert.equal(ui.render()['aria-label'], 'พักวิดีโอ');
  ui.cleanup();
  assert.equal(ui.video.paused, true);
});

test('chapter changes, page visibility and leaving the viewport pause and resume without seeking', () => {
  const ui = mount();
  ui.intersect(true);
  ui.video.currentTime = 2.4;
  ui.select(false);
  assert.equal(ui.video.paused, true);
  ui.hide(true);
  ui.select(true);
  assert.equal(ui.video.paused, true);
  ui.hide(false);
  assert.equal(ui.video.paused, false);
  ui.intersect(false);
  assert.equal(ui.video.paused, true);
  ui.intersect(true);
  assert.equal(ui.video.paused, false);
  assert.equal(ui.video.currentTime, 2.4);
  ui.cleanup();
});

test('a deliberate pause survives changing scenes and tabs', () => {
  const ui = mount();
  ui.intersect(true);
  ui.render().onClick();
  ui.select(false);
  ui.select(true);
  ui.hide(true);
  ui.hide(false);
  assert.equal(ui.video.attempts, 1);
  assert.equal(ui.video.paused, true);
  ui.render().onClick();
  assert.equal(ui.video.paused, false);
  ui.cleanup();
});

test('reduced motion and data saving wait for a gesture and new preferences stop playback', () => {
  for (const options of [{ reduced: true }, { saveData: true }]) {
    const ui = mount(options);
    ui.intersect(true);
    assert.equal(ui.video.attempts, 0);
    ui.render().onClick();
    assert.equal(ui.video.paused, false);
    ui.select(false);
    ui.select(true);
    assert.equal(ui.video.paused, false);
    ui.cleanup();
  }
  const ui = mount();
  ui.intersect(true);
  ui.media.matches = true;
  ui.media.dispatchEvent(new Event('change'));
  assert.equal(ui.video.paused, true);
  ui.cleanup();
});

test('blocked autoplay can be retried and missing codecs keep the poster and manual illustration', async () => {
  const ui = mount({ failure: 'NotAllowedError' });
  ui.intersect(true);
  await Promise.resolve();
  assert.equal(ui.video.dataset.visible, undefined);
  assert.equal(ui.render()['aria-label'], 'เล่นวิดีโอ');
  ui.allowPlay();
  ui.render().onClick();
  assert.equal(ui.video.paused, false);
  ui.cleanup();
  const fallback = mount({ failure: 'NotSupportedError' });
  fallback.intersect(true);
  await Promise.resolve();
  assert.equal(fallback.video.dataset.visible, undefined);
  assert.equal(fallback.render()['aria-label'], 'เล่นภาพเคลื่อนไหว');
  fallback.cleanup();
});
