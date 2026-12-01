const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const taskSource = fs.readFileSync(path.join(__dirname, '../public/js/features/generation-task.js'), 'utf8');
const creationSource = fs.readFileSync(path.join(__dirname, '../public/js/features/creation.js'), 'utf8');
const options = () => ({ story: 'A small journey', style: { name: '預設風格', prompt: 'natural light' }, ratio: '橫向16:9', selectedTemplate: { id: 'automatic-fixture', structure: [{ duration: '4s', camera: 'wide' }, { duration: '4s', camera: 'wide' }] } });
const storyboard = {
  meta: { title: 'Journey' }, characters: { hero: { appearance: 'young woman', outfit: 'blue jacket' } },
  shots: [1, 2].map(id => ({ id, story: `Shot ${id}`, camera: 'wide', duration: '4s', emotion: 'joy', shotPrompt: 'a walk', characters: ['hero'] }))
};
function deferred() { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; }
const response = (data, ok = true, status = 200) => ({ ok, status, json: async () => data });

test('switching accounts during generation prevents subsequent API calls and saves', async () => {
  const held = deferred();
  const f = fixture((url, body) => body.type === 'story' ? held.promise : undefined);
  const pending = f.task.start(options());await tick();
  f.context.spaAuth.getToken = () => 'other-account-token';
  held.resolve(response({ response: JSON.stringify(storyboard) }));await pending;
  assert.equal(f.calls.filter(call => call.body?.type === 'image').length, 0);
  assert.equal(f.calls.filter(call => call.url === '/api/projects').length, 0);
});

test('OpenAI bounds parallel images to three and preserves shot order on out-of-order completion', async () => {
  const held = [];
  const shots = [1, 2, 3, 4, 5].map(id => ({ ...storyboard.shots[0], id, story: `Shot ${id}`, shotPrompt: `scene ${id}` }));
  const f = fixture((url, body) => {
    if (body.type === 'story') return response({ response: JSON.stringify({ ...storyboard, shots }) });
    if (body.type === 'image') { const d = deferred(); held.push({ ...d, body }); return d.promise; }
  });
  const pending = f.task.start({ ...options(), provider: 'openai' });
  await tick();
  assert.equal(held.length, 3);
  assert.equal(f.calls.filter(c => c.url === '/api/projects').length, 0);
  held[2].resolve(response({ image: ['https://image.test/3.png'] })); await tick();
  assert.equal(held.length, 4);
  held[0].resolve(response({ image: ['https://image.test/1.png'] })); await tick();
  assert.equal(held.length, 5);
  held[4].resolve(response({ image: ['https://image.test/5.png'] }));
  held[3].resolve(response({ image: ['https://image.test/4.png'] }));
  held[1].resolve(response({ image: ['https://image.test/2.png'] }));
  await pending;
  const state = f.task.getState();
  assert.equal(state.status, 'completed');
  assert.deepEqual(Array.from(state.result.generatedImgs), [1, 2, 3, 4, 5].map(id => `https://image.test/${id}.png`));
  assert.deepEqual(Array.from(state.result.generatedShotData, shot => shot.order), [1, 2, 3, 4, 5]);
  assert.ok(held.every(item => item.body.provider === 'openai'));
  assert.equal(f.calls.filter(c => c.url === '/api/projects').length, 1);
});

test('Gemini keeps image requests sequential', async () => {
  const held = [];
  const f = fixture((url, body) => {
    if (body.type === 'image') { const d = deferred(); held.push(d); return d.promise; }
  });
  const pending = f.task.start({ ...options(), provider: 'gemini' }); await tick();
  assert.equal(held.length, 1);
  held[0].resolve(response({ image: ['https://image.test/1.png'] })); await tick();
  assert.equal(held.length, 2);
  held[1].resolve(response({ image: ['https://image.test/2.png'] })); await pending;
  assert.equal(f.task.getState().status, 'completed');
});

