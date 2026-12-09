// Tests for build.mjs: it runs the real build into a temporary folder and checks the result.
// Run all tests with:  npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';

// fileURLToPath, not .pathname: on Windows .pathname gives "/C:/...", which is not a usable path.
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const realData = JSON.parse(readFileSync(join(ROOT, 'data/site.json'), 'utf8'));
const PAGES = ['index.html', 'prices.html', 'work.html', 'visit.html', 'privacy.html', '404.html'];

// Runs "node build.mjs" with a data file and a pretend "today".
// Returns { ok, output, read(file), files }. The build runs as a separate process, like "npm run build".
function build(data, today = '2026-12-20') {
  const dir = mkdtempSync(join(tmpdir(), 'template-build-'));
  const dataFile = join(dir, 'site.json');
  writeFileSync(dataFile, JSON.stringify(data));
  const out = join(dir, 'out');
  const result = spawnSync(process.execPath, ['build.mjs'], {
    cwd: ROOT,
    env: { ...process.env, SITE_DATA: dataFile, BUILD_TODAY: today, OUT_DIR: out },
    encoding: 'utf8',
  });
  let files = [];
  try { files = readdirSync(out); } catch { /* nothing was written */ }
  return {
    ok: result.status === 0,
    output: result.stdout + result.stderr,
    files,
    read: file => readFileSync(join(out, file), 'utf8'),
  };
}

// The same data with example holidays (the real site.json has none).
function withHolidays(closures) {
  return { ...realData, closures };
}
const EXAMPLE_HOLIDAYS = [
  { from: '2026-12-01', to: '2026-12-02', note: 'Already over' },
  { from: '2026-12-24', to: '2026-12-26', note: 'Χριστούγεννα' },
  { from: '31/12/2026', to: '31/12/2026', note: 'Παραμονή Πρωτοχρονιάς', hours: ['09:00-14:00'] },
  { from: '2027-03-01', to: '2027-03-01', note: 'Far away' },
];

// Reads the JSON-LD block of index.html as an object.
function jsonLd(html) {
  const text = html.split('<script type="application/ld+json">')[1].split('</script>')[0];
  const graph = JSON.parse(text)['@graph'];
  return graph.find(node => node['@type'] === 'HairSalon');
}

test('the real data builds every page, with no placeholders left', () => {
  const result = build(realData);
  assert.ok(result.ok, result.output);
  for (const file of [...PAGES, 'sitemap.xml', 'robots.txt']) {
    assert.ok(result.files.includes(file), file + ' was not built');
    assert.doesNotMatch(result.read(file), /\{\{|\}\}/, file + ' still has a {{placeholder}}');
  }
  assert.doesNotMatch(result.read('index.html'), /data-notice/, 'no holidays, so no notice strip');
  assert.ok(jsonLd(result.read('index.html')).openingHoursSpecification.length > 0);
});

test('meta descriptions show the same hours as the table on visit.html', () => {
  const result = build(realData);
  const visit = result.read('visit.html');
  const tableRanges = new Set();
  for (const m of visit.matchAll(/<th scope="row">.*?<\/th><td>(.*?)<\/td>/g)) {
    for (const range of m[1].split(', ')) if (range !== 'Κλειστά') tableRanges.add(range);
  }
  assert.ok(tableRanges.size > 0);
  for (const file of PAGES) {
    const html = result.read(file);
    for (const m of html.matchAll(/<meta (?:name="description"|property="og:description") content="(.*?)">/g)) {
      for (const range of m[1].match(/\d\d:\d\d–\d\d:\d\d/g) || []) {
        assert.ok(tableRanges.has(range), file + ': "' + range + '" in the meta is not in the hours table');
      }
    }
  }
});

test('sitemap and robots use the website address and leave out the 404 page', () => {
  const result = build(realData);
  const sitemap = result.read('sitemap.xml');
  assert.match(sitemap, new RegExp('<loc>' + realData.website.url + '</loc>'));
  assert.match(sitemap, /prices\.html/);
  assert.doesNotMatch(sitemap, /404/);
  assert.match(result.read('robots.txt'), new RegExp('Sitemap: ' + realData.website.url + 'sitemap.xml'));
});

