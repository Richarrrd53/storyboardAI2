const test = require('node:test');
const assert = require('node:assert/strict');
const ProjectCard = require('../public/js/components/project-card');

test('ProjectCard.normalizeRatio normalizes aspect ratio strings', () => {
  assert.equal(ProjectCard.normalizeRatio(null), '16:9');
  assert.equal(ProjectCard.normalizeRatio(undefined), '16:9');
  assert.equal(ProjectCard.normalizeRatio(''), '16:9');
  assert.equal(ProjectCard.normalizeRatio('16:9'), '16:9');
  assert.equal(ProjectCard.normalizeRatio('16/9'), '16:9');
  assert.equal(ProjectCard.normalizeRatio('9:16'), '9:16');
  assert.equal(ProjectCard.normalizeRatio('9/16'), '9:16');
  assert.equal(ProjectCard.normalizeRatio('1:1'), '1:1');
  assert.equal(ProjectCard.normalizeRatio('4:3'), '4:3');
  assert.equal(ProjectCard.normalizeRatio('3:2'), '3:2');
  assert.equal(ProjectCard.normalizeRatio('2:3'), '2:3');
  assert.equal(ProjectCard.normalizeRatio('21:9'), '21:9');
  assert.equal(ProjectCard.normalizeRatio('ratio-18:9-custom'), '18:9');
});

test('ProjectCard.parseAspectRatio parses ratios from strings, numbers, and dimensions', () => {
  assert.equal(ProjectCard.parseAspectRatio(1.5), 1.5);
  assert.ok(Math.abs(ProjectCard.parseAspectRatio('16:9') - (16 / 9)) < 0.0001);
  assert.ok(Math.abs(ProjectCard.parseAspectRatio('9/16') - (9 / 16)) < 0.0001);
  assert.equal(ProjectCard.parseAspectRatio('1:1'), 1);
  assert.ok(Math.abs(ProjectCard.parseAspectRatio('', 1920, 1080) - (1920 / 1080)) < 0.0001);
  assert.ok(Math.abs(ProjectCard.parseAspectRatio('直向') - (9 / 16)) < 0.0001);
  assert.equal(ProjectCard.parseAspectRatio('方形'), 1);
  assert.ok(Math.abs(ProjectCard.parseAspectRatio('超寬') - (21 / 9)) < 0.0001);
});

test('legacy geometry return shape delegates to the same width model for all variants',()=>{
 const def=ProjectCard.calculateProjectCoverGeometry({variant:'default',width:316});
 const compact=ProjectCard.calculateProjectCoverGeometry({variant:'compact',width:316});
 assert.deepEqual(def,compact);assert.equal(def.frame.width,304);assert.equal(def.frame.height,171);
 assert.equal(def.collapsed.width,def.expanded.width);assert.equal(def.frame.insertDepth,34);
 const mobile=ProjectCard.calculateProjectCoverGeometry({isMobile:true,viewportWidth:390});
 assert.ok(Math.abs(mobile.frame.width-173*304/316)<1e-9);assert.equal(mobile.frame.height,mobile.frame.width*9/16);assert.equal(mobile.hoverRotate,-2);
});

test('ProjectCard.calculateTransitionTargetSize computes centered target rect within limits', () => {
  const landscape = ProjectCard.calculateTransitionTargetSize({
    aspectRatio: 16 / 9,
    viewportWidth: 1440,
    viewportHeight: 900
  });
  assert.ok(landscape.width <= 1440 * 0.58 + 1);
  assert.ok(landscape.height <= 900 * 0.68 + 1);
  assert.equal(landscape.left, Math.round((1440 - landscape.width) / 2));
  assert.equal(landscape.top, Math.round((900 - landscape.height) / 2));

  const portrait = ProjectCard.calculateTransitionTargetSize({
    aspectRatio: 9 / 16,
    viewportWidth: 1440,
    viewportHeight: 900
  });
  assert.ok(portrait.width <= portrait.height * (9 / 16) + 1);
  assert.equal(portrait.left, Math.round((1440 - portrait.width) / 2));
});