test('OpenAI retries multiple failed shots in parallel and waits before saving', async () => {
  let failing = true;
  const held = [];
  const f = fixture((url, body) => {
    if (body.type !== 'image') return;
    if (failing) return response({ error: 'invalid request' }, false, 400);
    const d = deferred(); held.push(d); return d.promise;
  });
  await f.task.start({ ...options(), provider: 'openai' });
  assert.equal(f.task.getState().result.failedShotIndexes.length, 2);
  const savedBefore = f.calls.filter(c => c.url.includes('/shots/')).length;
  failing = false;
  const pending = f.task.retryFailedImages(); await tick();
  assert.equal(held.length, 2);
  held[1].resolve(response({ image: ['https://image.test/2.png'] })); await tick();
  assert.equal(f.calls.filter(c => c.url.includes('/shots/')).length, savedBefore);
  held[0].resolve(response({ image: ['https://image.test/1.png'] })); await pending;
  assert.equal(f.task.getState().status, 'completed');
  assert.equal(f.task.getState().save.status, 'saved');
  assert.equal(f.task.getState().result.failedShotIndexes.length, 0);
});

test('cancelling parallel images aborts every request and ignores late results after reset', async () => {
  const held = [];
  const f = fixture((url, body, init) => {
    if (body.type === 'image') { const d = deferred(); held.push({ ...d, signal: init.signal }); return d.promise; }
  });
  const pending = f.task.start({ ...options(), provider: 'openai' }); await tick();
  assert.equal(held.length, 2);
  f.task.cancel(); f.task.reset();
  assert.ok(held.every(item => item.signal.aborted));
  held.forEach(item => item.resolve(response({ image: ['https://image.test/late.png'] })));
  await pending;
  assert.equal(f.task.getState().status, 'idle');
  assert.equal(f.calls.filter(c => c.url === '/api/projects').length, 0);
});

test('parallel rate-limit waits survive another image finishing and retry only failed shots', async () => {
  const held = [], counts = new Map(); let failing = true;
  const f = fixture((url, body) => {
    if (body.type !== 'image') return;
    const shot = body.question.includes('scene two') ? 2 : 1;
    counts.set(shot, (counts.get(shot) || 0) + 1);
    if (failing && shot === 1) return response({ error: 'busy' }, false, 429);
    const d = deferred(); held.push(d); return d.promise;
  });
  // Distinguish the prompts so retries can be counted per shot.
  const original = f.context.FreeformStoryboard.validate;
  f.context.FreeformStoryboard.validate = data => { data.shots[1].shotPrompt = 'scene two'; return original(data); };
  const pending = f.task.start({ ...options(), provider: 'openai' }); await tick();
  assert.equal(f.task.getState().retry.shotIndex, 0);
  held[0].resolve(response({ image: ['https://image.test/2.png'] })); await tick();
  assert.equal(f.task.getState().retry.shotIndex, 0);
  await f.drain(); await pending;
  assert.equal(f.task.getState().status, 'error');
  assert.equal(counts.get(1), 3); assert.equal(counts.get(2), 1);
  failing = false;
  const retry = f.task.retryFailedImages(); await tick();
  held[1].resolve(response({ image: ['https://image.test/1.png'] })); await retry;
  assert.equal(f.task.getState().status, 'completed');
  assert.equal(counts.get(1), 4); assert.equal(counts.get(2), 1);
  assert.equal(f.calls.filter(c => c.body.type === 'story').length, 1);
});
test('generation project IDs deduplicate retries and isolate authors', () => {
  const { generationProjectId } = require('../lib/generation-project-id');
  assert.equal(generationProjectId('a', 'task'), generationProjectId('a', 'task'));
  assert.notEqual(generationProjectId('a', 'task'), generationProjectId('b', 'task'));
  assert.match(generationProjectId('a', 'task'), /^[a-f0-9-]{36}$/);
  assert.equal(generationProjectId('a', null), null);
});
test('save failure preserves output; retry saves without generating again', async () => {
  let fail = true;
  const f = fixture(url => url === '/api/projects' && fail ? response({ error: 'storage unavailable' }, false, 503) : undefined);
  const run = f.task.start(options()); await f.drain(); await run;
  assert.equal(f.task.getState().status, 'completed');
  assert.equal(f.task.getState().save.status, 'failed');
  const imageCalls = f.calls.filter(c => c.body.type === 'image').length;
  fail = false; await f.task.retrySave();
  assert.equal(f.task.getState().save.status, 'saved');
  assert.equal(f.calls.filter(c => c.body.type === 'image').length, imageCalls);
  assert.equal(f.calls.filter(c => c.url === '/api/projects')[0].body.metadata.generationTaskId, f.calls.filter(c => c.url === '/api/projects').at(-1).body.metadata.generationTaskId);
});
test('a failed image save retries the existing project without regenerating', async () => {
  let fail = true;
  const f = fixture(url => url.includes('/shots/') && !url.endsWith('/image-upload') && fail ? response({ error: 'storage unavailable' }, false, 503) : undefined);
  const run = f.task.start(options()); await f.drain(); await run;
  assert.equal(f.task.getState().save.status, 'failed');
  assert.equal(f.task.getState().projectId, 'project-42');
  fail = false;
  await f.task.retrySave();
  assert.equal(f.task.getState().save.status, 'saved');
  assert.equal(f.calls.filter(c => c.url === '/api/projects').length, 1);
  assert.equal(f.calls.filter(c => c.body.type === 'image').length, 2);
});
test('failed image repair reuses script, only renders failed shots and updates saved project', async () => {
  let imageCount = 0;
  const f = fixture((url, body) => body.type === 'image' && ++imageCount <= 3 ? response({ error: 'image unavailable' }, false, 503) : undefined);
  const run = f.task.start(options()); await f.drain(); await run;
  assert.equal(f.task.getState().result.failedShotIndexes.length, 1);
  assert.equal(f.task.getState().status, 'error');
  await f.task.retry();
  assert.equal(f.task.getState().status, 'completed');
  assert.equal(f.task.getState().result.failedShotIndexes.length, 0);
  assert.equal(imageCount, 5);
  assert.equal(f.calls.filter(c => c.body.type === 'story').length, 1);
  assert.equal(f.calls.filter(c => c.url === '/api/projects').length, 1);
  assert.equal(f.calls.filter(c => c.url.includes('/shots/') && !c.url.endsWith('/image-upload')).length, 4);
  assert.equal(f.task.getState().save.status, 'saved');
});

