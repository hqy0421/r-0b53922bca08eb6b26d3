import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startServer } from '../server/http.mjs';
import { launch } from './cdp.mjs';

test('run a sample, load distinct optional chunks, traverse a local entry and review its saved proof', { timeout: 35000 }, async () => {
  const server = await startServer({ port: 0 });
  let browser;
  try {
    browser = await launch();
    const session = await browser.context();
    const page = await session.page();
    await page.go(server.origin);
    await page.ready();
    assert.equal(await page.text('h1'), '排版往返实验台');
    assert.deepEqual(await page.js('performance.getEntriesByType("resource").filter(e=>e.name.includes("/chunks/")).map(e=>e.name)'), []);
    await page.click('#begin-run');
    await page.click('#toggle-ruler');
    await page.wait('document.querySelector(".ruler")?.dataset.measuredWidth', 'calibrated ruler');
    await page.click('#load-plate');
    await page.wait('document.querySelector("#plate-holder img")?.naturalWidth === 920', 'decoded plate');
    await page.wait('performance.getEntriesByType("resource").filter(e=>e.name.includes("/chunks/")).length === 2');
    await page.click('[data-jump="sounding"]');
    await page.click('#mark-place');
    await page.click('[data-jump="register"]');
    await page.click('#return-place');
    await page.wait('document.querySelector("#frame-status").textContent.includes("100%")', 'settled selected sentence');
    await page.click('#capture-frame');
    assert.match(await page.text('#desk-message'), /已保存取样/);
    await page.click('#finish-run');

    const original = await page.js('JSON.parse(localStorage.getItem("tlp:records")).at(-1)');
    assert.equal(original.proof.sentence, 'drift');
    assert.equal(original.proof.plate.plate, 'fog');

    await page.click('a[href="/archive"]');
    await page.wait('location.pathname === "/archive" && document.querySelector("#return-reader")', 'local detour');
    await page.click('#return-reader');
    await page.ready();
    await page.wait('document.querySelector("#return-banner").textContent.includes("资料室")', 'native pageshow captured return');
    const events = await page.js('Array.from(document.querySelectorAll("#timeline-list details pre"), pre => JSON.parse(pre.textContent))');
    assert.ok(events.some(event => event.kind === 'pageshow' && event.trusted && typeof event.detail.persisted === 'boolean'));

    const other = await session.page();
    await other.go(server.origin + '/review?record=' + original.id);
    await other.wait('document.querySelector("#review-output")?.dataset.recordId');
    assert.equal(await other.text('#review-verdict'), '可交接');
    assert.match(browser.version.product, /(Chrome|Edge)\//);
    await session.close();
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('switch active Chromium tabs and collect the native hidden and visible states', { timeout: 35000 }, async () => {  const server = await startServer({ port: 0 });
  let browser;
  try {
    browser = await launch();
    const session = await browser.context();
    const reader = await session.page();
    const other = await session.page();
    await reader.go(server.origin);
    await other.go(server.origin + '/reference');
    await reader.activate();
    await reader.ready();
    await reader.wait('document.visibilityState === "visible"');
    await reader.click('#begin-run');
    await other.activate();
    await reader.wait('document.visibilityState === "hidden"');
    await reader.activate();
    await reader.wait('document.visibilityState === "visible"');
    await reader.wait('document.querySelector("#visibility-count").textContent.includes("离开 1 次 · 回到 1 次")');
    const events = await reader.js('Array.from(document.querySelectorAll("#timeline-list details pre"), el=>JSON.parse(el.textContent))');
    assert.ok(events.some(row => row.kind === 'visibilitychange' && row.state === 'hidden' && row.trusted));
    assert.ok(events.some(row => row.kind === 'visibilitychange' && row.state === 'visible' && row.trusted));
    await session.close();
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('keep the previous plate marked while the next edition loads and seal plate states truthfully', { timeout: 35000 }, async () => {
  const server = await startServer({ port: 0 });
  let browser;
  try {
    browser = await launch();
    const session = await browser.context();
    const page = await session.page();
    await page.go(server.origin);
    await page.ready();
    await page.click('#begin-run');
    await page.click('#load-plate');
    await page.wait('document.querySelector("#plate-holder img")?.dataset.plate === "fog"', 'morning plate decoded');
    await page.click('[data-jump="sounding"]');
    await page.wait('document.querySelector("#frame-status").textContent.includes("100%")', 'settled sentence');
    await page.value('#edition-option', 'revised');
    await page.value('#profile-option', 'staged');
    await page.click('[data-jump="sounding"]');
    await page.click('#load-plate');
    const reference = await session.page();
    await reference.go(server.origin + '/reference');
    await reference.activate();
    await page.activate();
    await page.wait('document.querySelector("#plate-holder img")?.dataset.plate === "fog"', 'previous plate retained while loading');
    await page.wait('document.querySelector("#plate-holder .plate-badge")?.textContent.includes("上一版图版 · 晨刊初校")', 'previous edition badge');
    await page.wait('document.querySelector("#plate-holder .plate-note")?.textContent.includes("正在读取图版 · 晨刊复校")', 'loading note');
    await page.wait('document.querySelector("#frame-status").textContent.includes("100%")', 'settled again');
    await page.click('#capture-frame');
    assert.match(await page.text('#desk-message'), /已保存取样/);
    await page.click('#finish-run');
    const pending = await page.js('JSON.parse(localStorage.getItem("tlp:records")).at(-1)');
    assert.equal(pending.edition, 'revised');
    assert.equal(pending.proof.plate.status, 'pending');
    assert.equal(pending.proof.plate.plate, 'tide');
    const { proofHtml } = await import('../evidence/paper.mjs');
    assert.match(proofHtml(pending), /待补图/);
    assert.doesNotMatch(proofHtml(pending), /无图版/);
    await page.wait('document.querySelector("#plate-holder img")?.dataset.plate === "tide"', 'current plate replaces previous', 9000);
    await page.wait('document.querySelector("#plate-holder .plate-badge") === null', 'badge cleared once current');
    await page.click('#begin-run');
    await page.wait('document.querySelector("#frame-status").textContent.includes("100%")', 'settled with current plate');
    await page.click('#capture-frame');
    await page.click('#finish-run');
    const decoded = await page.js('JSON.parse(localStorage.getItem("tlp:records")).at(-1)');
    assert.equal(decoded.proof.plate.status, 'decoded');
    assert.equal(decoded.proof.plate.plate, 'tide');
    assert.equal(decoded.proof.plate.edition, 'revised');
    assert.match(proofHtml(decoded), /晨刊复校 · tide/);
    assert.match(proofHtml(decoded), /\/plates\/tide\.svg/);
    await session.close();
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('discard a stale plate response that finishes after a newer request', { timeout: 35000 }, async () => {
  const server = await startServer({ port: 0 });
  let browser;
  try {
    browser = await launch();
    const session = await browser.context();
    const page = await session.page();
    await page.go(server.origin);
    await page.ready();
    await page.value('#edition-option', 'revised');
    await page.value('#profile-option', 'staged');
    await page.click('#load-plate');
    await page.value('#edition-option', 'evening');
    await page.value('#profile-option', 'quick');
    await page.click('#load-plate');
    await page.wait('document.querySelector("#plate-holder img")?.dataset.plate === "dusk"', 'newer plate decoded');
    await page.js('new Promise(ok => setTimeout(ok, 2400))');
    assert.equal(await page.js('document.querySelector("#plate-holder img")?.dataset.plate'), 'dusk');
    assert.equal(await page.js('document.querySelector("#plate-holder .plate-badge") === null'), true);
    await page.click('#begin-run');
    await page.click('[data-jump="sounding"]');
    await page.wait('document.querySelector("#frame-status").textContent.includes("100%")', 'settled sentence');
    await page.click('#capture-frame');
    assert.match(await page.text('#desk-message'), /已保存取样/);
    await page.click('#finish-run');
    const record = await page.js('JSON.parse(localStorage.getItem("tlp:records")).at(-1)');
    assert.equal(record.proof.plate.status, 'decoded');
    assert.equal(record.proof.plate.plate, 'dusk');
    assert.equal(record.proof.plate.edition, 'evening');
    await session.close();
  } finally {
    await browser?.close();
    await server.close();
  }
});