test('ProjectCard.getContainedImageRect computes contained image bounds', () => {
  const mockImg = {
    getBoundingClientRect: () => ({ left: 50, top: 100, width: 200, height: 200 }),
    naturalWidth: 400,
    naturalHeight: 200
  };
  const rect = ProjectCard.getContainedImageRect(mockImg);
  assert.equal(rect.width, 200);
  assert.equal(rect.height, 100);
  assert.equal(rect.left, 50);
  assert.equal(rect.top, 150);
});

test('ProjectCard.formatRatioText returns user-facing localized ratio labels', () => {
  assert.equal(ProjectCard.formatRatioText('16:9'), '橫向 16:9');
  assert.equal(ProjectCard.formatRatioText('9:16'), '直向 9:16');
  assert.equal(ProjectCard.formatRatioText('1:1'), '方形 1:1');
  assert.equal(ProjectCard.formatRatioText('4:3'), '橫向 4:3');
  assert.equal(ProjectCard.formatRatioText('3:2'), '橫向 3:2');
  assert.equal(ProjectCard.formatRatioText('2:3'), '直向 2:3');
  assert.equal(ProjectCard.formatRatioText('21:9'), '超寬 21:9');
});

test('ProjectCard.formatRelativeTime handles missing or relative timestamps', () => {
  assert.equal(ProjectCard.formatRelativeTime(null), '剛剛編輯');
  assert.equal(ProjectCard.formatRelativeTime('invalid-date'), '剛剛編輯');
  assert.equal(ProjectCard.formatRelativeTime(new Date().toISOString()), '剛剛編輯');
  
  const tenMinsAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  assert.equal(ProjectCard.formatRelativeTime(tenMinsAgo), '10 分鐘前編輯');
});

test('ProjectCard.renderProjectCard renders expected folder markup, classes, and escapes HTML', () => {
  const p = {
    id: 'proj-123',
    title: '懸疑電影 <序章> & "第一幕"',
    ratio: '16:9',
    shotCount: 3,
    updateAt: new Date().toISOString()
  };

  const html = ProjectCard.renderProjectCard(p, { variant: 'default' });
  assert.ok(html.includes('project-folder-preview-stack'));
  assert.ok(html.includes('project-preview-secondary'));
  assert.ok(html.includes('data-src="/api/projects/proj-123/cover"'));
  assert.ok(html.includes('project-folder-tab'));
  assert.ok(html.includes('project-option-btn'));
  assert.ok(html.includes('3 鏡頭'));
  assert.ok(html.includes('橫向 16:9'));
  assert.ok(html.includes('&lt;序章&gt;'));
  assert.ok(html.includes('&amp;'));
  assert.ok(html.includes('&quot;第一幕&quot;'));
  assert.ok(!html.includes('<序章>')); // must be escaped
});

test('ProjectCard.renderProjectCard handles single shot without secondary card and handles deleted flag', () => {
  const p = {
    id: 'proj-single',
    title: '單一鏡頭專案',
    ratio: '9:16',
    shotCount: 1,
    is_deleted: true
  };

  const html = ProjectCard.renderProjectCard(p, { variant: 'compact' });
  assert.ok(!html.includes('project-preview-secondary'));
  assert.ok(html.includes('project-restore-badge'));
  assert.ok(html.includes('已刪除'));
  assert.ok(html.includes('直向 9:16'));
});