test('temporary image failure retries automatically with busy text and preserves successful shots', async () => {
  let images = 0;
  const f = fixture((url, body) => body.type === 'image' && ++images === 2 ? response({ error: 'private upstream failure' }, false, 503) : undefined);
  const updates = []; f.task.subscribe(state => updates.push(state.progress.statusText));
  const pending = f.task.start(options()); await tick();
  assert.match(f.task.getState().progress.statusText, /伺服器繁忙.*自動重試/);
  assert.equal(f.task.getState().status, 'generating');
  assert.equal(f.timers.size, 1); assert.equal([...f.timers.values()][0].ms, 10000);
  await f.drain(); await pending;
  assert.equal(f.task.getState().status, 'completed');
  assert.equal(f.task.getState().result.failedShotIndexes.length, 0);
  assert.equal(images, 3); assert.equal(f.calls.filter(call => call.body.type === 'story').length, 1);
  const imageCalls = f.calls.filter(call => call.body.type === 'image');
  assert.deepEqual(imageCalls[1].body, imageCalls[2].body);
  assert.ok(updates.some(text => /伺服器繁忙/.test(text))); assert.equal(f.timers.size, 0);
});

test('image retry stops after three attempts and never exposes raw provider errors', async () => {
  let images = 0;
  const f = fixture((url, body) => body.type === 'image' && ++images <= 3 ? response({ error: 'private provider error' }, false, 500) : undefined);
  const pending = f.task.start(options()); await tick();
  assert.equal([...f.timers.values()][0].ms, 10000);
  const [id, timer] = [...f.timers][0]; f.timers.delete(id); timer.fn(); await tick();
  assert.equal([...f.timers.values()][0].ms, 20000);
  await f.drain(); await pending;
  assert.equal(images, 4); assert.equal(f.task.getState().result.failedShotIndexes.length, 1);
  assert.equal(f.task.getState().status, 'error');
  assert.equal(f.task.getState().error.code, 'AI_IMAGES_INCOMPLETE');
  assert.match(f.task.getState().result.generatedShotData[0].payload.imageError, /伺服器繁忙/);
  assert.doesNotMatch(f.task.getState().result.generatedShotData[0].payload.imageError, /private provider/);
});

test('cancel or reset during image retry clears the wait and never requests another image', async () => {
  for (const action of ['cancel', 'reset']) {
    let images = 0;
    const f = fixture((url, body) => {
      if (body.type !== 'image') return;
      images++;
      return response({}, false, 503);
    });
    const pending = f.task.start(options()); await tick(); assert.equal(f.timers.size, 1);
    f.task[action](); await pending;
    assert.equal(images, 1); assert.equal(f.timers.size, 0);
    assert.equal(f.calls.some(call => call.url === '/api/projects'), false);
  }
});