test('holidays: notice strip, JSON-LD and the data for "Ανοιχτά / Κλειστά"', () => {
  const result = build(withHolidays(EXAMPLE_HOLIDAYS), '2026-12-20');
  assert.ok(result.ok, result.output);
  const index = result.read('index.html');

  // The notice is on every page, with Christmas and New Year's Eve...
  for (const file of ['index.html', 'prices.html', 'work.html', 'visit.html', 'privacy.html']) {
    assert.match(result.read(file), /data-notice/, file + ' has no notice strip');
  }
  assert.match(index, /<strong>Κλειστά<\/strong> 24–26 Δεκεμβρίου \(Χριστούγεννα\)/);
  assert.match(index, /<strong>Πέμπτη 31 Δεκεμβρίου<\/strong> ανοιχτά 09:00–14:00 \(Παραμονή Πρωτοχρονιάς\)/);
  // ...but not the holiday that is over, nor the one that is more than 3 weeks away.
  assert.doesNotMatch(index, /Already over/);
  assert.doesNotMatch(index, /Far away/);

  // Google gets every upcoming holiday (the far one too), but not the one that is over.
  const special = jsonLd(index).specialOpeningHoursSpecification;
  assert.deepEqual(special.map(s => s.validFrom), ['2026-12-24', '2026-12-31', '2027-03-01']);
  assert.equal(special[0].opens, '00:00');   // closed all day
  assert.equal(special[1].closes, '14:00');

  // The browser gets the holidays for the "Ανοιχτά / Κλειστά" line.
  const attr = index.match(/data-open-status="(.*?)"/)[1].replaceAll('&quot;', '"');
  assert.equal(JSON.parse(attr).closures.length, 3);
});

test('a holiday that ends before it starts stops the build, and nothing is written', () => {
  const result = build(withHolidays([{ from: '2026-12-26', to: '2026-12-24', note: 'Backwards' }]));
  assert.equal(result.ok, false);
  assert.match(result.output, /ends \(2026-12-24\) before it starts/);
  assert.deepEqual(result.files, []);
});

test('a broken data file stops the build with a clear message', () => {
  const result = build({ ...realData, hours: { ...realData.hours, Tue: ['9-14'] } });
  assert.equal(result.ok, false);
  assert.match(result.output, /hours\.Tue/);
  assert.deepEqual(result.files, []);
});

