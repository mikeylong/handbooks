// Run against shipped styles, a frozen reader and a new book with a different column order.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';

const [playwrightModule, frozenHtmlPath, frozenCssPath] = process.argv.slice(2);
if (!frozenCssPath) throw Error('Usage: node test-reader-table-wrapping.mjs PLAYWRIGHT_MODULE FROZEN_HTML BOOK_CSS');
const {chromium} = createRequire(import.meta.url)(resolve(playwrightModule));
const toolkit = resolve(import.meta.dirname, '..');
const future = `<!doctype html><html lang="en"><head>
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/reader.css"><link rel="stylesheet" href="reader.css">
</head><body><main id="main-content"><section class="chapter"><h2>Observing a transit</h2>
<p id="outside">https://example.org/${'unbroken'.repeat(18)}</p>
<div class="table-scroll"><table><tr><th><p>Observation</p></th><th><p>GMT</p></th><th><p>Reading</p></th></tr>
<tr><td><p>A thin cloud crossed the telescope shortly before the star disappeared behind the moon.</p></td>
<td><p>21:47:06</p></td><td><p>The observer repeated the measurement using a second clock and recorded both values.</p></td></tr></table></div>
<div class="table-scroll reader-compact-table"><table><tr><th><p>ID</p></th><th><p>Note</p></th></tr>
<tr><td><p>${'opaque'.repeat(25)}</p></td><td><p>Keep the full identifier in the observation record.</p></td></tr></table></div>
</section></main></body></html>`;
const files = new Map([
  ['/reader.css', resolve(toolkit,'assets/reader/reader.css')],
  ['/frozen/reader.css', frozenCssPath],
  ['/future/reader.css', resolve(toolkit,'assets/reader/flowable-reader.css')],
]);
for (const font of ['source-serif-4-latin-variable.woff2', 'source-serif-4-latin-variable-italic.woff2']) {
  files.set('/assets/fonts/'+font, resolve(toolkit,'assets/design-system/fonts',font));
}
const documents = new Map([['/frozen/', await readFile(frozenHtmlPath, 'utf8')], ['/future/', future]]);
const browser = await chromium.launch({executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH});
try {
  const page = await browser.newPage({javaScriptEnabled:false});
  await page.route('**/*', async route => {
    const path = new URL(route.request().url()).pathname;
    if (documents.has(path)) return route.fulfill({contentType:'text/html', body:documents.get(path)});
    if (files.has(path)) return route.fulfill({path:files.get(path)});
    return route.abort();
  });

  for (const [path, tokens] of [['/frozen/', ['REQUEST','UTC','09:19','09:31']], ['/future/', ['GMT','21:47:06']]]) {
    for (const width of [320,390,768,1440]) {
      await page.setViewportSize({width,height:900});
      await page.goto('http://reader.test'+path);
      await page.evaluate(() => document.fonts.ready);
      const result = await page.evaluate(tokens => {
        const cells = [...document.querySelectorAll('.table-scroll :is(th,td) p')];
        const rows = (element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          return new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size;
        };
        const found = cells.filter(cell => tokens.includes(cell.textContent));
        const compact = document.querySelector('.reader-compact-table');
        const outside = document.querySelector('#outside');
        return {
          found:found.map(cell => cell.textContent),
          split:found.filter(cell => rows(cell) !== 1).map(cell => cell.textContent),
          wrappedProse:cells.some(cell => cell.textContent.length > 70 && cell.textContent.includes(' ') && rows(cell) > 1),
          localScroll:found.some(cell => {const box = cell.closest('.table-scroll'); return box.scrollWidth > box.clientWidth;}),
          pageOverflow:document.documentElement.scrollWidth > innerWidth,
          compactFits:!compact || compact.scrollWidth <= compact.clientWidth+1,
          outsideFits:!outside || outside.scrollWidth <= outside.clientWidth+1
        };
      }, tokens);
      const label = path+' at '+width+'px';
      assert.deepEqual([...new Set(result.found)].sort(), [...tokens].sort(), label+' missing cells');
      assert.deepEqual(result.split, [], label+' split a short cell');
      assert.ok(result.wrappedProse, label+' lost prose wrapping');
      assert.equal(result.pageOverflow, false, label+' expanded the page');
      assert.ok(result.compactFits && result.outsideFits, label+' broke fixed-column or URL wrapping');
      if (width <= 390) assert.ok(result.localScroll, label+' lost local table scrolling');
    }
  }
  console.log('Frozen and future reader table wrapping passed at 320, 390, 768 and 1440 px.');
} finally {
  await browser.close();
}