test('image rate limits respect Retry-After and permanent configuration errors are not repeated', async () => {
  let images = 0;
  const f = fixture((url, body) => body.type === 'image' && ++images === 1 ? { ...response({}, false, 429), headers: { get: () => '12' } } : undefined);
  const pending = f.task.start(options()); await tick();
  assert.equal([...f.timers.values()][0].ms, 12000); await f.drain(); await pending;
  assert.equal(f.task.getState().result.failedShotIndexes.length, 0);
  const permanent = fixture((url, body) => body.type === 'image' ? response({ code: 'AI_AUTH_PERMISSION' }, false, 502) : undefined);
  const stopped = permanent.task.start(options()); await permanent.drain(); await stopped;
  assert.equal(permanent.calls.filter(call => call.body.type === 'image').length, 2);
  assert.equal(permanent.timers.size, 0);
});

test('unreadable image responses stay generating and are regenerated before completion', async () => {
  const f = fixture(); let decodes = 0;
  f.context.Image = class {
    set src(value) {
      if (!value) return;
      const broken = ++decodes <= 2;
      this.naturalWidth = this.naturalHeight = broken ? 0 : 1;
      Promise.resolve().then(() => broken ? this.onerror?.() : this.onload?.());
    }
  };
  const updates = []; f.task.subscribe(state => updates.push(state));
  const pending = f.task.start(options()); await tick();
  assert.equal(f.task.getState().status, 'generating');
  assert.equal([...f.timers.values()][0].ms, 10000);
  await f.drain(); await pending;
  assert.equal(f.task.getState().status, 'completed');
  assert.equal(decodes, 4);
  assert.ok(updates.filter(state => state.status === 'completed').every(state => state.progress.completed === state.progress.total && state.result.failedShotIndexes.length === 0));
});