test('ProjectCard.renderProjectCard hides tags in folder tab dot, escapes HTML, and omits body tags row', () => {
  const pWithTags = {
    id: 'proj-tags',
    title: '標籤專案',
    ratio: '16:9',
    tags: ['商業廣告', '短影音 <特別篇>', '品牌 & 企劃']
  };

  const html = ProjectCard.renderProjectCard(pWithTags, { variant: 'default' });
  assert.ok(!html.includes('project-tags-row'));
  assert.ok(!html.includes('project-tag-pill'));
  assert.ok(html.includes('project-folder-tab-tag has-tags'));
  assert.ok(html.includes('標籤：商業廣告、短影音 &lt;特別篇&gt;、品牌 &amp; 企劃'));
  assert.ok(html.includes('商業廣告'));
  assert.ok(html.includes('2+'));
  assert.ok(!html.includes('<特別篇>')); // must escape

  // Compact variant also keeps tags in the tab dot without body tags row
  const compactHtml = ProjectCard.renderProjectCard(pWithTags, { variant: 'compact' });
  assert.ok(!compactHtml.includes('project-tags-row'));
  assert.ok(compactHtml.includes('project-folder-tab-tag has-tags'));
  assert.ok(compactHtml.includes('2+'));

  // Without tags: uncategorized tab dot and no body tags row
  const pNoTags = { id: 'p-none', title: '無標籤專案', ratio: '16:9' };
  const htmlNoTags = ProjectCard.renderProjectCard(pNoTags);
  assert.ok(!htmlNoTags.includes('project-tags-row'));
  assert.ok(htmlNoTags.includes('project-folder-tab-tag is-uncategorized'));
});

test('Dashboard compact card normalizes metadata tags in tab dot without rendering body pills', () => {
  const html = ProjectCard.buildHomeRecentCardHTML({ id: 'legacy', metadata: { tags: [' A ', 'A', '', 'B', 'C', null] } });
  assert.ok(!html.includes('project-tags-row'));
  assert.ok(html.includes('標籤：A、B、C'));
  assert.ok(html.includes('project-folder-tab-tag-more">2+'));
});


function thumbnailFixture(ratio = '9:16') {
  const vm = require('node:vm'), fs = require('node:fs');
  const images = [], frames = [], children = [], classes = new Set(['loading', 'project-preview-primary']);
  const thumb = { isConnected: true, dataset: { src: 'project-id', ratio }, style: { setProperty(key, value) { this[key] = value; } },
    classList: { contains: key => classes.has(key), add: key => classes.add(key), remove: key => classes.delete(key) },
    querySelector: selector => selector === '.lazy-thumb' ? children.find(child => child.className?.includes('lazy-thumb')) : null,
    closest: () => null, appendChild: child => children.push(child) };
  const root = { contains: node => node === thumb && thumb.isConnected, querySelectorAll: () => classes.has('loading') ? [thumb] : [] };
  const window = { ProjectCard, AppShell: { isMobileView: () => false } };
  const context = vm.createContext({ window, requestAnimationFrame: fn => frames.push(fn), Image: class { constructor() { this.style = {}; this.naturalWidth = 360; this.naturalHeight = 640; images.push(this); } } });
  vm.runInContext(fs.readFileSync(require.resolve('../public/js/components/project-thumbnails.js'), 'utf8'), context);
  return { window, root, thumb, images, frames, children, classes };
}

test('project thumbnails deduplicate in-flight loads and retain portrait background and geometry', () => {
  const f = thumbnailFixture();
  f.window.lazyLoadProjectThumbs(f.root); f.window.lazyLoadProjectThumbs(f.root);
  assert.equal(f.images.length, 1);
  assert.equal(f.images[0].src, '/api/projects/project-id/cover');
  f.images[0].onload();
  assert.equal(f.children.length, 2);
  assert.equal(f.classes.has('has-contain-preview'), true);
  assert.ok(f.children[1].className.includes('fit-contain'));
  assert.equal(f.thumb.style['--cover-height'], undefined, 'image loading must not rewrite frame geometry');
  f.frames.shift()();
  assert.equal(f.classes.has('loading'), false);
  f.window.lazyLoadProjectThumbs(f.root);
  assert.equal(f.images.length, 2, 'only main image and blurred background were constructed');
});

test('project thumbnail callbacks never insert into detached pages or reveal detached images', () => {
  const f = thumbnailFixture('16:9');
  f.window.lazyLoadProjectThumbs(f.root);
  f.thumb.isConnected = false; f.images[0].onload();
  assert.equal(f.children.length, 0);
  f.thumb.isConnected = true; f.window.lazyLoadProjectThumbs(f.root); f.images[1].onload();
  assert.equal(f.children.length, 1);
  f.thumb.isConnected = false; f.frames.shift()();
  assert.equal(f.children[0].style.opacity, '0');
  assert.equal(f.classes.has('loading'), true);
});

