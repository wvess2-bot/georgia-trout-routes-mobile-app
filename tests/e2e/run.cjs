// Whole-app check in a real browser at iPhone size, against the live feeds.
// Start the preview server first (npm run serve), then: npm run e2e
const { chromium, devices } = require('playwright');
const fs = require('fs');
const APP = require('path').join(__dirname, '..', '..');
const out = require('path').join(__dirname, 'screenshots'); fs.mkdirSync(out, { recursive: true });
(async () => {
  const streams = JSON.parse(fs.readFileSync(`${APP}/data/trout-streams.geojson`, 'utf8'));
  const smith = streams.features.find((f) => f.properties.Name === 'Smith Creek' && f.properties.Delay_har === 'Yes');
  const line = smith.geometry.type === 'LineString' ? smith.geometry.coordinates : smith.geometry.coordinates[0];
  const [lon, lat] = line[Math.floor(line.length / 2)];
  const browser = await chromium.launch({ ...(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } } : {}) });
  const ctx = await browser.newContext({ ...devices['iPhone 14'], geolocation: { latitude: lat + 0.002, longitude: lon + 0.002 }, permissions: ['geolocation'] });
  const page = await ctx.newPage();
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('requestfailed', (r) => problems.push('failed: ' + r.url().slice(0, 120) + ' ' + r.failure()?.errorText));
  const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
  const step = async (name, fn) => { try { await fn(); console.log('ok   ' + name); } catch (e) { console.log('FAIL ' + name + ': ' + e.message.split('\n')[0]); await shot('fail-' + name.replace(/\W+/g, '-')); } };

  await page.goto('http://localhost:8080/');
  await step('overview loads with gauges', async () => {
    await page.waitForSelector('.gauge-icon', { timeout: 30000 });
    await page.waitForSelector('.gauge-icon.near, .gauge-icon.above, .gauge-icon.below', { timeout: 30000 });
    await page.waitForTimeout(4000);
    await shot('01-overview');
    const counts = await page.evaluate(() => ({ gauges: document.querySelectorAll('.gauge-icon').length, coloured: document.querySelectorAll('.gauge-icon.near, .gauge-icon.above, .gauge-icon.below').length }));
    console.log('     ', JSON.stringify(counts));
  });

  // Centre the map on a delayed-harvest stretch of Smith Creek and tap it.
  await page.evaluate(([la, lo]) => localStorage.setItem('ga-trout-view', JSON.stringify({ lat: la, lon: lo, zoom: 14 })), [lat, lon]);
  await page.reload();
  await page.waitForSelector('.gauge-icon', { timeout: 30000 });
  await page.waitForTimeout(5000);
  const vp = page.viewportSize();
  await step('silent gauges are left off the map', async () => {
    const n = await page.evaluate(async () => {
      const g = await (await fetch('data/gauges.json')).json();
      const list = Array.isArray(g) ? g : (g.gauges ?? g.features);
      const saved = JSON.parse(localStorage.getItem('ga-trout-readings'));
      const cut = saved.t - 14 * 86400000;
      const live = new Set(saved.r.filter((r) => r[6] && Date.parse(r[6]) >= cut).map((r) => r[0]));
      return { inSnapshot: list.length, expected: list.filter((x) => live.has(x.id ?? x.properties?.id)).length, drawn: document.querySelectorAll('.gauge-icon').length };
    });
    console.log('      gauges:', JSON.stringify(n));
    if (n.drawn !== n.expected || !(n.drawn > 50) || n.drawn >= n.inSnapshot) throw new Error('gauge dots drawn do not match gauges reporting in the last 14 days');
  });
  await step('silent gauges are left out of search', async () => {
    const silent = await page.evaluate(async () => {
      const list = await (await fetch('data/gauges.json')).json();
      const saved = JSON.parse(localStorage.getItem('ga-trout-readings'));
      const cut = saved.t - 14 * 86400000;
      const live = new Set(saved.r.filter((r) => r[6] && Date.parse(r[6]) >= cut).map((r) => r[0]));
      const names = new Set(list.filter((g) => live.has(g.id)).map((g) => g.name));
      return list.find((g) => !live.has(g.id) && !names.has(g.name) && g.lat > 33.5 && g.lat < 35)?.name;
    });
    await page.tap('#btn-search');
    await page.fill('#search-input', silent);
    await page.waitForTimeout(700);
    const found = await page.locator('button[data-result]').allInnerTexts();
    console.log('      searched silent gauge', JSON.stringify(silent), '->', found.length, 'results');
    if (found.some((t) => t.toUpperCase().includes(silent.toUpperCase()) && /USGS stream gauge/.test(t))) throw new Error('silent gauge found by search');
    await page.tap('#search-close');
  });
  await step('tap stream shows details', async () => {
    await page.touchscreen.tap(vp.width / 2, vp.height / 2);
    await page.waitForSelector('#sheet:not([hidden]) h2', { timeout: 5000 });
    const text = await page.innerText('#sheet-body');
    console.log('     ', JSON.stringify(text.slice(0, 600)));
    if (!/Smith Creek/.test(text) || !/Delayed harvest stream from November 1st to May 15th/.test(text)) throw new Error('wrong stream details');
    if (!/Same river basin \(Chattahoochee\)/.test(text)) throw new Error('gauge basin not stated');
    if (!/ANGLER NOTES/i.test(text) || !(await page.locator('#sheet-body .notes li').count())) throw new Error('no angler notes');
    // DNR's stocked layer is live, so a date only shows while this stretch is in it.
    console.log('      stocking line:', JSON.stringify((text.match(/Last stocked [^\n]+/) || ['(not in DNR\'s stocked layer right now)'])[0]));
    await shot('02-stream');
  });
  await step('nearest gauge opens gauge reading', async () => {
    await page.tap('#open-gauge');
    await page.waitForSelector('.readings', { timeout: 5000 });
    await page.waitForSelector('svg.trend', { timeout: 20000 });
    const href = await page.getAttribute('#sheet-body a[href*="google.com/maps/dir"]', 'href');
    if (!/destination=34\.70\d+,-83\.72\d+/.test(href)) throw new Error('bad Google Maps link ' + href);
    if (!/34\.70\d+, -83\.72\d+/.test(await page.innerText('#sheet-body .coords'))) throw new Error('no coordinates');
    if (!/Chattahoochee basin/.test(await page.innerText('#sheet-body .sub'))) throw new Error('no basin on gauge');
    console.log('     ', JSON.stringify((await page.innerText('#sheet-body')).slice(0, 500)));
    await shot('03-gauge');
  });
  await step('tapping a gauge on a stream opens the gauge, not the stream', async () => {
    await page.tap('#sheet-close');
    await page.waitForTimeout(500);
    const box = await page.locator('.leaflet-marker-icon[title="CHATTAHOOCHEE RIVER AT HELEN, GA"]').boundingBox();
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    // Dead centre, then a finger's width off to each side: the gauge sits on the river line.
    for (const [dx, dy] of [[0, 0], [13, 0], [-13, 0], [0, 13], [0, -13]]) {
      await page.touchscreen.tap(cx + dx, cy + dy);
      await page.waitForSelector('#sheet:not([hidden]) h2', { timeout: 5000 });
      const h2 = await page.innerText('#sheet-body h2');
      if (!/CHATTAHOOCHEE RIVER AT HELEN/.test(h2)) throw new Error(`tap ${dx},${dy} from the gauge opened "${h2}"`);
      await page.tap('#sheet-close');
      await page.waitForTimeout(300);
      const b = await page.locator('.leaflet-marker-icon[title="CHATTAHOOCHEE RIVER AT HELEN, GA"]').boundingBox();
      if (Math.abs(b.x + b.width / 2 - cx) > 1 || Math.abs(b.y + b.height / 2 - cy) > 1) throw new Error('map moved');
    }
    await page.tap('#btn-menu');
  });
  await step('stocking list jumps to a stream', async () => {
    // The gauge panel from the previous step is still open: every tool button must stay reachable above it.
    for (const id of ['btn-search', 'btn-filter', 'btn-layers', 'btn-locate', 'btn-pin', 'btn-menu']) {
      const ok = await page.evaluate((i) => { const r = document.getElementById(i).getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('button')?.id === i; }, id);
      if (!ok) throw new Error(id + ' is covered');
    }
    await page.tap('#btn-menu'); await page.tap('#open-stocking');
    await page.waitForSelector('button[data-stocked]', { timeout: 5000 });
    console.log('     ', JSON.stringify((await page.innerText('#sheet-body')).slice(0, 260)));
    await shot('13-stocking-list');
    const first = await page.innerText('button[data-stocked] b');
    await page.tap('button[data-stocked]');
    await page.waitForFunction((n) => document.querySelector('#sheet-body h2')?.textContent === n, first, { timeout: 5000 });
    await page.waitForTimeout(2500);
    await shot('14-stocked-stretch');
    await page.tap('#sheet-close');
  });
  await step('search finds a river and opens it', async () => {
    await page.tap('#btn-search');
    await page.fill('#search-input', 'toccoa');
    await page.waitForSelector('button[data-result]', { timeout: 5000 });
    console.log('     ', JSON.stringify((await page.innerText('#search-results')).slice(0, 420)));
    await shot('15-search');
    await page.tap('button[data-result]');
    await page.waitForSelector('#sheet:not([hidden]) h2', { timeout: 5000 });
    const title = await page.innerText('#sheet-body h2');
    if (!/Toccoa/i.test(title)) throw new Error('opened ' + title);
    if (!(await page.isHidden('#search'))) throw new Error('search still open');
    await page.waitForTimeout(3000);
    await shot('16-search-result');
    await page.tap('#sheet-close');
  });
  await step('search finds access points, land and gauges', async () => {
    for (const [q, kind] of [['buford hatchery', 'Access points'], ['dukes creek trailhead', 'Access points'], ['cohutta', 'Public land'], ['helen', 'Stream gauges']]) {
      await page.tap('#btn-search');
      await page.fill('#search-input', q);
      await page.waitForSelector('button[data-result]', { timeout: 5000 });
      const text = await page.innerText('#search-results');
      if (!text.toUpperCase().includes(kind.toUpperCase())) throw new Error(q + ' gave no ' + kind + ': ' + text.slice(0, 120));
      await page.tap('button[data-result]');
      await page.waitForSelector('#sheet:not([hidden]) h2', { timeout: 5000 });
      console.log('      ' + q + ' -> ' + (await page.innerText('#sheet-body h2')));
      await page.tap('#sheet-close');
    }
    await page.tap('#btn-search'); await page.fill('#search-input', 'zzzz');
    await page.waitForFunction(() => /Nothing found/.test(document.getElementById('search-results').textContent));
    await page.tap('#search-close');
  });
  await step('forest road and trail open when tapped', async () => {
    // Midpoints of Forest Road 4D and the Arkaquah Trail, each clear of streams and other lines.
    for (const [la, lo, kind, title] of [[34.80047, -84.01901, 'Forest Service road', /Forest Road 4D · Spencer/], [34.87373, -83.83195, 'Forest Service trail', /Arkaquah/], [34.67447, -83.36429, 'closed to vehicles', /Forest Road 182\b[\s\S]*Closed to motor vehicles/]]) {
      await page.evaluate(([a, o]) => localStorage.setItem('ga-trout-view', JSON.stringify({ lat: a, lon: o, zoom: 15 })), [la, lo]);
      await page.reload();
      await page.waitForSelector('.gauge-icon', { state: 'attached', timeout: 30000 });
      await page.waitForTimeout(3500);
      await page.touchscreen.tap(vp.width / 2, vp.height / 2);
      await page.waitForSelector('#sheet:not([hidden]) h2', { timeout: 5000 });
      const text = await page.innerText('#sheet-body');
      console.log('     ', JSON.stringify(text.slice(0, 200)));
      if (!text.includes(kind) || !title.test(text)) throw new Error('wrong details for ' + kind);
      await page.waitForTimeout(1500);
      await shot(kind === 'Forest Service road' ? '17-forest-road' : kind === 'closed to vehicles' ? '21-closed-road' : '18-forest-trail');
      await page.tap('#sheet-close');
    }
  });
  await step('forest roads and trails can be searched and switched off', async () => {
    for (const [q, heading, title] of [['fs 44', 'FOREST ROADS', /Forest Road 44 · Chattahoochee River/], ['benton mackaye', 'FOREST TRAILS', /Benton Mackaye/]]) {
      await page.tap('#btn-search');
      await page.fill('#search-input', q);
      await page.waitForSelector('button[data-result]', { timeout: 5000 });
      const text = await page.innerText('#search-results');
      if (!text.toUpperCase().includes(heading)) throw new Error(q + ' gave no ' + heading + ': ' + text.slice(0, 160));
      await page.tap(`h3:text-is("${heading[0] + heading.slice(1).toLowerCase()}") + button`);
      await page.waitForSelector('#sheet:not([hidden]) h2', { timeout: 5000 });
      const h2 = await page.innerText('#sheet-body h2');
      console.log('      ' + q + ' -> ' + h2);
      if (!title.test(h2)) throw new Error('opened ' + h2);
      await page.waitForTimeout(2000);
      if (q === 'fs 44') await shot('19-road-from-search');
      await page.tap('#sheet-close');
    }
    await page.tap('#btn-layers');
    await page.uncheck('input[data-layer="roads"]'); await page.uncheck('input[data-layer="closedRoads"]'); await page.uncheck('input[data-layer="trails"]');
    await shot('20-layers');
    await page.check('input[data-layer="roads"]'); await page.check('input[data-layer="closedRoads"]'); await page.check('input[data-layer="trails"]');
    await page.tap('#sheet-close');
  });
  // Back to Smith Creek for the steps below.
  await page.evaluate(([la, lo]) => localStorage.setItem('ga-trout-view', JSON.stringify({ lat: la, lon: lo, zoom: 14 })), [lat, lon]);
  await page.reload();
  await page.waitForSelector('.gauge-icon', { timeout: 30000 });
  await page.waitForTimeout(4000);
  await step('map view switch: conditions, rules, access', async () => {
    const on = () => page.evaluate(() => document.querySelector('#views button.on')?.textContent);
    if ((await on()) !== 'Conditions') throw new Error('should open on Conditions, got ' + (await on()));
    await shot('27-view-conditions');
    await page.tap('#views button[data-view="access"]');
    await page.waitForTimeout(600);
    if ((await on()) !== 'Access') throw new Error('Access not selected');
    const gaugesShown = await page.evaluate(() => document.querySelectorAll('.leaflet-marker-icon.gauge, .gauge-dot').length);
    await page.tap('#btn-layers');
    const key = await page.innerText('#sheet-body');
    if (!/Access view always shows/.test(key)) throw new Error('no access note in layers');
    await page.tap('#sheet-close');
    await shot('28-view-access');
    await page.tap('#views button[data-view="rules"]');
    await page.waitForTimeout(400);
    await shot('29-view-rules');
    await page.reload();
    await page.waitForSelector('#views button.on');
    if ((await on()) !== 'Rules') throw new Error('view not remembered');
    await page.tap('#views button[data-view="conditions"]');
    await page.waitForTimeout(1500);
    console.log('      gauge markers in access view:', gaugesShown);
  });

  await step('double tap zooms in; tapping the flow chart shows a day', async () => {
    const zoom = () => page.evaluate(() => JSON.parse(localStorage.getItem('ga-trout-view')).zoom);
    const doubleTap = async (x, y) => { await page.touchscreen.tap(x, y); await page.waitForTimeout(120); await page.touchscreen.tap(x, y); await page.waitForTimeout(900); };
    const before = await zoom();
    // Zoom beside the gauge so it stays on screen for the next part.
    const g0 = await page.locator('.leaflet-marker-icon[title="CHATTAHOOCHEE RIVER AT HELEN, GA"]').boundingBox();
    await doubleTap(g0.x + g0.width / 2 + 50, g0.y + g0.height / 2 - 70);
    if ((await zoom()) !== before + 1) throw new Error(`empty map: zoom ${before} -> ${await zoom()}`);
    // On a gauge: zooms, and leaves no card open.
    const box = await page.locator('.leaflet-marker-icon[title="CHATTAHOOCHEE RIVER AT HELEN, GA"]').boundingBox();
    const mid = await zoom();
    const vp = page.viewportSize();
    if (box.y < 130 || box.y + box.height > vp.height || box.x < 0 || box.x + box.width > vp.width) throw new Error('test setup: gauge is off screen at ' + JSON.stringify(box));
    await doubleTap(box.x + box.width / 2, box.y + box.height / 2);
    if ((await zoom()) !== mid + 1) throw new Error(`on a gauge: zoom ${mid} -> ${await zoom()}`);
    if (await page.evaluate(() => !document.getElementById('sheet').hidden)) throw new Error('a card was left open after a double tap');
    // A single tap still opens the gauge, and its chart answers taps.
    const again = await page.locator('.leaflet-marker-icon[title="CHATTAHOOCHEE RIVER AT HELEN, GA"]').boundingBox();
    await page.touchscreen.tap(again.x + again.width / 2, again.y + again.height / 2);
    await page.waitForSelector('#sheet-body svg.trend .trend-day', { timeout: 20000 });
    await page.evaluate(() => document.querySelector('#sheet-body svg.trend').scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(300);
    const day = await page.locator('#sheet-body .trend-day').nth(2).boundingBox();
    await page.touchscreen.tap(day.x + day.width / 2, day.y + day.height / 2);
    await page.waitForTimeout(300);
    const read = await page.innerText('#trend-read');
    console.log('      chart says:', JSON.stringify(read));
    if (!/\d.* cfs, daily average/.test(read)) throw new Error('no flow shown for the tapped day: ' + read);
    await shot('30-chart-day');
    await page.tap('#sheet-close');
    await page.tap('#btn-menu'); await page.tap('#sheet-close');
  });

  await step('lidar background and distance filter', async () => {
    await page.tap('#btn-layers');
    const names = await page.locator('#basemaps button').allInnerTexts();
    if (names.join(',') !== 'Topo,Satellite,Lidar') throw new Error('backgrounds: ' + names);
    await page.tap('#basemaps button[data-basemap="lidar"]');
    await page.tap('#sheet-close');
    await page.waitForFunction(() => [...document.querySelectorAll('.leaflet-tile-loaded')].some((t) => t.src.includes('elevation.nationalmap.gov') && t.naturalWidth === 256), null, { timeout: 45000 });
    await page.waitForTimeout(2500);
    await shot('31-lidar');
    await page.tap('#btn-layers');
    await page.tap('#basemaps button[data-basemap="topo"]');
    await page.tap('#sheet-close');
    await page.tap('#btn-filter');
    await page.tap('button[data-miles="25"]');
    await page.tap('#show-matches');
    await page.waitForSelector('button[data-match]', { timeout: 8000 });
    const pins25 = await page.locator('.match-pin').count();
    if (pins25 !== 20) throw new Error('expected 20 pins for a long list, got ' + pins25);
    const text = await page.innerText('#sheet-body');
    const count = Number(text.match(/(\d+) streams? match/i)?.[1]);
    const miles = [...text.matchAll(/· (\d+(?:\.\d+)?) mi /g)].map((m) => Number(m[1]));
    console.log('      within 25 mi:', count, 'streams; farthest listed', Math.max(...miles));
    if (!count || miles.some((m) => m > 25)) throw new Error('distance filter let a far stream through');
    if (!(await page.evaluate(() => document.getElementById('btn-filter').classList.contains('on')))) throw new Error('filter button not lit');
    await shot('32-distance-filter');
    await page.tap('#clear-filters');
    await page.tap('#sheet-close');
  });

  await step('stream card shows rain and the forecast', async () => {
    await page.tap('#btn-menu');
    await page.tap('#open-today');
    await page.tap('button[data-drive="0"]');
    await page.waitForSelector('button[data-today]', { timeout: 8000 });
    const list = await page.innerText('#sheet-body');
    console.log('      today:', JSON.stringify(list.split('\n').filter((l) => /^\d+\. /.test(l)).slice(0, 5)));
    if (!/Delayed harvest in season|Stocked|Flow near normal/.test(list)) throw new Error('no reasons shown');
    await shot('25-today');
    await page.tap('button[data-today]');
    await page.waitForSelector('#sheet-body .forecast', { timeout: 20000 });
    const card = await page.innerText('#sheet-body');
    console.log('      weather:', JSON.stringify(card.match(/Rain,[^\n]*/)?.[0]), JSON.stringify(card.match(/National Weather Service[^\n]*/)?.[0]));
    if (!/Rain, /.test(card)) throw new Error('no rain line');
    await page.evaluate(() => document.querySelector('#sheet-body .forecast').scrollIntoView({ block: 'center' }));
    await shot('26-weather');
    await page.tap('#sheet-close');
  });

  await step('filters pick out matching streams', async () => {
    await page.tap('#btn-filter');
    await page.check('input[data-filter="dh"]');
    await page.waitForSelector('#show-matches', { timeout: 5000 });
    const text = await page.innerText('#sheet-body');
    console.log('     ', JSON.stringify(text.match(/\d+ streams? match[\s\S]{0,120}/)?.[0]));
    if (!(await page.evaluate(() => document.getElementById('btn-filter').classList.contains('on')))) throw new Error('filter button not lit');
    await shot('22-filters');
    await page.check('input[data-filter="good"]');
    await page.waitForTimeout(400);
    console.log('      + good conditions:', JSON.stringify((await page.innerText('#sheet-body')).match(/\d+ streams? match|Nothing matches/)?.[0]));
    await page.uncheck('input[data-filter="good"]');
    await page.tap('#show-matches');
    await page.waitForSelector('button[data-match]');
    const listed = await page.innerText('#sheet-body');
    if (!/Smith Creek/.test(listed)) throw new Error('Smith Creek is delayed harvest but not listed');
    const rows = await page.locator('button[data-match]').count();
    const pins = await page.locator('.match-pin').count();
    if (!pins || pins !== Math.min(rows, 20)) throw new Error(`expected a pin per listed stream, got ${pins} pins for ${rows} rows`);
    // Every pin is on screen, between the top bars and the list panel.
    const sheetTop = (await page.locator('#sheet').boundingBox()).y;
    const boxes = await page.locator('.match-pin').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.bottom }; }));
    const hiddenPins = boxes.filter((b) => b.x < 0 || b.x > 390 || b.y < 124 || b.y > sheetTop);
    if (hiddenPins.length) throw new Error('pins off screen after fitting: ' + JSON.stringify(hiddenPins) + ' sheet top ' + sheetTop);
    const nums = await page.locator('.match-no:not(.none)').allInnerTexts();
    if (nums.join(',') !== Array.from({ length: pins }, (_, i) => i + 1).join(',')) throw new Error('list numbers: ' + nums);
    console.log('     ', rows, 'rows,', pins, 'pins, all on screen');
    await shot('33-match-list');
    await page.tap('#sheet-close');
    if (!(await page.isVisible('#match-bar'))) throw new Error('no match bar on the map');
    console.log('      bar says', JSON.stringify(await page.innerText('#match-list')));
    await page.waitForTimeout(800);
    await shot('34-match-pins');
    await page.locator('.match-pin').first().tap();
    await page.waitForSelector('#sheet:not([hidden]) h2', { timeout: 5000 });
    console.log('      pin opened', await page.innerText('#sheet-body h2'));
    await page.tap('#sheet-close');
    await page.tap('#match-list');
    await page.waitForSelector('button[data-match]');
    await page.tap('button[data-match]');
    await page.waitForSelector('#sheet:not([hidden]) h2', { timeout: 5000 });
    console.log('      opened', await page.innerText('#sheet-body h2'));
    await page.waitForTimeout(1500);
    await shot('23-filtered-map');
    await page.tap('#btn-filter');
    await page.uncheck('input[data-filter="dh"]');
    await page.check('input[data-filter="quiet"]');
    await page.tap('#show-matches');
    await page.waitForSelector('button[data-match]');
    const quiet = await page.locator('button[data-match]').count();
    if (quiet !== 15) throw new Error('expected 15 little-known creeks, got ' + quiet);
    await shot('24-quiet-creeks');
    await page.tap('#clear-filters');
    if (await page.evaluate(() => document.getElementById('btn-filter').classList.contains('on'))) throw new Error('filter still on');
    if (await page.isVisible('#match-bar') || await page.locator('.match-pin').count()) throw new Error('pins or bar left after clearing');
    await page.tap('#sheet-close');
  });
  await step('layers panel', async () => { await page.tap('#btn-layers'); await page.waitForSelector('#basemaps'); await shot('04-layers'); await page.tap('button[data-basemap=satellite]'); await page.tap('#sheet-close'); await page.waitForTimeout(4000); await shot('05-satellite'); await page.tap('#btn-layers'); await page.tap('button[data-basemap=topo]'); await page.tap('#sheet-close'); });
  await step('drop and edit a pin', async () => {
    await page.tap('#btn-pin'); await page.tap('#pin-here');
    await page.tap('button[data-type=parking]'); await page.fill('#pin-note', 'Gravel pull-off, room for 3 trucks'); await shot('06-pin-form');
    await page.tap('#pin-save');
    await page.waitForSelector('.pin-icon');
    await page.tap('#sheet-close');
    if ((await page.locator('.pin-icon').count()) !== 1) throw new Error('pin not drawn');
    await page.reload(); await page.waitForSelector('.pin-icon', { timeout: 30000 });
  });
  await step('gps shows position', async () => { await page.waitForTimeout(2000); await page.tap('#btn-locate'); await page.waitForSelector('.me-icon', { timeout: 10000 }); await page.waitForTimeout(3000); await shot('07-gps'); });
  await step('tap public land', async () => {
    await page.touchscreen.tap(60, vp.height - 200);
    await page.waitForTimeout(800);
    console.log('     ', JSON.stringify((await page.innerText('#sheet-body')).slice(0, 200)));
  });
  await step('save area offline', async () => {
    await page.tap('#btn-menu'); await page.waitForSelector('#save-area'); await shot('08-menu');
    await page.tap('#save-area'); await page.waitForSelector('#area-name');
    console.log('     ', JSON.stringify((await page.innerText('#sheet-body')).slice(0, 300)));
    await page.fill('#area-name', 'Smith Creek'); await shot('09-save');
    await page.tap('#area-save');
    await page.waitForSelector('button[data-open]', { timeout: 180000 });
    console.log('     ', JSON.stringify((await page.innerText('#sheet-body')).slice(0, 200)));
    await shot('10-saved');
  });
  await step('works offline after reload', async () => {
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForTimeout(8000); // let the service worker finish caching the app
    await ctx.setOffline(true);
    await page.reload();
    await page.waitForSelector('.gauge-icon', { timeout: 30000 });
    await page.waitForTimeout(4000);
    const tiles = await page.evaluate(() => [...document.querySelectorAll('img.leaflet-tile')].filter((i) => i.complete && i.naturalWidth > 0).length);
    console.log('      tiles drawn offline:', tiles, '| status:', await page.innerText('#status'));
    if (!tiles) throw new Error('no basemap tiles offline');
    const streamsDrawn = await page.evaluate(() => { const c = document.querySelector('.leaflet-streams-pane canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; });
    console.log('      stream pixels drawn offline:', streamsDrawn);
    if (!streamsDrawn) throw new Error('streams not drawn offline');
    await page.tap('#btn-menu');
    await page.waitForSelector('button[data-open]', { timeout: 5000 });
    await page.tap('button[data-open]');
    await page.waitForTimeout(3000);
    await shot('11-offline');
    await ctx.setOffline(false);
  });
  console.log('problems:', problems.length ? '\n' + [...new Set(problems)].slice(0, 15).join('\n') : 'none');
  await browser.close();
})();
