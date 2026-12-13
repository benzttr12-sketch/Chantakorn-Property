const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/components/ui/ScrollVideoHero.tsx'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
}).outputText;

function mount({ motion = true, saveData = false } = {}) {
  const media = Object.assign(new EventTarget(), { matches: motion });
  const stage = {
    offsetHeight: 500, dataset: {},
    style: { setProperty() {}, removeProperty() {} },
    removeAttribute() { delete this.dataset.scrub; },
  };
  const video = Object.assign(new EventTarget(), {
    canPlayType: () => 'probably', duration: 5, currentTime: 0, dataset: {}, load() {},
    removeAttribute(key) {
      if (key === 'src') delete this.src;
      if (key === 'data-visible') delete this.dataset.visible;
    },
  });
  let frame, effect;
  const refs = [stage, video];
  const React = {
    createElement() {},
    useRef: () => ({ current: refs.shift() }),
    useEffect: callback => { effect = callback; },
  };
  const window = Object.assign(new EventTarget(), {
    scrollY: 0, matchMedia: () => media,
    requestAnimationFrame(callback) { frame = callback; return 1; },
    cancelAnimationFrame() { frame = undefined; },
  });
  const exports = {};
  vm.runInNewContext(source, {
    exports, React, window, navigator: { connection: { saveData } },
    require: name => name === 'react' ? React : { default: {} },
  });
  exports.default({ videoSrc: '/site/videos/hero.mp4' });
  const cleanup = effect();
  function scroll(y) {
    window.scrollY = y;
    window.dispatchEvent(new Event('scroll'));
    const update = frame;
    frame = undefined;
    update?.();
  }
  return { media, video, scroll, cleanup };
}

test('homepage video follows scrolling in both directions and stops on reduced motion', () => {
  const { video, media, scroll, cleanup } = mount();
  assert.equal(video.src, '/site/videos/hero.mp4');
  video.dispatchEvent(new Event('loadeddata'));
  assert.equal(video.dataset.visible, 'true');
  scroll(200);
  assert.ok(video.currentTime > 2 && video.currentTime < 3);
  scroll(900);
  assert.ok(video.currentTime > 4.9 && video.currentTime < video.duration);
  scroll(0);
  assert.equal(video.currentTime, 0);
  media.matches = false;
  media.dispatchEvent(new Event('change'));
  scroll(250);
  assert.equal(video.currentTime, 0);
  assert.equal(video.src, undefined);
  assert.equal(video.dataset.visible, undefined);
  cleanup();
});

test('save-data and reduced motion skip the download, and a video error leaves the poster visible', () => {
  for (const options of [{ motion: false }, { saveData: true }]) {
    const { video, cleanup } = mount(options);
    assert.equal(video.src, undefined);
    cleanup();
  }
  const { video, cleanup } = mount();
  video.dispatchEvent(new Event('loadeddata'));
  video.dispatchEvent(new Event('error'));
  assert.equal(video.dataset.visible, undefined);
  cleanup();
});