test('failed thumbnail loads retain fallback content and clear loading state', () => {
  const f = thumbnailFixture(); f.window.lazyLoadProjectThumbs(f.root); f.images[0].onerror();
  assert.equal(f.children.length, 0);
  assert.equal(f.classes.has('loading'), false);
});

test('cover loading preserves the geometry established before image arrival', () => {
  const f = thumbnailFixture();
  f.thumb.style.setProperty('--cover-width', '153.5px');
  f.thumb.style.setProperty('--cover-height', '86.34375px');
  f.thumb.style.setProperty('--insert-depth', '28.135px');
  const before = { ...f.thumb.style };
  f.window.lazyLoadProjectThumbs(f.root);
  f.images[0].onload();
  assert.deepEqual({ ...f.thumb.style }, before);
});

test('Folder canonical geometry is width-driven and retains tab/notch and 16:9 frame ratios',()=>{
 for(const width of [165.5,173,240,316]) {
  const g=ProjectCard.resolveFolderGeometry(width);
  assert.equal(g.width,width);assert.ok(Math.abs(g.previewWidth-width*304/316)<1e-9);assert.ok(Math.abs(g.previewHeight/g.previewWidth-9/16)<1e-9);
  assert.ok(Math.abs(g.notchRadius/g.tabHeight-2/3)<1e-9);assert.ok(g.insertDepth<g.previewHeight);assert.ok(g.shellMinHeight>=80);
 }
 assert.equal(ProjectCard.resolveFolderGeometry(173).density,'dense');
 assert.equal(ProjectCard.resolveFolderGeometry(173,{pointerCoarse:true}).shellMinHeight,173*160/316);
});
test('Readonly folder uses the same anatomy without controls, ids, or title navigation',()=>{
 const p={id:'preview',title:'Long <title>',ratio:'9:16',tags:['one','two'],shots:[{},{}]};
 const html=ProjectCard.renderProjectCard(p,{readonly:true});
 for(const anatomy of ['project-folder-shell','project-folder-tab','project-folder-notch-wrap','project-preview-primary','project-preview-secondary'])assert.ok(html.includes(anatomy));
 assert.ok(!/<button|<a[ >]|\bid=/.test(html));assert.ok(html.includes('Long &lt;title&gt;'));
 const browse=ProjectCard.renderProjectCard(p);assert.ok(browse.includes('href="/project/preview"'));
});

test('Tab tag pill and pinned bookmark render states and signature updates', () => {
 const uncategorized = ProjectCard.renderProjectCard({ id: 'p0', title: 'No tags', ratio: '16:9', tags: [] });
 assert.ok(uncategorized.includes('project-folder-tab-tag is-uncategorized'));
 assert.ok(uncategorized.includes('未分類'));
 assert.ok(!uncategorized.includes('project-folder-pin-bookmark'));

 const singleTag = ProjectCard.renderProjectCard({ id: 'p1', title: 'One tag', ratio: '16:9', tags: ['短影音'] });
 assert.ok(singleTag.includes('project-folder-tab-tag has-tags'));
 assert.ok(singleTag.includes('短影音'));
 assert.ok(!singleTag.includes('project-folder-tab-tag-more'));

 const multiPinned = ProjectCard.renderProjectCard({ id: 'p2', title: 'Multi', ratio: '16:9', tags: ['商業廣告', '短影音', '品牌'], isPinned: true });
 assert.ok(multiPinned.includes('project-folder-tab is-pinned'));
 assert.ok(multiPinned.includes('project-folder-pin-bookmark'));
 assert.ok(multiPinned.includes('商業廣告'));
 assert.ok(multiPinned.includes('2+'));

 const historyPinned = ProjectCard.renderProjectCard({ id: 'p3', title: 'Trash', ratio: '16:9', isPinned: true, is_deleted: true }, { isHistory: true });
 assert.ok(!historyPinned.includes('project-folder-pin-bookmark'));

 const sigUnpinned = ProjectCard.getCardSignature({ id: 'p4', title: 'S', ratio: '16:9', isPinned: false });
 const sigPinned = ProjectCard.getCardSignature({ id: 'p4', title: 'S', ratio: '16:9', isPinned: true });
 assert.notEqual(sigUnpinned, sigPinned);
});