test('holidays from a Google Sheet (CSV) are added; a missing sheet stops the build', async () => {
  // A tiny local web server that plays the part of Google Sheets.
  const csv = 'Από,Έως,Σημείωση,Ώρες\n24/12/2026,26/12/2026,"Χριστούγεννα, με την οικογένεια",\n';
  const server = http.createServer((req, res) => {
    if (req.url === '/holidays.csv') { res.end(csv); } else { res.statusCode = 404; res.end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    // spawnSync would block this process (and the server in it), so run the build asynchronously.
    const runBuild = sheetUrl => new Promise(resolve => {
      const dir = mkdtempSync(join(tmpdir(), 'template-sheet-'));
      const dataFile = join(dir, 'site.json');
      writeFileSync(dataFile, JSON.stringify({ ...realData, closures: [], closuresSheetCsv: sheetUrl }));
      // The real schema only allows docs.google.com sheets; this test uses a local server instead.
      const schema = JSON.parse(readFileSync(join(ROOT, 'data/site.schema.json'), 'utf8'));
      delete schema.properties.closuresSheetCsv.pattern;
      const schemaFile = join(dir, 'schema.json');
      writeFileSync(schemaFile, JSON.stringify(schema));
      import('node:child_process').then(({ execFile }) => {
        execFile(process.execPath, ['build.mjs'], {
          cwd: ROOT, env: { ...process.env, SITE_DATA: dataFile, SITE_SCHEMA: schemaFile, BUILD_TODAY: '2026-12-20', OUT_DIR: join(dir, 'out') },
        }, (error, stdout, stderr) => resolve({ ok: !error, output: stdout + stderr, dir }));
      });
    });

    const good = await runBuild(base + '/holidays.csv');
    assert.ok(good.ok, good.output);
    const index = readFileSync(join(good.dir, 'out', 'index.html'), 'utf8');
    assert.match(index, /<strong>Κλειστά<\/strong> 24–26 Δεκεμβρίου \(Χριστούγεννα, με την οικογένεια\)/);

    const missing = await runBuild(base + '/does-not-exist.csv');
    assert.equal(missing.ok, false);
    assert.match(missing.output, /holidays sheet could not be downloaded/);
  } finally {
    server.close();
  }
});


// ---------------------------------------------------------------------------
// Template tests: schema, escaping, theme, images, optional parts.
// ---------------------------------------------------------------------------

test('missing or unknown fields stop the build with the field name', () => {
  const noPhone = { ...realData }; delete noPhone.phone;
  let result = build(noPhone);
  assert.equal(result.ok, false);
  assert.match(result.output, /phone: is missing/);
  assert.deepEqual(result.files, []);

  result = build({ ...realData, brnad: { name: 'typo' } });
  assert.equal(result.ok, false);
  assert.match(result.output, /brnad: is not a known field/);
});

test('links must be https: a javascript: link is refused', () => {
  const result = build({ ...realData, links: { ...realData.links, booking: 'javascript:alert(1)' } });
  assert.equal(result.ok, false);
  assert.match(result.output, /links\.booking/);
});

test('text from the data is escaped in the HTML and in the structured data (XSS)', () => {
  const evil = '</script><b onerror=x> "q" & \'a\'';
  const data = {
    ...realData,
    brand: { ...realData.brand, name: evil, tagline: evil },
    copy: { ...realData.copy, workIntro: [evil + ' (intro)'], bandLead: evil + ' band lead' },
    gallery: realData.gallery.map((g, i) => (i === 0 ? { ...g, caption: evil, alt: evil + ' alt text here' } : g)),
  };
  const result = build(data);
  assert.ok(result.ok, result.output);
  for (const file of PAGES) {
    const html = result.read(file);
    assert.doesNotMatch(html, /<b onerror/, file + ': injected tag found');
    // With the quoted attribute values taken out, no tag may have an onerror attribute of its own.
    assert.doesNotMatch(html.replace(/"[^"]*"/g, '""'), /<[^>]*\sonerror=/, file + ': injected attribute found');
  }
  // The structured data is still valid JSON and keeps the exact text; "<" never appears inside it.
  const index = result.read('index.html');
  const block = index.split('<script type="application/ld+json">')[1].split('</script>')[0];
  assert.doesNotMatch(block, /</);
  assert.equal(jsonLd(index).name, evil);
  // Exactly one closing script per script tag: the injected </script> did not end the block early.
  assert.equal((index.match(/<\/script>/g) || []).length, (index.match(/<script/g) || []).length);
});

test('a theme with unreadable colours stops the build', () => {
  const theme = JSON.parse(readFileSync(join(ROOT, 'data/theme.json'), 'utf8'));
  theme.colors.accentContrast = theme.colors.accent;   // text the same colour as the button
  const dir = mkdtempSync(join(tmpdir(), 'template-theme-'));
  const themeFile = join(dir, 'theme.json');
  writeFileSync(themeFile, JSON.stringify(theme));
  const result = spawnSync(process.execPath, ['build.mjs'], {
    cwd: ROOT, env: { ...process.env, SITE_THEME: themeFile, BUILD_TODAY: '2026-12-20', OUT_DIR: join(dir, 'out') }, encoding: 'utf8',
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /accentContrast on accent/);
});

test('every font preset builds and the fonts it names exist', () => {
  for (const preset of ['editorial', 'heritage', 'street']) {
    const theme = JSON.parse(readFileSync(join(ROOT, 'data/theme.json'), 'utf8'));
    theme.fontPreset = preset;
    const dir = mkdtempSync(join(tmpdir(), 'template-font-'));
    const themeFile = join(dir, 'theme.json');
    writeFileSync(themeFile, JSON.stringify(theme));
    const result = spawnSync(process.execPath, ['build.mjs'], {
      cwd: ROOT, env: { ...process.env, SITE_THEME: themeFile, BUILD_TODAY: '2026-12-20', OUT_DIR: join(dir, 'out') }, encoding: 'utf8',
    });
    assert.equal(result.status, 0, preset + ': ' + result.stderr);
    const css = readFileSync(join(dir, 'out', 'css', 'theme.css'), 'utf8');
    for (const m of css.matchAll(/url\("\.\.\/(assets\/fonts\/[^"]+)"\)/g)) {
      assert.ok(readdirSync(join(ROOT, 'assets/fonts')).includes(m[1].split('/').pop()), preset + ': missing font ' + m[1]);
    }
  }
});

test('a missing gallery image stops the build; optional parts can be left out', () => {
  let result = build({ ...realData, gallery: realData.gallery.map((g, i) => (i === 1 ? { ...g, file: 'assets/gallery/nope.jpg' } : g)) });
  assert.equal(result.ok, false);
  assert.match(result.output, /gallery\[1\]\.file/);

  // No TikTok, no video, no rating: nothing broken is left behind.
  result = build({ ...realData, links: { ...realData.links, tiktok: '' } });
  assert.ok(result.ok, result.output);
  assert.doesNotMatch(result.read('index.html'), /tiktok\.com/i);
  assert.doesNotMatch(result.read('index.html'), /<video/);
  assert.doesNotMatch(result.read('index.html'), /class="rating/);   // rating.show is false in the demo data
  assert.match(build({ ...realData, rating: { ...realData.rating, show: true } }).read('index.html'), /class="rating/);
});

test('images get their real width and height from the files', () => {
  const result = build(realData);
  const work = result.read('work.html');
  assert.match(work, /src="assets\/gallery\/cut-01\.jpg" width="477" height="232"/);
});

// ---------------------------------------------------------------------------
// Own booking page (bookingApi)
// ---------------------------------------------------------------------------

const API = 'https://api.example.com';
function withBookingApi(url = API, shopSlug = 'demo-barber') {
  return { ...realData, bookingApi: { url, shopSlug } };
}
const OTHER_PAGES = PAGES;   // every page except book.html

test('without bookingApi there is no book.html and the buttons open links.booking in a new tab', () => {
  const result = build(realData);
  assert.ok(result.ok, result.output);
  assert.ok(!result.files.includes('book.html'), 'book.html must not exist without bookingApi.url');
  assert.doesNotMatch(result.read('sitemap.xml'), /book\.html/);
  const index = result.read('index.html');
  assert.ok(index.includes('href="' + realData.links.booking + '" target="_blank" rel="noopener"'));
  assert.doesNotMatch(index, /href="book\.html"/);
  assert.match(result.read('privacy.html'), /Δεν υπάρχουν φόρμες/);
});

test('an empty bookingApi.url changes nothing', () => {
  const result = build(withBookingApi('', ''));
  assert.ok(result.ok, result.output);
  assert.ok(!result.files.includes('book.html'));
});

test('with bookingApi: book.html is built and every button goes there in the same tab', () => {
  const result = build(withBookingApi());
  assert.ok(result.ok, result.output);
  assert.ok(result.files.includes('book.html'));
  assert.doesNotMatch(result.read('book.html'), /\{\{|\}\}/);
  for (const file of OTHER_PAGES) {
    const html = result.read(file);
    assert.doesNotMatch(html, new RegExp(realData.links.booking.replaceAll('.', '\\.')), file + ' still links to links.booking');
    for (const m of html.matchAll(/<a [^>]*href="[^"]*book\.html"[^>]*>/g)) {
      assert.doesNotMatch(m[0], /target="_blank"/, file + ': the booking page opens in the same tab');
    }
  }
  assert.match(result.read('index.html'), /href="book\.html"/);
  assert.match(result.read('404.html'), new RegExp('href="' + new URL(realData.website.url).pathname + 'book\\.html"'));
  assert.match(result.read('sitemap.xml'), /book\.html/);
  assert.equal(jsonLd(result.read('index.html')).potentialAction.target, realData.website.url + 'book.html');
});

test('with bookingApi: only book.html may connect, and only to the API address', () => {
  const result = build(withBookingApi());
  const book = result.read('book.html');
  assert.match(book, new RegExp("connect-src " + API.replaceAll('.', '\\.') + ";"));
  assert.match(book, /form-action 'none'/);
  assert.match(book, new RegExp('data-api="' + API.replaceAll('.', '\\.') + '" data-shop="demo-barber"'));
  assert.match(book, /<script src="js\/book\.js\?v=[0-9a-f]{8}" defer><\/script>/);
  for (const file of OTHER_PAGES) {
    assert.match(result.read(file), /connect-src 'none'/, file + ' must not be able to connect anywhere');
  }
});

test('with bookingApi: the privacy page says what the form collects', () => {
  const privacy = build(withBookingApi()).read('privacy.html');
  assert.match(privacy, /φόρμα κράτησης/);
  assert.match(privacy, /αποθηκεύονται στο σύστημα κρατήσεων του καταστήματος/);
  assert.doesNotMatch(privacy, /Δεν υπάρχουν φόρμες/);
  assert.doesNotMatch(privacy, /(χωρίς|δεν έχει|δεν υπάρχουν) φόρμες/i, 'no claim anywhere, meta tags included, that there is no form');
  assert.doesNotMatch(privacy, new RegExp(realData.links.bookingName));
});

test('a bookingApi address must be a bare https origin (http only for localhost) with a shop id', () => {
  for (const bad of ['http://api.example.com', 'https://api.example.com/', 'https://api.example.com/v1', 'javascript:alert(1)']) {
    const result = build(withBookingApi(bad));
    assert.equal(result.ok, false, bad + ' should be refused');
    assert.match(result.output, /bookingApi\.url/);
    assert.deepEqual(result.files, []);
  }
  assert.ok(build(withBookingApi('http://localhost:8080')).ok, 'local testing needs http://localhost');

  const noShop = build(withBookingApi(API, ''));
  assert.equal(noShop.ok, false);
  assert.match(noShop.output, /bookingApi\.shopSlug is empty/);

  const badShop = build(withBookingApi(API, 'Demo Barber"><script>'));
  assert.equal(badShop.ok, false);
  assert.match(badShop.output, /bookingApi\.shopSlug/);
});