test('cancel during image validation clears validation timeout and cannot complete', async () => {
  const f = fixture();
  f.context.Image = class { set src(value) {} };
  const pending = f.task.start(options()); await tick();
  assert.equal([...f.timers.values()][0].ms, 15000);
  f.task.cancel(); await pending;
  assert.equal(f.task.getState().status, 'cancelled');
  assert.equal(f.timers.size, 0);
});
test('template variables reach planning; generated timing and cameras take precedence', async () => {
  const f = fixture();
  const run = f.task.start({ ...options(), templateValues: { product: 'Coffee' }, selectedTemplate: { id: 'tpl', structure: [{ camera: 'close', duration: '1.5s' }, { camera: 'wide', duration: '2s' }], promptTemplate: { base: 'Feature {product}' } } });
  await f.drain(); await run;
  assert.match(f.calls[0].body.question, /Feature Coffee/);
  assert.equal(f.task.getState().result.generatedShotData[0].duration, '4s');
  assert.equal(f.task.getState().result.generatedShotData[0].camera, 'wide');
  assert.equal(f.calls.find(c => c.url === '/api/projects').body.metadata.templateValues.product, 'Coffee');
});
test('templates without narrative nodes stop before image requests', async () => {
  for (const structure of [[]]) {
    const f = fixture(); const run = f.task.start({ ...options(), selectedTemplate: { structure } });
    await f.drain(); await run;
    assert.equal(f.task.getState().status, 'error');
    assert.equal(f.calls.some(c => c.body.type === 'image'), false);
  }
});
test('empty scripts and unresolved template prompts are retryable errors', async () => {
  for (const data of [{ shots: [] }, { ...storyboard, shots: [{ ...storyboard.shots[0], shotPrompt: '{product}' }] }]) {
    const f = fixture((url, body) => body.type === 'story' ? response({ response: JSON.stringify(data) }) : undefined);
    const run = f.task.start({ ...options(), selectedTemplate: { structure: [{ action: 'one' }] } });
    await f.drain(); await run;
    assert.equal(f.task.getState().status, 'error');
    assert.equal(f.calls.some(c => c.body.type === 'image'), false);
  }
});
test('lost save response retry reconciles recovered project without duplicate creation', async () => {
  let fail = true;
  const f = fixture((url, body) => {
    if (url !== '/api/projects') return undefined;
    if (fail) return response({ error: 'lost response' }, false, 503);
    return response({ reused: true, project: { id: 'recovered', shots: body.shots.map(s => ({ id: `recovered-${s.order}`, order: s.order })) } });
  });
  const run = f.task.start(options()); await f.drain(); await run;
  fail = false; await f.task.retrySave();
  assert.equal(f.task.getState().save.status, 'saved');
  assert.equal(f.task.getState().projectId, 'recovered');
  assert.equal(f.calls.filter(c => c.url.includes('/shots/') && !c.url.endsWith('/image-upload')).length, 2);
  assert.equal(f.calls.filter(c => c.body.type === 'story').length, 1);
});
async function tick() { for (let i = 0; i < 60; i++) await Promise.resolve(); }
function fixture(customFetch) {
  const timers = new Map();
  const calls = [], pill = [];
  let timerId = 0, invalidations = 0;
  const context = vm.createContext({
    console: { log() {}, error() {} }, AbortController, atob, Uint8Array,
    // Two-shot fixtures isolate task lifecycle; real duration/mapping validation is
    // covered by freeform-storyboard and creation-integration tests.
    FreeformStoryboard: { duration: value => value || 30, prompt: input => require('../public/js/features/freeform-storyboard').prompt(input), validate: data => { if (!Array.isArray(data?.shots) || !data.shots.length || data.shots.some(shot => /\{[\w-]+\}/.test(shot.shotPrompt))) throw new Error('invalid storyboard'); return data; } },
    setTimeout: (fn, ms) => { const id = ++timerId; timers.set(id, { fn, ms }); return id; },
    clearTimeout: id => timers.delete(id),
    fetch: async (url, init) => {
      const body = typeof init.body === 'string' ? JSON.parse(init.body) : {};
      calls.push({ url, body, signal: init.signal });
      const custom = customFetch?.(url, body, init, calls.length);
      if (custom !== undefined) return custom;
      return response(url.endsWith('/image-upload') ? { uploadUrl: 'https://storage.test/upload', publicUrl: 'https://storage.test/image.png' } : url === '/api/projects' ? { project: { id: 'project-42', shots: (body.shots || []).map(shot => ({ id: `shot-${shot.order}`, order: shot.order })) } }
        : body.type === 'story' ? { response: JSON.stringify(storyboard) } : { image: ['data:image/png;base64,test'] });
    },
    spaAuth: { isLoggedIn: () => true, getToken: () => 'test-token' },
    clearSpaCache: () => { invalidations++; },
    updateGlobalPillProgress: (pct, running) => pill.push({ pct, running })
  });
  context.window = context;
  vm.runInContext(creationSource, context);
  vm.runInContext(taskSource, context);
  const task = context.GenerationTask;
  async function drain() {
    for (let i = 0; i < 100; i++) {
      await tick();
      if (task.getState().status !== 'generating') return;
      if (!timers.size) return;
      const [id, timer] = timers.entries().next().value;
      timers.delete(id); timer.fn();
    }
    throw new Error('Task failed to settle');
  }
  return { context, task, calls, timers, pill, drain, get invalidations() { return invalidations; } };
}

test('automatic template requests, real image progress and original save contract', async () => {
  const f = fixture(); const states = [];
  f.task.subscribe(state => states.push(state));
  const pending = f.task.start(options());
  assert.equal(f.task.getState().status, 'generating');
  assert.equal(f.task.getState().progress.pct, 0);
  const taskId = f.task.getState().taskId;
  await f.drain(); await pending;
  const state = f.task.getState();
  assert.equal(state.taskId, taskId);
  assert.equal(state.status, 'completed'); assert.equal(state.projectId, 'project-42');
  assert.deepEqual([...new Set(states.filter(s => s.status === 'generating').map(s => s.progress.pct))], [0, 50, 100]);
  assert.equal(f.calls.filter(c => c.url.endsWith('/image-upload')).length, 2);
  assert.equal(f.calls.filter(c => c.url === 'https://storage.test/upload').length, 2);
  assert.deepEqual(f.calls.slice(0, 3).map(c => c.body.type), ['story', 'image', 'image']);
  assert.equal(f.calls[0].body.ratio, '橫向16:9');
  assert.match(f.calls[0].body.question, /^使用者故事：/m, 'prompt whitespace is preserved during extraction');
  const saved = f.calls.find(c => c.url === '/api/projects').body;
  assert.equal(saved.shots[0].payload.image, null);
  assert.equal(saved.shots[0].payload.imageStatus, 'pending');
  assert.equal(f.calls.find(c => c.url === '/api/projects/project-42/shots/shot-1').body.payloadPatch.image, 'https://storage.test/image.png');
  assert.equal(saved.title, 'Journey'); assert.equal(saved.shots[0].duration, '4s');
  assert.equal(saved.shots[0].payload.emotion, 'joy'); assert.equal(saved.metadata.originalStory, options().story);
  assert.match(saved.shots[0].payload.finalPrompt, /young woman, blue jacket/);
  assert.equal('generationStatus' in f.context.CreationSessionStore, false);
  assert.equal(f.invalidations, 1); assert.equal(f.timers.size, 0);
  assert.equal(f.pill.at(-1).running, false);
});