test('syncTabTagOverflow fits horizontal tags and shows N+ only for overflowing tags, accounting for pin bookmark', () => {
  const prevGetComputedStyle = global.getComputedStyle;
  function makeMockCard({ tabWidth, isPinned, tagWidths }) {
    const items = tagWidths.map((w, idx) => ({
      dataset: { tagIndex: String(idx) },
      scrollWidth: w,
      hidden: false
    }));
    const moreEl = { scrollWidth: 22, textContent: `${tagWidths.length - 1}+`, hidden: false };
    const pinEl = isPinned ? { getBoundingClientRect: () => ({ width: 21 }) } : null;
    const tagEl = {
      classList: { contains: cls => cls === 'has-tags' },
      querySelectorAll: sel => sel === '.project-folder-tab-tag-text' ? items : [],
      querySelector: sel => sel === '.project-folder-tab-tag-more' ? moreEl : null
    };
    const tabEl = {
      clientWidth: tabWidth,
      classList: { contains: cls => cls === 'is-pinned' ? isPinned : false },
      querySelector: sel => {
        if (sel === '.project-folder-tab-tag') return tagEl;
        if (sel === '.project-folder-pin-bookmark') return pinEl;
        return null;
      }
    };
    const card = {
      classList: { contains: cls => cls === 'is-pinned' ? isPinned : false },
      querySelector: sel => sel === '.project-folder-tab' ? tabEl : null
    };
    return { card, items, moreEl, tagEl, pinEl };
  }

  try {
    // 1. Wide unpinned tab: all 3 tags (40 + 40 + 40) fit, N+ hidden
    const wideUnpinned = makeMockCard({ tabWidth: 256, isPinned: false, tagWidths: [40, 40, 40] });
    global.getComputedStyle = el => {
      if (el === wideUnpinned.card) return { getPropertyValue: () => '24px' };
      if (el === wideUnpinned.tagEl) return { left: '16px' };
      return { right: '20px' };
    };
    ProjectCard.syncTabTagOverflow(wideUnpinned.card);
    assert.deepEqual(wideUnpinned.items.map(i => i.hidden), [false, false, false]);
    assert.equal(wideUnpinned.moreEl.hidden, true);

    // 2. 235px unpinned fits all 3 tags (154 <= 161), while 235px pinned reduces budget (148 < 154) so 3rd overflows into 1+
    const unpinned235 = makeMockCard({ tabWidth: 235, isPinned: false, tagWidths: [44, 44, 44] });
    global.getComputedStyle = el => {
      if (el === unpinned235.card) return { getPropertyValue: () => '24px' };
      if (el === unpinned235.tagEl) return { left: '16px' };
      return { right: '20px' };
    };
    ProjectCard.syncTabTagOverflow(unpinned235.card);
    assert.deepEqual(unpinned235.items.map(i => i.hidden), [false, false, false]);
    assert.equal(unpinned235.moreEl.hidden, true);

    const pinned235 = makeMockCard({ tabWidth: 235, isPinned: true, tagWidths: [44, 44, 44] });
    global.getComputedStyle = el => {
      if (el === pinned235.card) return { getPropertyValue: () => '24px' };
      if (el === pinned235.tagEl) return { left: '16px' };
      if (el === pinned235.pinEl) return { right: '20px' }; // rightReserve = 20 + 21 + 6 = 47
      return {};
    };
    ProjectCard.syncTabTagOverflow(pinned235.card);
    assert.deepEqual(pinned235.items.map(i => i.hidden), [false, false, true]);
    assert.equal(pinned235.moreEl.hidden, false);
    assert.equal(pinned235.moreEl.textContent, '1+');
  } finally {
    global.getComputedStyle = prevGetComputedStyle;
  }
});
