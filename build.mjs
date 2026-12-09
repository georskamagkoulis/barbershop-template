// build.mjs: builds the finished website pages.
//
// It reads data/site.json (facts and texts) and data/theme.json (colours and fonts), checks them
// against data/*.schema.json, fills every {{placeholder}} in src/*.html (and src/robots.txt)
// with a value, and writes the finished files to the repo root. The GitHub Action
// (.github/workflows/deploy.yml) runs this and publishes the result on GitHub Pages.
//
// Run it with:  npm run build   (from the repo folder)
// It only uses Node's built-in modules, so there is nothing to install.
//
// Three optional settings, used by the tests (you normally don't need them):
//   SITE_DATA=other.json   read this data file instead of data/site.json
//   BUILD_TODAY=2026-12-20 pretend today is this date (decides which holidays are shown)
//   OUT_DIR=some/folder    write the finished files there instead of the repo root

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  DAYS, escapeHtml, formatInterval, checkInterval, normalizeDate, addDays, athensToday,
  formatDateRange, parseCsv, closuresFromSheetRows, safeJsonForScript, contrastRatio, hexToRgb, imageSize,
} from './build-helpers.mjs';
import { validate } from './validate.mjs';
import { FONT_PRESETS, fontFaceCss } from './fonts.mjs';

const DATA_FILE = process.env.SITE_DATA || 'data/site.json';
const THEME_FILE = process.env.SITE_THEME || 'data/theme.json';
const SCHEMA_FILE = process.env.SITE_SCHEMA || 'data/site.schema.json';   // tests only
const TODAY = process.env.BUILD_TODAY || athensToday();
const OUT_DIR = (process.env.OUT_DIR || '.') + '/';
const NOTICE_DAYS_BEFORE = 21;   // a holiday notice appears this many days before it starts