test('duplicate start shares one promise, one task id and one API chain', async () => {
  const f = fixture(); const first = f.task.start(options()); const id = f.task.getState().taskId;
  assert.equal(f.task.start({ ...options(), story: 'duplicate' }), first);
  assert.equal(f.task.getState().taskId, id);
  await f.drain(); await first;
  assert.equal(f.calls.filter(c => c.body.type === 'story').length, 1);
});

test('template path retains normalized payload and image failure fallback', async () => {
  const f = fixture((url, body) => body.type === 'image' ? response({ error: 'image unavailable' }, false, 500) : body.type === 'story' ? response({ response: JSON.stringify({ ...storyboard, shots: [storyboard.shots[0]] }) }) : undefined);
  const input = { ...options(), selectedTemplate: { id: 'tpl', name: 'Template', structure: [{ action: 'Open', camera: 'close', duration: '2s' }] } };
  const done = f.task.start(input); await f.drain(); await done;
  const state = f.task.getState();
  assert.equal(state.status, 'error'); assert.equal(state.result.generatedImgs[0], '../icon/error.jpg');
  assert.equal(f.calls.some(c => c.body.type === 'story'), true);
  const saved = f.calls.find(c => c.url === '/api/projects').body;
  assert.equal(saved.title, 'Journey'); assert.equal(saved.metadata.templateId, 'tpl');
  assert.equal(saved.shots[0].duration, '4s'); assert.equal(Object.keys(saved.characters).length, 1);
  assert.equal(saved.shots[0].payload.imageStatus, 'failed');
});

test('story error and malformed JSON are terminal, retry keeps original task input', async () => {
  let fail = true;
  const f = fixture((url, body) => fail && body.type === 'story' ? response({ error: 'try again' }, false, 503) : undefined);
  const first = f.task.start(options()); await f.drain(); await first;
  assert.equal(f.task.getState().status, 'error'); assert.equal(f.task.getState().error.status, 503);
  assert.equal(f.calls.length, 1); const oldId = f.task.getState().taskId;
  fail = false;
  const retry = f.task.retry(); await f.drain(); await retry;
  assert.equal(f.task.getState().status, 'completed'); assert.equal(f.task.getState().taskId, oldId);
  const malformed = fixture(() => response({ response: 'not JSON' }));
  const bad = malformed.task.start(options()); await malformed.drain(); await bad;
  assert.equal(malformed.task.getState().status, 'error'); assert.equal(malformed.calls.length, 2);
});

test('cancel owns fetch signal; late uncooperative response cannot revive cancelled task', async () => {
  const held = deferred(); const f = fixture(() => held.promise);
  const pending = f.task.start(options()); await tick();
  assert.equal(f.calls[0].signal.aborted, false);
  assert.equal(f.task.cancel(), true); assert.equal(f.calls[0].signal.aborted, true);
  assert.equal(f.task.getState().status, 'cancelled'); assert.equal(f.task.cancel(), false);
  held.resolve(response({ response: JSON.stringify(storyboard) })); await pending;
  assert.equal(f.task.getState().status, 'cancelled'); assert.equal(f.calls.length, 1); assert.equal(f.timers.size, 0);
});

test('generation has no artificial delay timers', async () => {
  const f = fixture(); await f.task.start(options());
  assert.equal(f.timers.size, 0);
  assert.equal(f.task.getState().status, 'completed');
});

test('abort during image request escapes fallback and never starts next image or save', async () => {
  const held = deferred(); const f = fixture((url, body) => body.type === 'image' ? held.promise : undefined);
  const pending = f.task.start(options()); await f.drain();
  assert.equal(f.calls.at(-1).body.type, 'image'); f.task.cancel();
  held.resolve(response({ image: ['late-image'] })); await pending;
  assert.equal(f.calls.length, 2); assert.equal(f.task.getState().status, 'cancelled');
});

