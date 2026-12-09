// scripts/audit.mjs: automatic checks of the BUILT site: SEO, structure, images, accessibility,
// structured data, security (OWASP Top 10 items that apply to a static site) and weight.
//
//   npm run audit                 normal check (FAIL = must fix, WARN = look at it)
//   npm run audit -- --release    also FAIL on leftovers of the template (demo name, example.com, ...)
//
// Needs only Node. It builds the site into a temporary folder first, so it never touches your files.
// This script finds the mistakes a machine can find. It does not replace the manual steps in
// .claude/skills/seo-max-audit (Search Console, Google Business Profile, a real phone test).

import { readFileSync, readdirSync, existsSync, statSync, mkdtempSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

// fileURLToPath, not .pathname: on Windows .pathname gives "/C:/...", which is not a usable path.
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const RELEASE = process.argv.includes('--release');
const site = JSON.parse(readFileSync(join(ROOT, 'data/site.json'), 'utf8'));

const out = mkdtempSync(join(tmpdir(), 'audit-'));
const built = spawnSync(process.execPath, ['build.mjs'], { cwd: ROOT, env: { ...process.env, OUT_DIR: out }, encoding: 'utf8' });
if (built.status !== 0) { console.error(built.stderr); process.exit(1); }

const results = [];
const add = (level, area, check, detail = '') => results.push({ level, area, check, detail });
const ok = (area, check) => add('OK', area, check);
const warn = (area, check, detail) => add('WARN', area, check, detail);
const fail = (area, check, detail) => add('FAIL', area, check, detail);
function expect(condition, area, check, detail, level = 'FAIL') { condition ? ok(area, check) : add(level, area, check, detail); }

// A file is served from the build folder (generated files) or from the repo (css, js, assets).
const basePath = new URL(site.website.url).pathname;   // the 404 page uses full paths like /my-site/assets/...
const resolveFile = rel => {
  rel = (rel.startsWith(basePath) ? rel.slice(basePath.length) : rel).replace(/^\//, '');
  return [join(out, rel), join(ROOT, rel)].find(p => existsSync(p) && statSync(p).isFile());
};
const pages = readdirSync(out).filter(f => f.endsWith('.html'));
const text = f => readFileSync(join(out, f), 'utf8');
const attr = (tag, name) => { const m = new RegExp('\\s' + name + '="([^"]*)"').exec(tag); return m ? m[1] : null; };
const decode = s => s.replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
const plain = html => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------- per page
const titles = new Map(), descriptions = new Map();
for (const file of pages) {
  const html = text(file);
  const is404 = file === '404.html';
  const A = file;   // area label = file name
  const head = html.split('</head>')[0];

  // HEAD
  expect(/<html lang="el"/.test(html), A, 'html lang="el"', 'missing lang attribute');
  expect(html.indexOf('charset') > -1 && html.indexOf('charset') < 1024, A, 'charset in the first 1024 bytes', 'charset is missing or too late');
  expect(/<meta name="viewport" content="width=device-width, initial-scale=1/.test(head), A, 'viewport meta', 'viewport meta is missing');
  const title = (/<title>(.*?)<\/title>/s.exec(head) || [])[1] || '';
  expect(title.length >= 15 && title.length <= 62, A, 'title length 15-62 (' + title.length + ')', '"' + title + '"', 'WARN');
  if (titles.has(title)) fail(A, 'title is unique', 'same title as ' + titles.get(title)); else titles.set(title, file);
  if (!is404) {
    const d = (/<meta name="description" content="(.*?)">/.exec(head) || [])[1] || '';
    expect(d.length >= 70 && d.length <= 165, A, 'description length 70-165 (' + d.length + ')', '"' + d + '"', 'WARN');
    if (descriptions.has(d)) fail(A, 'description is unique', 'same as ' + descriptions.get(d)); else descriptions.set(d, file);
    const canonical = (/<link rel="canonical" href="(.*?)"/.exec(head) || [])[1];
    const expected = site.website.url + (file === 'index.html' ? '' : file);
    expect(canonical === expected, A, 'canonical = page address', 'canonical is ' + canonical + ', expected ' + expected);
    for (const prop of ['og:title', 'og:description', 'og:image', 'og:url', 'og:site_name', 'og:locale', 'og:image:alt']) {
      expect(head.includes('property="' + prop + '"'), A, prop, prop + ' is missing');
    }
    expect(!/<meta name="robots"[^>]*noindex/.test(head), A, 'page can be indexed', 'unexpected noindex');
  } else {
    expect(/<meta name="robots" content="noindex"/.test(head), A, '404 page is noindex', 'the 404 page should have noindex');
  }
  expect((head.match(/<title>/g) || []).length === 1, A, 'one <title>', 'more than one <title>');

  // STRUCTURE
  const body = html.split('<body')[1] || '';
  const headings = [...body.matchAll(/<h([1-6])[\s>]/g)].map(m => Number(m[1]));
  expect(headings.filter(h => h === 1).length === 1, A, 'exactly one h1', 'found ' + headings.filter(h => h === 1).length + ' h1');
  expect(headings.every((h, i) => i === 0 || h <= headings[i - 1] + 1), A, 'heading levels do not skip', 'order: ' + headings.join(','));
  expect((body.match(/<main[\s>]/g) || []).length === 1, A, 'one <main>', 'need exactly one <main>');
  if (!is404) {
    expect(/<header[\s>]/.test(body) && /<footer[\s>]/.test(body), A, 'header and footer landmarks', 'header or footer missing');
    expect(/class="skip-link" href="#main"/.test(body), A, 'skip link to #main', 'skip link missing');
    const navs = [...body.matchAll(/<nav[^>]*>/g)].map(m => attr(m[0], 'aria-label'));
    expect(navs.every(Boolean) && new Set(navs).size === navs.length, A, 'every <nav> has a unique aria-label', 'labels: ' + navs.join(' | '));
  }
  // ARIA references
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
  const badRef = [...html.matchAll(/\saria-(?:labelledby|describedby|controls)="([^"]+)"/g)].map(m => m[1]).filter(id => !ids.has(id));
  expect(badRef.length === 0, A, 'aria references point to real ids', 'missing ids: ' + badRef.join(', '));
  expect(!/<nav[^>]*role="navigation"|<main[^>]*role="main"|<header[^>]*role="banner"|<footer[^>]*role="contentinfo"/.test(body), A, 'no redundant ARIA roles', 'role duplicates the element meaning');

  // LINKS
  for (const m of body.matchAll(/<a\s[^>]*>/g)) {
    const tag = m[0]; const href = decode(attr(tag, 'href') || '');
    if (href === '' || href === '#' || /^javascript:/i.test(href)) fail(A, 'no empty / # / javascript: links', tag.slice(0, 80));
    if (attr(tag, 'target') === '_blank' && !/noopener/.test(attr(tag, 'rel') || '')) fail(A, 'target=_blank has rel=noopener', tag.slice(0, 80));
    if (/^http:\/\//i.test(href)) fail(A, 'no http:// links (mixed content)', href);
    if (!/^(https?:|tel:|mailto:|#)/.test(href) && href !== '') {
      let target = href.split('#')[0].split('?')[0];
      if (target === basePath) target = 'index.html';
      if (target !== '' && !resolveFile(target) && !pages.includes(target)) fail(A, 'internal link exists', href);
    }
  }
  const anchors = [...body.matchAll(/<a\s[^>]*>([\s\S]*?)<\/a>/g)];
  expect(anchors.every(m => plain(m[1]) !== '' || /aria-label=/.test(m[0]) || /class="visually-hidden"/.test(m[1])), A, 'every link has a name', 'a link without text or aria-label');

  // IMAGES
  for (const m of body.matchAll(/<img\s[^>]*>/g)) {
    const tag = m[0]; const src = attr(tag, 'src') || '';
    const label = src.split('/').pop();
    if (attr(tag, 'alt') === null) fail(A, 'img has alt', label);
    if (!attr(tag, 'width') || !attr(tag, 'height')) fail(A, 'img has width and height', label);
    if (/^https?:\/\//.test(src)) fail(A, 'img is self-hosted', src);
    const f = resolveFile(src);
    if (!f && !/^data:/.test(src)) fail(A, 'img file exists', src);
    if (f && statSync(f).size > 150 * 1024) warn(A, 'img under 150 KB', label + ' is ' + Math.round(statSync(f).size / 1024) + ' KB');
    if (/\/(IMG_|DSC|image\d|photo\d)|[A-Z ]/.test(label)) warn(A, 'img file name is descriptive, lowercase, no spaces', label);
    const alt = attr(tag, 'alt');
    if (alt && (alt.length > 125 || /^(εικόνα|image|photo|φωτογραφία)\b/i.test(alt))) warn(A, 'alt is specific and under 125 characters', alt.slice(0, 60));
  }

  // SECURITY: OWASP A03 (injection), A05 (misconfiguration), A06/A08 (third-party code)
  const csp = (/Content-Security-Policy" content="(.*?)"/.exec(head) || [])[1] || '';
  expect(csp !== '', A, 'Content-Security-Policy present', 'no CSP meta tag');
  expect(!/unsafe-inline|unsafe-eval|\*|(?:script|default)-src[^;]*https?:/.test(csp), A, 'CSP has no unsafe-inline / unsafe-eval / wildcard / external script', 'CSP: ' + csp);
  expect(/object-src 'none'/.test(csp) && /base-uri 'self'/.test(csp), A, "CSP: object-src 'none' and base-uri 'self'", 'CSP is missing these');
  // Only the booking page may send data anywhere, and only to the booking API.
  const connectSrc = ((/connect-src ([^;]*)/.exec(csp) || [])[1] || '').trim();
  const allowedConnect = file === 'book.html' ? (site.bookingApi || {}).url : "'none'";
  expect(connectSrc === allowedConnect, A, 'CSP connect-src is ' + allowedConnect, 'connect-src is "' + connectSrc + '"');
  expect(/form-action 'none'/.test(csp), A, "CSP: form-action 'none'", 'a form could be sent somewhere by the browser');
  expect(!/<script(?![^>]*(?:src=|type="application\/ld\+json"))[^>]*>/.test(html), A, 'no inline scripts', 'inline <script> found');
  expect(!/\son[a-z]+="/.test(body.replace(/"[^"]*"/g, m => m.replace(/\son[a-z]+=/g, ''))), A, 'no inline event handlers (onclick=...)', 'inline on...= attribute found');
  expect(!/\sstyle="/.test(html), A, 'no inline style attributes (CSP style-src self)', 'style="..." found');
  expect(!/<(?:script|link|iframe|img|video|source)\b[^>]*\s(?:src|href|srcset)="https?:\/\//.test(html.replace(/<link rel="canonical"[^>]*>|<meta[^>]*>/g, '')), A, 'no third-party scripts, styles, frames or images', 'external resource found');
  expect(!/<form[\s>]/.test(html), A, 'no <form> (nothing to attack)', 'a form exists: check action https, CSRF/spam protection and the privacy page', 'WARN');
}

// ---------------------------------------------------------------- structured data
{
  const html = text('index.html');
  const block = (html.split('<script type="application/ld+json">')[1] || '').split('</script>')[0];
  let graph = null;
  try { graph = JSON.parse(block)['@graph']; ok('JSON-LD', 'parses as JSON'); } catch (e) { fail('JSON-LD', 'parses as JSON', e.message); }
  const biz = graph && graph.find(n => n['@type'] === 'HairSalon');
  expect(!!biz, 'JSON-LD', 'HairSalon present', 'no HairSalon node');
  if (biz) {
    expect(biz.telephone.replace(/\D/g, '') === (site.phoneCountryCode + site.phone).replace(/\D/g, ''), 'JSON-LD', 'telephone = data', biz.telephone);
    expect(biz.address.streetAddress === site.address.street && biz.address.postalCode === site.address.postalCode, 'JSON-LD', 'address = data', 'address differs from site.json');
    expect(!!biz.geo, 'JSON-LD', 'geo coordinates present', 'add address.geo (lat/lng from Google Maps) for local SEO', 'WARN');
    expect(!('aggregateRating' in biz) && !('review' in biz), 'JSON-LD', 'no self-written reviews/rating', 'aggregateRating on your own business is not allowed');
    expect(biz.openingHoursSpecification.length > 0, 'JSON-LD', 'opening hours present', 'no hours');
    expect(biz.sameAs.every(u => u.startsWith('https://')), 'JSON-LD', 'sameAs are https', 'bad sameAs');
  }
  const visible = plain(html + text('visit.html')).replaceAll(' ', '');
  expect(visible.includes(site.phone.replaceAll(' ', '')) && plain(text('visit.html')).includes(site.address.street), 'NAP', 'phone and address are visible text (not images)', 'phone or address not found in the text of visit.html');
}

// ---------------------------------------------------------------- crawl files, manifest, JS, CSS
{
  const robots = text('robots.txt'), sitemap = text('sitemap.xml');
  expect(!/Disallow:\s*\/\s*$/m.test(robots) && robots.includes('Sitemap: ' + site.website.url + 'sitemap.xml'), 'crawl', 'robots.txt allows crawling and lists the sitemap', robots);
  const locs = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]);
  expect(locs.length === pages.length - 1 && locs.every(u => u.startsWith(site.website.url)), 'crawl', 'sitemap lists every page except 404', locs.join(', '));
  try { const mf = JSON.parse(text('manifest.webmanifest')); expect(mf.icons.length >= 2 && mf.name && mf.start_url, 'crawl', 'manifest has name, start_url and icons', 'incomplete manifest'); } catch (e) { fail('crawl', 'manifest is valid JSON', e.message); }

  for (const f of readdirSync(join(ROOT, 'js')).filter(f => f.endsWith('.js'))) {
    const code = readFileSync(join(ROOT, 'js', f), 'utf8');
    const bad = ['eval(', 'new Function', 'document.write', 'innerHTML', 'outerHTML', 'insertAdjacentHTML'].filter(w => code.includes(w));
    expect(bad.length === 0, 'JS ' + f, 'no eval / document.write / innerHTML (XSS sinks)', 'found: ' + bad.join(', '));
    expect(!/https?:\/\/(?!www\.w3\.org)/.test(code.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')), 'JS ' + f, 'no hard-coded external addresses', 'external URL in code');
    expect(statSync(join(ROOT, 'js', f)).size < 30 * 1024, 'JS ' + f, 'script under 30 KB', 'large script', 'WARN');
  }
  const cssSize = statSync(join(ROOT, 'css/main.css')).size + statSync(join(out, 'css/theme.css')).size;
  expect(cssSize < 80 * 1024, 'CSS', 'css under 80 KB (' + Math.round(cssSize / 1024) + ' KB)', 'large CSS', 'WARN');
  if (site.hero.video) expect(statSync(join(ROOT, site.hero.video)).size < 1.5 * 1024 * 1024, 'media', 'hero video under 1.5 MB', 'video too heavy', 'WARN');
  expect(site.hero.poster.webp && statSync(join(ROOT, site.hero.poster.webp)).size < 150 * 1024, 'media', 'hero poster (LCP image) under 150 KB', 'poster too heavy: this is the LCP image', 'WARN');
}

// ---------------------------------------------------------------- repo hygiene (A05, A06, A08)
{
  const wf = existsSync(join(ROOT, '.github/workflows/deploy.yml')) ? readFileSync(join(ROOT, '.github/workflows/deploy.yml'), 'utf8') : '';
  const uses = [...wf.matchAll(/uses:\s*([^\s#]+)/g)].map(m => m[1]);
  expect(uses.length > 0 && uses.every(u => /@(v\d+|[0-9a-f]{40})$/.test(u)), 'repo', 'workflow actions are pinned to a version', 'unpinned: ' + uses.filter(u => !/@(v\d+|[0-9a-f]{40})$/.test(u)).join(', '));
  expect(/permissions:/.test(wf), 'repo', 'workflow sets explicit permissions (least privilege)', 'no permissions block');
  expect(existsSync(join(ROOT, '.github/dependabot.yml')), 'repo', 'Dependabot is configured', 'add .github/dependabot.yml');
  expect(/^\.env/m.test(readFileSync(join(ROOT, '.gitignore'), 'utf8')), 'repo', '.env is git-ignored', '.gitignore does not list .env');
  const tracked = spawnSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' });
  if (tracked.status === 0) {
    const secrets = [];
    for (const f of tracked.stdout.split('\n').filter(f => f && !/\.(woff2|jpg|png|webp|ico|mp4|svg)$/.test(f) && existsSync(join(ROOT, f)))) {
      if (f.startsWith('.claude/') || f.startsWith('tests/') || f === 'scripts/audit.mjs') continue;   // these talk about secrets in words
      const t = readFileSync(join(ROOT, f), 'utf8');
      if (/(api[_-]?key|secret|token|password)\s*[:=]\s*["'][A-Za-z0-9_\-]{12,}["']|sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY/i.test(t)) secrets.push(f);
    }
    expect(secrets.length === 0, 'repo', 'no secrets in tracked files', 'looks like a secret in: ' + secrets.join(', '));
  } else warn('repo', 'secret scan', 'not a git repository: not checked');
}

// ---------------------------------------------------------------- leftovers of the template
{
  const all = pages.map(text).join(' ');
  const leftovers = [
    [/Demo Barber Shop|Demo Barber/.test(all), 'the demo name "Demo Barber Shop"'],
    [/example\.(com|github\.io)/.test(all), 'example.com / example.github.io addresses'],
    [/210 0000000/.test(all), 'the demo phone number'],
    [site.gallery.some(g => /Παράδειγμα/.test(g.alt)), 'placeholder gallery images (alt starts with "Παράδειγμα")'],
    [/Οδός Παράδειγμα/.test(all), 'the demo street'],
  ].filter(([found]) => found).map(([, what]) => what);
  if (RELEASE) expect(leftovers.length === 0, 'release', 'no leftovers of the template', leftovers.join('; '));
  else if (leftovers.length > 0) warn('release', 'template leftovers (a FAIL with --release)', leftovers.join('; '));

  // http://localhost is for testing on your own computer. On the live site every visitor's
  // browser would call their own computer, so it fails in release mode and in the GitHub
  // Action that deploys (GITHUB_ACTIONS is set there), and is only a warning locally.
  const localApi = /^http:/.test((site.bookingApi || {}).url || '');
  const strict = RELEASE || process.env.GITHUB_ACTIONS === 'true';
  if (localApi) add(strict ? 'FAIL' : 'WARN', 'release', 'bookingApi.url is not a local test address', site.bookingApi.url + ': change it to the https address of the API before publishing');
}

// ---------------------------------------------------------------- report
const order = { FAIL: 0, WARN: 1, OK: 2 };
results.sort((x, y) => order[x.level] - order[y.level]);
const failures = results.filter(r => r.level === 'FAIL'), warnings = results.filter(r => r.level === 'WARN'), passed = results.filter(r => r.level === 'OK');
for (const r of [...failures, ...warnings]) console.log('[' + r.level + '] ' + r.area + ' | ' + r.check + (r.detail ? ' | ' + r.detail : ''));
console.log('\n' + passed.length + ' OK, ' + warnings.length + ' WARN, ' + failures.length + ' FAIL' + (RELEASE ? ' (release mode)' : ''));
process.exit(failures.length > 0 ? 1 : 0);