// Stops the build with an error message. "npm run build" then fails visibly,
// and in the GitHub Action nothing is published, so the live site stays as it was.
function fail(message) {
  console.error('BUILD FAILED: ' + message);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Step 1: read and check the data file.
// ---------------------------------------------------------------------------
let site;
try {
  site = JSON.parse(readFileSync(DATA_FILE, 'utf8'));
} catch (error) {
  fail(DATA_FILE + ' could not be read: ' + error.message + ' (a missing comma or quote?)');
}

// The data must match data/site.schema.json (every field present, right type and size, https links).
{
  const schema = JSON.parse(readFileSync(SCHEMA_FILE, 'utf8'));
  const problems = validate(schema, site);
  if (problems.length > 0) {
    fail(DATA_FILE + ' does not match data/site.schema.json:\n  ' + problems.join('\n  '));
  }
}
if (Object.keys(site.prices).length === 0) fail(DATA_FILE + ': prices is empty (at least one service is needed)');
if (typeof site.hours !== 'object' || site.hours === null) fail(DATA_FILE + ': hours is missing');

// Every file the data points to must exist (an image that is missing stops the build, not the visitor).
function requireFile(path, what) {
  if (!existsSync(path)) fail(DATA_FILE + ': ' + what + ' "' + path + '" does not exist (put the file there, or fix the name)');
}
for (const [path, what] of [
  [site.hero.poster.jpg, 'hero.poster.jpg'], [site.hero.poster.webp, 'hero.poster.webp'],
  [site.logo.onDark, 'logo.onDark'], [site.logo.onLight, 'logo.onLight'], [site.shareImage.path, 'shareImage.path'],
  ['assets/img/favicon.ico', 'the favicon'], ['assets/img/favicon-32x32.png', 'the 32px favicon'],
  ['assets/img/favicon-16x16.png', 'the 16px favicon'], ['assets/img/apple-touch-icon.png', 'the apple-touch-icon'],
  ['assets/img/icon-192.png', 'the 192px icon'], ['assets/img/icon-512.png', 'the 512px icon'],
]) requireFile(path, what);
if (site.hero.video !== '') requireFile(site.hero.video, 'hero.video');
site.gallery.forEach((item, i) => requireFile(item.file, 'gallery[' + i + '].file'));

// The theme: colours and font pair.
let theme;
try {
  theme = JSON.parse(readFileSync(THEME_FILE, 'utf8'));
} catch (error) {
  fail(THEME_FILE + ' could not be read: ' + error.message);
}
{
  const problems = validate(JSON.parse(readFileSync('data/theme.schema.json', 'utf8')), theme);
  if (problems.length > 0) fail(THEME_FILE + ' does not match data/theme.schema.json:\n  ' + problems.join('\n  '));
}
// Readable colours (WCAG): normal text needs 4.5:1. A theme that fails stops the build.
{
  const c = theme.colors;
  const pairs = [
    ['ink on paper (body text)', c.ink, c.paper, 7],
    ['muted on paper (small text)', c.muted, c.paper, 4.5],
    ['paper on ink (dark sections)', c.paper, c.ink, 7],
    ['paper on charcoal (dark sections)', c.paper, c.charcoal, 7],
    ['inkMuted on ink (small text on dark)', c.inkMuted, c.ink, 4.5],
    ['inkMuted on charcoal (small text on dark)', c.inkMuted, c.charcoal, 4.5],
    ['accentContrast on accent (button and band text)', c.accentContrast, c.accent, 4.5],
    ['accentContrast on accentPress (pressed button)', c.accentContrast, c.accentPress, 4.5],
    ['ink on paperDeep (stripe)', c.ink, c.paperDeep, 4.5],
  ];
  const low = pairs.filter(([, a, b, min]) => contrastRatio(a, b) < min)
    .map(([name, a, b, min]) => name + ': ' + a + ' on ' + b + ' = ' + contrastRatio(a, b).toFixed(2) + ' (needs ' + min + ')');
  if (low.length > 0) fail(THEME_FILE + ': these colours are hard to read:\n  ' + low.join('\n  '));
}

// Every day must exist in "hours", and every time slot must look like "09:00-14:00".
for (const day of DAYS) {
  const intervals = site.hours[day.key];
  if (!Array.isArray(intervals)) {
    fail(DATA_FILE + ': hours.' + day.key + ' is missing (use [] for a closed day)');
  }
  for (const interval of intervals) {
    const problem = checkInterval(interval);
    if (problem) fail(DATA_FILE + ': hours.' + day.key + ': ' + problem);
  }
}

// Holidays and special hours ("closures"): from site.json, plus the Google Sheet if one is set.
let closures = (site.closures || []).map(c => ({ ...c, source: DATA_FILE }));
const sheetUrl = site.closuresSheetCsv || '';
if (sheetUrl !== '') {
  let csv;
  try {
    const response = await fetch(sheetUrl);
    if (!response.ok) throw new Error('the server answered ' + response.status);
    csv = await response.text();
  } catch (error) {
    fail('the holidays sheet could not be downloaded (' + error.message + '): ' + sheetUrl);
  }
  const fromSheet = closuresFromSheetRows(parseCsv(csv)).map(c => ({ ...c, source: 'the holidays sheet' }));
  closures = closures.concat(fromSheet);
}

// Check every closure and bring it to one shape: { from, to, note, open: [["09:00","14:00"], ...] }
closures = closures.map((c, i) => {
  const where = c.source + ', holiday ' + (i + 1) + ' ("' + (c.note || '') + '")';
  const from = normalizeDate(c.from);
  const to = normalizeDate(c.to || c.from);
  if (!from) fail(where + ': "' + c.from + '" is not a date like 2026-12-24 or 24/12/2026');
  if (!to) fail(where + ': "' + c.to + '" is not a date like 2026-12-24 or 24/12/2026');
  if (from > to) fail(where + ': it ends (' + to + ') before it starts (' + from + ')');
  const hours = c.hours || [];
  for (const interval of hours) {
    const problem = checkInterval(interval);
    if (problem) fail(where + ': ' + problem);
  }
  return { from, to, note: c.note || '', open: hours.map(h => h.split('-')) };
});

// Only holidays that have not ended yet matter. Sorted by start date.
closures = closures.filter(c => c.to >= TODAY).sort((a, b) => (a.from < b.from ? -1 : 1));

// ---------------------------------------------------------------------------
// Step 2: build the "values" table: placeholder name -> text to put in the page.
// ---------------------------------------------------------------------------
const values = {};

// 2a. Every simple value in site.json becomes a placeholder automatically.
//     For example site.rating.count becomes {{rating.count}}, and
//     site.prices.haircut.price becomes {{prices.haircut.price}}.
//     Lists (like the hours) are skipped here; they are handled further down.
function addSimpleValues(prefix, object) {
  for (const key of Object.keys(object)) {
    const name = prefix === '' ? key : prefix + '.' + key;
    const value = object[key];
    if (Array.isArray(value) || value === null) {
      continue;
    } else if (typeof value === 'object') {
      addSimpleValues(name, value); // go one level deeper
    } else {
      values[name] = escapeHtml(value);
    }
  }
}
addSimpleValues('', site);

// 2b. Phone and address values derived from the data.
const phoneDigits = site.phone.replaceAll(' ', '');
values['phone.tel'] = site.phoneCountryCode + phoneDigits;                 // +302231602268 (for tel: links)
values['phone.international'] = site.phoneCountryCode + ' ' + site.phone;  // +30 2231 602268
const a = site.address;
values['address.mapsQuery'] = encodeURIComponent(a.street + ', ' + a.postalCode + ' ' + a.city);

// Website address. It must end with "/" so we can stick page names after it.
if (!site.website.url.endsWith('/')) fail(DATA_FILE + ': website.url must end with "/"');
values['website.path'] = new URL(site.website.url).pathname;          // "/afras-chop-shop/"
values['shareImage.url'] = site.website.url + site.shareImage.path;   // full URL of the share image

// The share image: size is read from the file (it must be 1200x630 or bigger, JPEG).
{
  const size = imageSize(readFileSync(site.shareImage.path));
  if (!size) fail(site.shareImage.path + ' is not a readable JPEG/PNG/WebP image');
  if (size.width < 1200 || size.height < 630) {
    fail(site.shareImage.path + ' is ' + size.width + 'x' + size.height + ' but the share image must be at least 1200x630');
  }
  values['shareImage.width'] = String(size.width);
  values['shareImage.height'] = String(size.height);
}

// Cache busting: add a short "fingerprint" of the file's contents to the CSS/JS links,
// e.g. css/main.css?v=3f9a1c2b. When the file changes, the fingerprint changes too,
// so browsers download the new version instead of using an old cached copy.
function fingerprint(path, content = readFileSync(path)) {
  const hash = createHash('sha256').update(content).digest('hex');
  return path + '?v=' + hash.slice(0, 8);
}

// css/theme.css is generated from data/theme.json: the colours, the font pair and the
// @font-face rules. css/main.css only has the layout and falls back to the same defaults.
const preset = FONT_PRESETS[theme.fontPreset];
const c = theme.colors;
const [ir, ig, ib] = hexToRgb(c.ink);
const themeCss =
  '/* GENERATED by build.mjs from data/theme.json. Do not edit: change data/theme.json instead. */\n' +
  fontFaceCss(preset.display) + '\n' + fontFaceCss(preset.text) + '\n\n' +
  ':root {\n' +
  '  --font-display: ' + preset.displayStack + ';\n' +
  '  --display-weight: ' + preset.displayWeight + ';\n' +
  '  --display-transform: ' + preset.displayTransform + ';\n' +
  '  --paper: ' + c.paper + ';\n  --paper-deep: ' + c.paperDeep + ';\n  --surface: ' + c.surface + ';\n' +
  '  --ink: ' + c.ink + ';\n  --charcoal: ' + c.charcoal + ';\n  --muted: ' + c.muted + ';\n' +
  '  --hairline: ' + c.hairline + ';\n  --ink-muted: ' + c.inkMuted + ';\n  --ink-hairline: ' + c.inkHairline + ';\n' +
  '  --accent: ' + c.accent + ';\n  --accent-press: ' + c.accentPress + ';\n  --accent-contrast: ' + c.accentContrast + ';\n' +
  '  --hero-overlay: rgb(' + ir + ' ' + ig + ' ' + ib + ' / ' + theme.heroOverlay + ');\n' +
  '}\n';
values['theme.ink'] = c.ink;
values['asset.themeCss'] = fingerprint('css/theme.css', themeCss);
values['asset.fontPreloads'] = [...preset.display.preload, ...preset.text.preload].map(file =>
  '  <link rel="preload" href="assets/fonts/' + file + '" as="font" type="font/woff2" crossorigin>').join('\n');
values['asset.css'] = fingerprint('css/main.css');
values['asset.js'] = fingerprint('js/main.js');
values['asset.hoursJs'] = fingerprint('js/hours.js');
values['asset.bookJs'] = fingerprint('js/book.js');

// Visitor statistics with GoatCounter (no cookies). Switched off while analytics.goatcounterCode is "".
const gcCode = site.analytics.goatcounterCode;
if (gcCode === '') {
  values['analytics.meta'] = '';
  values['csp.imgSrc'] = "'self' data:";
  values['privacy.analytics'] = 'Αυτή τη στιγμή δεν μετράμε την επισκεψιμότητα του site.';
} else {
  if (!/^[a-z0-9-]+$/.test(gcCode)) {
    fail(DATA_FILE + ': analytics.goatcounterCode "' + gcCode + '" should only have small latin letters, numbers and -');
  }
  const gcHost = 'https://' + gcCode + '.goatcounter.com';
  // js/main.js finds this tag and sends the counts to the address in it.
  values['analytics.meta'] = '\n  <meta name="goatcounter" content="' + gcHost + '/count">';
  // The Content-Security-Policy must allow the counting requests (they are sent as tiny images).
  values['csp.imgSrc'] = "'self' data: " + gcHost;
  values['privacy.analytics'] =
    'Μετράμε πόσοι επισκέπτονται το site και πόσοι πατούν «Κλείσε ώρα», το τηλέφωνο ή τους χάρτες, ' +
    'με την υπηρεσία GoatCounter. Δεν χρησιμοποιεί cookies, δεν αποθηκεύει τίποτα στη συσκευή σου ' +
    'και δεν κρατά τη διεύθυνση IP σου. Βλέπουμε μόνο συνολικούς αριθμούς (π.χ. ποια σελίδα, ' +
    'από ποια χώρα, με ποιον browser), ποτέ ποιος είσαι.';
}

// Booking. Without bookingApi.url every "Κλείσε ώρα" button opens links.booking (an outside
// service) in a new tab. With it, the site gets its own page, book.html, whose form talks to
// the booking-system API, and the buttons go there in the same tab.
const bookingApi = site.bookingApi || { url: '', shopSlug: '' };
const bookingOn = bookingApi.url !== '';
if (bookingOn && bookingApi.shopSlug === '') {
  fail(DATA_FILE + ': bookingApi.shopSlug is empty (the shop\'s id in the booking API, e.g. demo-barber)');
}
const NEW_TAB_NOTE = '<span class="visually-hidden"> (ανοίγει σε νέα καρτέλα)</span>';
if (bookingOn) {
  values['booking.href'] = 'book.html';
  values['booking.href404'] = values['website.path'] + 'book.html';   // the 404 page uses full paths
  values['booking.newTab'] = '';
  values['booking.newTabNote'] = '';
  values['booking.where'] = 'online';
  values['booking.footerText'] = 'Κλείσε ώρα online';
  values['privacy.collects'] =
    'Μόνο ό,τι γράφεις στη φόρμα κράτησης (όνομα, τηλέφωνο, email). Δεν υπάρχουν λογαριασμοί ή cookies. ' +
    'Οι γραμματοσειρές και οι εικόνες φορτώνονται από το ίδιο το site, όχι από τρίτους (π.χ. Google Fonts).';
  values['privacy.booking'] =
    'Τα ραντεβού κλείνονται στη σελίδα «Κλείσε ώρα» αυτού του site. Όνομα, τηλέφωνο και email ' +
    'αποθηκεύονται στο σύστημα κρατήσεων του καταστήματος και χρησιμοποιούνται μόνο για το ραντεβού σου. ' +
    'Για διόρθωση ή διαγραφή των στοιχείων σου, πάρε μας τηλέφωνο.';
  values['privacy.otherSites'] = 'Instagram, TikTok ή Google Maps';
  values['privacy.summary'] = 'χωρίς cookies, με φόρμα κράτησης που κρατά μόνο ό,τι χρειάζεται το ραντεβού';
  values['privacy.ogDescription'] = 'Χωρίς cookies. Τι κρατά η φόρμα κράτησης και πώς χειρίζεται το site τα δεδομένα σου.';
  values['privacy.intro'] = 'Με λίγα λόγια: αυτό το site δεν χρησιμοποιεί cookies και δεν αποθηκεύει τίποτα στη συσκευή σου. ' +
    'Η μόνη φόρμα είναι η φόρμα κράτησης, που στέλνει όνομα, τηλέφωνο και email στο σύστημα κρατήσεων του καταστήματος.';
} else {
  values['booking.href'] = escapeHtml(site.links.booking);
  values['booking.href404'] = values['booking.href'];
  values['booking.newTab'] = ' target="_blank" rel="noopener"';
  values['booking.newTabNote'] = NEW_TAB_NOTE;
  values['booking.where'] = 'online στο ' + escapeHtml(site.links.bookingName);
  values['booking.footerText'] = 'Κλείσε ώρα στο ' + escapeHtml(site.links.bookingName);
  values['privacy.collects'] =
    'Τίποτα που να σε αναγνωρίζει. Δεν υπάρχουν φόρμες, λογαριασμοί ή cookies. ' +
    'Οι γραμματοσειρές και οι εικόνες φορτώνονται από το ίδιο το site, όχι από τρίτους (π.χ. Google Fonts).';
  values['privacy.booking'] =
    'Τα ραντεβού κλείνονται στο ' + escapeHtml(site.links.bookingName) + '. Ό,τι στοιχεία δίνεις εκεί ' +
    '(όνομα, τηλέφωνο, email) τα διαχειρίζεται το ' + escapeHtml(site.links.bookingName) + ' σύμφωνα με τη ' +
    'δική του πολιτική απορρήτου, και τα χρησιμοποιούμε μόνο για το ραντεβού σου.';
  values['privacy.otherSites'] = escapeHtml(site.links.bookingName) + ', Instagram, TikTok ή Google Maps';
  values['privacy.summary'] = 'χωρίς cookies, χωρίς φόρμες, κρατήσεις μέσω ' + escapeHtml(site.links.bookingName);
  values['privacy.ogDescription'] = 'Χωρίς cookies, χωρίς φόρμες. Πώς χειρίζεται το site τα δεδομένα σου.';
  values['privacy.intro'] = 'Με λίγα λόγια: αυτό το site δεν χρησιμοποιεί cookies, δεν έχει φόρμες και δεν αποθηκεύει τίποτα στη συσκευή σου.';
}

// 2c. Opening hours.
//     First group the days that have exactly the same hours, e.g.
//     Τρίτη, Πέμπτη, Παρασκευή all share "09:00-14:00, 17:00-21:00".
const openGroups = [];   // list of { days: [...], intervals: [...] }
const closedDays = [];
for (const day of DAYS) {
  const intervals = site.hours[day.key];
  if (intervals.length === 0) {
    closedDays.push(day);
    continue;
  }
  const sameHours = openGroups.find(g => g.intervals.join() === intervals.join());
  if (sameHours) {
    sameHours.days.push(day);
  } else {
    openGroups.push({ days: [day], intervals: intervals });
  }
}
if (openGroups.length === 0) fail(DATA_FILE + ': the shop is closed every day');

// The table on visit.html: one <tr> per day.
let tableRows = [];
for (const day of DAYS) {
  const intervals = site.hours[day.key];
  if (intervals.length === 0) {
    tableRows.push('<tr class="is-closed" data-day="' + day.key + '"><th scope="row">' + day.name + '</th><td>Κλειστά</td></tr>');
  } else {
    const text = intervals.map(formatInterval).join(', ');
    tableRows.push('<tr data-day="' + day.key + '"><th scope="row">' + day.name + '</th><td>' + text + '</td></tr>');
  }
}
values['hours.table'] = tableRows.join('\n                ');

// The footer: one line per group, closed days last.
let footerLines = [];
for (const group of openGroups) {
  const dayNames = group.days.map(d => d.name).join(', ');
  footerLines.push(dayNames + ' ' + group.intervals.map(formatInterval).join(', '));
}
if (closedDays.length > 0) {
  footerLines.push(closedDays.map(d => d.name).join(', ') + ' κλειστά');
}
values['hours.footer'] = footerLines.join('<br>');

// The short summary used in <meta> descriptions, e.g.
// "Τρί, Πέμ, Παρ 09:00–14:00 & 17:00–21:00 · Τετ 09:00–14:30 · Σάβ 09:00–16:00"
let summaryParts = [];
for (const group of openGroups) {
  const dayNames = group.days.map(d => d.short).join(', ');
  summaryParts.push(dayNames + ' ' + group.intervals.map(formatInterval).join(' & '));
}
values['hours.summary'] = escapeHtml(summaryParts.join(' · '));   // & becomes &amp;

// "Τρίτη με Σάββατο": from the first open day of the week to the last one.
const openDays = DAYS.filter(d => site.hours[d.key].length > 0);
const firstDay = openDays[0];
const lastDay = openDays[openDays.length - 1];
values['hours.openDays'] = firstDay === lastDay ? firstDay.name : firstDay.name + ' με ' + lastDay.name;

// The hours for the "Ανοιχτά / Κλειστά" line. js/hours.js reads this from the
// data-open-status="..." attribute and works out the current status in the visitor's browser.
// Example: { "week": [{ "key": "Tue", "on": "την Τρίτη", "open": [["09:00", "14:00"]] }, ...],
//            "closures": [{ "from": "2026-12-24", "to": "2026-12-26", "open": [] }] }
const statusData = {
  week: DAYS.map(day => ({
    key: day.key,
    on: day.on,
    open: site.hours[day.key].map(interval => interval.split('-')),
  })),
  closures: closures.map(c => ({ from: c.from, to: c.to, open: c.open })),
};
values['hours.statusData'] = escapeHtml(JSON.stringify(statusData));

// The hours in JSON-LD (structured data for Google): one entry per group and time slot.
const openingHoursSpec = [];
for (const group of openGroups) {
  for (const interval of group.intervals) {
    const [opens, closes] = interval.split('-');
    openingHoursSpec.push({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: group.days.map(d => d.schema),
      opens,
      closes,
    });
  }
}

// 2d. Holidays and special hours.
// The notice strip at the top of every page. Shows holidays that are on now, or start within
// NOTICE_DAYS_BEFORE days. Each line has data-until="...", so js/main.js can hide it the
// moment it has passed, even before the next build.
const noticeLimit = addDays(TODAY, NOTICE_DAYS_BEFORE);
const noticeItems = [];
for (const c of closures.filter(c => c.from <= noticeLimit)) {
  const dates = formatDateRange(c.from, c.to);
  const note = c.note === '' ? '' : ' (' + escapeHtml(c.note) + ')';
  let text;
  if (c.open.length === 0) {
    text = '<strong>Κλειστά</strong> ' + dates + note;
  } else {
    const hours = c.open.map(pair => pair.join('–')).join(', ');
    text = '<strong>' + dates + '</strong> ανοιχτά ' + hours + note;
  }
  noticeItems.push('<li data-until="' + c.to + '">' + text + '</li>');
}
// The value starts with a line break because the placeholder sits at the end of a line
// in src/partials/header.html; with no holidays it is empty and leaves no trace.
values['notice.html'] = noticeItems.length === 0 ? '' :
  '\n\n  <div class="notice theme-red" role="region" aria-label="Έκτακτες αλλαγές ωραρίου" data-notice>\n' +
  '    <ul role="list" class="wrap notice__list">\n' +
  noticeItems.map(item => '      ' + item).join('\n') + '\n' +
  '    </ul>\n' +
  '  </div>';

// Holidays in JSON-LD, so Google can show "Closed" on those days.
// A day that is closed all day is written as opens "00:00", closes "00:00".
const specialHoursSpec = [];
for (const closure of closures) {
  const slots = closure.open.length === 0 ? [['00:00', '00:00']] : closure.open;
  for (const [opens, closes] of slots) {
    specialHoursSpec.push({
      '@type': 'OpeningHoursSpecification',
      validFrom: closure.from,
      validThrough: closure.to,
      opens,
      closes,
    });
  }
}

// 2e. Prices.
let lowest = Infinity;
let highest = -Infinity;
let boardRows = [];
const offers = [];
for (const id of Object.keys(site.prices)) {
  const item = site.prices[id];
  if (typeof item.price !== 'number' || typeof item.minutes !== 'number') {
    fail(DATA_FILE + ': prices.' + id + ' needs a numeric "price" and "minutes"');
  }
  lowest = Math.min(lowest, item.price);
  highest = Math.max(highest, item.price);

  // One row of the price board on prices.html.
  // The duration is shown as 30' and read out to screen readers as "30 λεπτά".
  boardRows.push(
    '            <li class="board__row">\n' +
    '              <span class="board__name">' + escapeHtml(item.name) + '</span>\n' +
    '              <span class="label board__dur"><span aria-hidden="true">' + item.minutes + '\'</span>' +
                     '<span class="visually-hidden">' + item.minutes + ' λεπτά</span></span>\n' +
    '              <span class="board__lead" aria-hidden="true"></span>\n' +
    '              <span class="display board__price">' + item.price + '&nbsp;€</span>\n' +
    '            </li>');

  // One offer in the JSON-LD.
  offers.push({ '@type': 'Offer', price: String(item.price), priceCurrency: 'EUR', itemOffered: { '@type': 'Service', name: item.name } });
}
values['prices.min'] = String(lowest);
values['prices.max'] = String(highest);
values['prices.board'] = boardRows.join('\n');

// 2f. Blocks of HTML that come from lists in the data (every text is escaped).
values['year'] = TODAY.slice(0, 4);
values['hero.titleHtml'] = site.hero.titleLines.map(line => '<span class="hero__line">' + escapeHtml(line) + '</span>').join(' ');
values['copy.bandTitleHtml'] = site.copy.bandTitleLines.map(line => '<span>' + escapeHtml(line) + '</span>').join(' ');
values['copy.workIntroHtml'] = site.copy.workIntro.map(text => '<p class="intro">' + escapeHtml(text) + '</p>').join('\n        ');

// The hero picture is the LCP image; its size comes from the file. The video is optional.
const posterSize = imageSize(readFileSync(site.hero.poster.jpg));
if (!posterSize) fail(site.hero.poster.jpg + ' is not a readable image');
values['hero.width'] = String(posterSize.width);
values['hero.height'] = String(posterSize.height);
values['hero.poster.altAttr'] = escapeHtml(site.hero.poster.alt);
values['hero.video.html'] = site.hero.video === '' ? '' :
  '\n        <video class="hero__video" width="' + posterSize.width + '" height="' + posterSize.height + '" autoplay muted loop playsinline preload="auto" aria-hidden="true" data-src="' + escapeHtml(site.hero.video) + '"></video>\n' +
  '        <button class="video__toggle" type="button" aria-label="Αναπαραγωγή βίντεο" data-label-play="Αναπαραγωγή βίντεο" data-label-pause="Παύση βίντεο" hidden>\n' +
  '          <svg class="icon video__icon-play" aria-hidden="true"><use href="#i-play"/></svg>\n' +
  '          <svg class="icon video__icon-pause" aria-hidden="true"><use href="#i-pause"/></svg>\n' +
  '        </button>';

// The gallery: size from each file, numbered 01, 02, ...
const LAYOUT = { span: ['shot shot--span', 'photo photo--wide photo--span'], std: ['shot', 'photo photo--std'], wide: ['shot', 'photo photo--wide'] };
values['gallery.html'] = site.gallery.map((item, i) => {
  const size = imageSize(readFileSync(item.file));
  if (!size) fail(item.file + ' is not a readable JPEG/PNG/WebP image');
  const no = String(i + 1).padStart(2, '0');
  return '            <li class="' + LAYOUT[item.layout][0] + '">\n' +
    '              <img class="' + LAYOUT[item.layout][1] + '" src="' + escapeHtml(item.file) + '" width="' + size.width + '" height="' + size.height + '" loading="lazy" decoding="async" alt="' + escapeHtml(item.alt) + '">\n' +
    '              <span class="label shot__no" aria-hidden="true">' + no + '</span>\n' +
    '              <p class="shot__cap">' + escapeHtml(item.caption) + '</p>\n' +
    '            </li>';
}).join('\n');

// Social links: only the ones that have an address.
const socials = [['instagram', 'Instagram', 'i-instagram'], ['tiktok', 'TikTok', 'i-tiktok']].filter(([key]) => site.links[key] !== '');
values['social.html'] = socials.map(([key, name, icon]) =>
  '          <li><a class="social__link" href="' + escapeHtml(site.links[key]) + '" target="_blank" rel="noopener"><svg class="icon" aria-hidden="true"><use href="#' + icon + '"/></svg><span class="visually-hidden">' + name + ' (ανοίγει σε νέα καρτέλα)</span></a></li>').join('\n');
values['social.workLink'] = site.links.instagram === '' ? '' :
  '<a class="text-link sheet__more" href="' + escapeHtml(site.links.instagram) + '" target="_blank" rel="noopener">Δες κι άλλα στο Instagram<svg class="icon icon--sm" aria-hidden="true"><use href="#i-arrow"/></svg><span class="visually-hidden"> (ανοίγει σε νέα καρτέλα)</span></a>';

// The rating section (a big number). Hidden unless rating.show is true, so a site without
// reviews does not show invented numbers. The rating is shown for readers only: it is NOT put
// in the structured data (Google does not accept a business rating for itself).
values['rating.section'] = !site.rating.show ? '' :
  '    <section class="rating theme-ink">\n' +
  '      <div class="wrap rating__inner">\n' +
  '        <!-- ' + escapeHtml(site.rating.source) + ' rating, checked ' + escapeHtml(site.rating.checked) + ' -->\n' +
  '        <p class="visually-hidden">Βαθμολογία ' + escapeHtml(site.rating.score) + ' στα 5 από ' + site.rating.count + ' κριτικές πελατών στο ' + escapeHtml(site.rating.source) + '.</p>\n' +
  '        <p class="display rating__num" aria-hidden="true">' + escapeHtml(site.rating.score) + '</p>\n' +
  '        <p class="label rating__stack" aria-hidden="true"><span>' + site.rating.count + ' κριτικές</span><span>στο ' + escapeHtml(site.rating.source) + '</span></p>\n' +
  '        <a class="rating__link" href="' + escapeHtml(site.links.reviews) + '" target="_blank" rel="noopener">Διάβασε τις κριτικές στο ' + escapeHtml(site.rating.source) + '<span class="visually-hidden"> (ανοίγει σε νέα καρτέλα)</span></a>\n' +
  '      </div>\n' +
  '    </section>\n';

// Structured data for Google (JSON-LD), built as an object and written with JSON.stringify,
// so no value from site.json can break out of the JSON or the <script> tag.
const url = site.website.url;
const sameAs = [site.links.instagram, site.links.tiktok, site.links.reviews].filter(link => link !== '');
const business = {
  '@type': 'HairSalon',
  '@id': url + '#business',
  name: site.brand.name,
  url,
  image: values['shareImage.url'],
  logo: url + 'assets/img/icon-512.png',
  slogan: site.brand.tagline,
  description: site.seo.homeDescription,
  telephone: values['phone.international'],
  priceRange: lowest + '–' + highest + ' €',
  currenciesAccepted: 'EUR',
  paymentAccepted: site.payment,
  address: {
    '@type': 'PostalAddress',
    streetAddress: a.street,
    addressLocality: a.city,
    postalCode: a.postalCode,
    addressCountry: a.country,
  },
  areaServed: [a.city, a.area],
  hasMap: 'https://www.google.com/maps/search/?api=1&query=' + values['address.mapsQuery'],
  openingHoursSpecification: openingHoursSpec,
  sameAs,
  potentialAction: { '@type': 'ReserveAction', target: bookingOn ? url + 'book.html' : site.links.booking },
  hasOfferCatalog: { '@type': 'OfferCatalog', name: 'Τιμές', itemListElement: offers },
};
if (a.geo) business.geo = { '@type': 'GeoCoordinates', latitude: a.geo.lat, longitude: a.geo.lng };
if (specialHoursSpec.length > 0) business.specialOpeningHoursSpecification = specialHoursSpec;
values['jsonld'] = safeJsonForScript({
  '@context': 'https://schema.org',
  '@graph': [
    business,
    { '@type': 'WebSite', '@id': url + '#website', url, name: site.brand.name, inLanguage: 'el', publisher: { '@id': url + '#business' } },
  ],
});

// ---------------------------------------------------------------------------
// Step 3: fill every page in src/ and keep the results in memory.
// ---------------------------------------------------------------------------
const pages = readdirSync('src')
  .filter(file => file.endsWith('.html') || file.endsWith('.txt'))
  .filter(file => file !== 'book.html' || bookingOn);   // the booking page exists only with bookingApi.url
const MENU = ['index', 'prices', 'work', 'visit'];   // the pages in the menu
const finished = {};   // file name -> finished text
let missing = [];      // placeholders that had no value

for (const file of pages) {
  let template = readFileSync('src/' + file, 'utf8');

  // 3a. Paste in the shared pieces: {{> footer}} is replaced by src/partials/footer.html.
  template = template.replace(/\{\{>\s*([\w-]+)\s*\}\}\n?/g, (match, name) => {
    const partialFile = 'src/partials/' + name + '.html';
    if (!existsSync(partialFile)) {
      missing.push('src/' + file + ': ' + match.trim() + ' (no file ' + partialFile + ')');
      return '';   // already reported, so don't leave it for step 3c to report again
    }
    return readFileSync(partialFile, 'utf8');
  });

  // 3b. Values that are different on every page.
  const pageValues = { ...values };   // a copy of the shared values
  const pageName = file.replace('.html', '');
  pageValues['page.url'] = site.website.url + (pageName === 'index' ? '' : file);
  for (const name of MENU) {
    // Marks the current page in the menu, e.g. <a href="prices.html" aria-current="page">
    pageValues['nav.' + name] = (name === pageName) ? ' aria-current="page"' : '';
  }

  // 3c. Replace each {{name}} with its value. Unknown names are collected as errors.
  let html = template.replace(/\{\{(.*?)\}\}/g, (match, name) => {
    name = name.trim();
    if (!(name in pageValues)) {
      missing.push('src/' + file + ': ' + match);
      return match;
    }
    return pageValues[name];
  });

  // A note at the top so nobody edits the generated file by mistake.
  html = html.replace('<!doctype html>',
    '<!doctype html>\n<!-- GENERATED FILE: edit src/' + file + ' and data/site.json, then run "npm run build". -->');

  finished[file] = html;
}

// 3c2. Files that are not pages: the web app manifest and css/theme.css.
finished['manifest.webmanifest'] = JSON.stringify({
  name: site.brand.name,
  short_name: site.brand.shortName,
  lang: 'el',
  start_url: './',
  scope: './',
  display: 'browser',
  background_color: theme.colors.ink,
  theme_color: theme.colors.ink,
  icons: [
    { src: 'assets/img/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: 'assets/img/icon-512.png', sizes: '512x512', type: 'image/png' },
  ],
}, null, 2) + '\n';
finished['css/theme.css'] = themeCss;

// 3d. sitemap.xml: the list of pages for Google (Search Console). The 404 page is left out.
const sitemapPages = pages.filter(file => file.endsWith('.html') && file !== '404.html');
finished['sitemap.xml'] =
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  sitemapPages.map(file => '  <url><loc>' + site.website.url + (file === 'index.html' ? '' : file) + '</loc></url>').join('\n') +
  '\n</urlset>\n';

// ---------------------------------------------------------------------------
// Step 4: write everything, but only if there were no errors,
// so a broken build never overwrites the finished pages.
// ---------------------------------------------------------------------------
if (missing.length > 0) {
  fail('these placeholders have no value:\n  ' + missing.join('\n  '));
}
mkdirSync(OUT_DIR, { recursive: true });
mkdirSync(OUT_DIR + 'css', { recursive: true });
for (const file of Object.keys(finished)) {
  writeFileSync(OUT_DIR + file, finished[file]);
}
console.log('Built ' + Object.keys(finished).join(', ') +
  (closures.length ? ' (' + closures.length + ' upcoming holiday(s), ' + noticeItems.length + ' in the notice)' : ''));