test('reset followed by new task rejects obsolete writes and obsolete finally cleanup', async () => {
  const held = deferred(); let first = true;
  const f = fixture((url, body) => { if (body.type === 'story' && first) { first = false; return held.promise; } });
  const old = f.task.start(options()); await tick(); f.task.reset();
  const next = f.task.start({ ...options(), story: 'New story' }); const newId = f.task.getState().taskId;
  held.resolve(response({ response: JSON.stringify(storyboard) })); await old;
  assert.equal(f.task.getState().taskId, newId); assert.equal(f.task.getState().status, 'generating');
  assert.equal(f.task.start(options()), next);
  await f.drain(); await next;
  assert.equal(f.task.getState().status, 'completed'); assert.equal(f.calls.find(c => c.url === '/api/projects').body.metadata.originalStory, 'New story');
});

test('cancel during save suppresses cache invalidation from late success', async () => {
  const held = deferred(); const f = fixture(url => url === '/api/projects' ? held.promise : undefined);
  const pending = f.task.start(options()); await f.drain();
  assert.equal(f.calls.at(-1).url, '/api/projects'); f.task.cancel();
  held.resolve(response({ project: { id: 'too-late' } })); await pending;
  assert.equal(f.invalidations, 0); assert.equal(f.task.getState().projectId, null);
});

test('save failure remains non-fatal and anonymous task skips save', async () => {
  const f = fixture(url => url === '/api/projects' ? response({}, false, 500) : undefined);
  const pending = f.task.start(options()); await f.drain(); await pending;
  assert.equal(f.task.getState().status, 'completed'); assert.equal(f.task.getState().projectId, null);
  f.context.spaAuth.isLoggedIn = () => false;
  const next = f.task.start(options()); await f.drain(); await next;
  assert.equal(f.calls.filter(c => c.url === '/api/projects').length, 1);
});

test('input/getState snapshots cannot mutate authoritative result or recreate legacy globals', async () => {
  const f = fixture(); const input = options(); const pending = f.task.start(input);
  input.story = 'Changed draft'; input.ratio = '1:1'; input.style.name = 'Changed style';
  f.context.CreationSessionStore.story = 'Another draft';
  await f.drain(); await pending;
  const state = f.task.getState(); state.result.generatedImgs.length = 0;
  for (const key of ['generatedImgs', 'generatedStoryTitles', 'generatedStoryCams', 'generatedPrompts', 'generatedShotData', 'storyboardData', 'isGeneratingStoryboard']) {
    assert.equal(key in f.context, false, `dead global ${key} must stay absent`);
  }
  for (const key of ['generationStatus', 'resolvedVariables', 'finalPrompts', 'storyboardData', 'error']) {
    assert.equal(key in f.context.CreationSessionStore, false, `task state ${key} must not be mirrored into creation`);
  }
  assert.equal(f.task.getState().result.generatedImgs.length, 2);
  assert.equal(f.task.getState().result.generatedPrompts.length, 2);
  assert.equal(f.calls.find(c => c.url === '/api/projects').body.metadata.originalStory, 'A small journey');
  assert.equal(f.calls.find(c => c.url === '/api/projects').body.style, '預設風格'); assert.equal(f.calls.find(c => c.url === '/api/projects').body.ratio, '橫向16:9');
});

test('unsubscribe simulates leave; resubscribe restores running and completed task without new requests', async () => {
  const f = fixture(); const received = [];
  const unsubscribe = f.task.subscribe(s => received.push(s.status));
  const pending = f.task.start(options()); await tick(); unsubscribe();
  const count = received.length; await f.drain(); await pending;
  assert.equal(received.length, count); assert.equal(f.task.getState().status, 'completed');
  let restored;
  const leave = f.task.subscribe(s => { restored = s; }); leave();
  assert.equal(restored.status, 'completed'); assert.equal(restored.result.generatedImgs.length, 2);
  assert.equal(f.calls.length, 10);
  const singleton = f.task; vm.runInContext(taskSource, f.context); assert.equal(f.context.GenerationTask, singleton);
});

test('CreationSessionStore reset and CreationController cleanup cancel app task; idle direct entry is inert', async () => {
  const f = fixture(); assert.equal(f.task.getState().status, 'idle'); assert.equal(f.calls.length, 0);
  for (const reset of [() => f.context.CreationSessionStore.reset({ force: true }), () => f.context.CreationController.reset(), () => f.task.cleanup()]) {
    const pending = f.task.start(options()); await tick(); const last = f.calls.at(-1);
    reset(); await pending;
    assert.equal(last.signal.aborted, true); assert.equal(f.task.getState().status, 'idle');
    assert.equal(f.timers.size, 0); assert.equal(f.task.getState().result.generatedImgs.length, 0);
  }
});


test('retry deadline projection follows wall clock without scheduling an extra API timer', async () => {
  let images = 0;
  const f = fixture((url, body) => body.type === 'image' && ++images === 2 ? response({}, false, 429) : undefined);
  const pending = f.task.start(options()); await tick();
  const waiting = f.task.getState(); const id = waiting.taskId;
  assert.equal(waiting.retry.shotIndex, 1); assert.equal(waiting.retry.attempt, 1); assert.equal(waiting.retry.maxAttempts, 3);
  assert.match(f.task.retryStatus(waiting, waiting.retry.retryAt - 1901), /2 秒/);
  assert.match(f.task.retryStatus(waiting, waiting.retry.retryAt - 901), /1 秒/);
  assert.match(f.task.retryStatus(waiting, waiting.retry.retryAt), /正在重新生成第 2 個分鏡/);
  assert.equal(f.timers.size, 1); assert.equal(images, 2);
  const messages = []; const leave = f.task.subscribe(s => messages.push(s.progress.statusText)); leave();
  await f.drain(); await pending;
  assert.equal(f.task.getState().retry, null); assert.equal(f.task.getState().taskId, id); assert.equal(images, 3);
});

test('planning retry retains task ID and cannot create a second task', async () => {
  let fail = true;
  const f = fixture((url, body) => fail && body.type === 'story' ? response({}, false, 400) : undefined);
  await f.task.start(options()); const id = f.task.getState().taskId;
  fail = false; await f.task.retry(); assert.equal(f.task.getState().taskId, id);
  assert.equal(f.task.getState().status, 'completed');
});


test('image upload failure forbids Base64 fallback, marks pending_retry, and succeeds on retrySave', async () => {
  let failUpload = true;
  const f = fixture(url => {
    if (url.endsWith('/image-upload') && failUpload) {
      return response({ error: '無法準備圖片上傳，請稍後重試。' }, false, 500);
    }
    return undefined;
  });
  const pending = f.task.start(options());
  await f.drain(); await pending;
  const state = f.task.getState();
  assert.equal(state.status, 'completed');
  assert.equal(state.save.status, 'failed');
  assert.equal(state.projectId, 'project-42');
  assert.equal(state.result.generatedShotData[0].payload.uploadStatus, 'pending_retry');
  // Must NOT send Base64 data URI via PATCH
  const badPatch = f.calls.find(c => c.url === '/api/projects/project-42/shots/shot-1' && String(c.body?.payloadPatch?.image || '').startsWith('data:'));
  assert.equal(badPatch, undefined);

  // Retry succeeds when storage recovers without regenerating images
  failUpload = false;
  const retried = await f.task.retrySave();
  assert.equal(retried.save.status, 'saved');
  const patch = f.calls.find(c => c.url === '/api/projects/project-42/shots/shot-1');
  assert.ok(patch);
  assert.ok(!String(patch.body.payloadPatch.image || '').startsWith('data:'));
});

test('direct storage PUT failure falls back to server-assisted shot image upload', async () => {
  const f = fixture((url, body, init) => {
    if (url === '/api/ask-gemini' && body?.type === 'image') {
      return response({ image: ['data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='] });
    }
    if (String(url).startsWith('https://storage.test/upload')) {
      return response({}, false, 403);
    }
    if (String(url).endsWith('/image') && init.method === 'POST') {
      return response({ storageRef: 'storage://storyboard-images/projects/project-42/shots/fallback.png' });
    }
    return undefined;
  });
  const pending = f.task.start(options());
  await f.drain(); await pending;
  const state = f.task.getState();
  assert.equal(state.status, 'completed');
  assert.equal(state.save.status, 'saved');
  const serverUploads = f.calls.filter(c => String(c.url).endsWith('/image'));
  assert.equal(serverUploads.length, 2);
  const patch = f.calls.find(c => c.url === '/api/projects/project-42/shots/shot-1');
  assert.equal(patch.body.payloadPatch.image, 'storage://storyboard-images/projects/project-42/shots/fallback.png');
});
