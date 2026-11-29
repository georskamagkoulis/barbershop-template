---
name: seo-max-audit
description: "Exhaustive on-page and technical SEO audit of the built site: head tags, HTML structure, headings, images and alt text, ARIA and accessibility, structured data, local SEO, speed, sitemap and robots. Use for 'SEO', 'seo maxing', 'check my site for Google'."
---

# SEO max audit

Goal: go through **every** realistic on-page and technical SEO lever for a small static site, prove each finding with evidence, and rank the fixes by impact and effort. Built for a local business site generated from `data/*.json` + `src/*.html` + partials.

**In this repo, start with `npm run audit`** (and `npm run release-check` before launch): it already checks most of the machine-checkable items below (head, headings, images, links, CSP, JSON-LD, sitemap, robots, weight). This skill is for the rest: judgement, content, local SEO and the manual steps.

## Ground rules

- **Read-only by default.** Never edit, commit or push during the audit. Propose fixes in words; apply them only if the user asks. The user is learning: explain *why* each item matters, in the language they write in (usually Greek), and do not hand over finished code unless asked.
- **Audit the built output**, not the templates alone (placeholders like `{{x}}` only become real text after the build). Fix recommendations point to the template, data file, CSS or JS, never to generated files.
- **Never claim a check passed if it did not run.** Mark it `Δεν ελέγχθηκε` and add it to the manual list.
- **Honesty about SEO:** no one can promise rankings. "Maxing" means: nothing left on the table that is in your control, nothing spammy. Never recommend keyword stuffing, hidden text, doorway pages, fake or self-written reviews, schema markup for content that is not visible on the page, or buying links. Say so when a tempting tactic is risky.
- Keep helper scripts outside the repo and run Python with `python3 -I`.
- Use the real current date from the date tool.

## Step 0: Orient and build

Read README, package.json, the build script header, the data file, `src/`, partials, workflow. Build into a temp dir (`OUT_DIR=/tmp/site-out node build.mjs`), copy css/js/assets next to it, and serve with `python3 -m http.server` for rendering checks. Note the live URL (from the data file) and the primary language.

## Step 1: Extract facts from the built pages

Parse every built page: lang, title, meta, links, headings, images, anchors, ARIA attributes, tag counts, JSON-LD, ids and text. (Python's `html.parser` or the checks already in `scripts/audit.mjs`.) Read the output for Steps 2-6.

## Step 2: Head (every page)

| Item | Target |
| --- | --- |
| `<title>` | present, unique per page, about 30-60 characters (Greek letters are wide: aim at 50-60 max), primary keyword + place first, brand last, no ALL CAPS, accents correct |
| meta description | present, unique, about 120-160 characters, says what + where + a reason to click (price, booking), no stuffing |
| canonical | one per page, absolute, self-referencing, identical to the URL in sitemap.xml and og:url |
| `<html lang>` | correct language code (`el`); `og:locale` matches (`el_GR`); hreflang only if the site really has several language versions |
| viewport, charset | present; charset within the first 1024 bytes |
| robots meta | indexable pages have none or `index,follow`; 404 and utility pages `noindex`; no stray `noindex` anywhere else |
| Open Graph | `og:title`, `og:description`, `og:type`, `og:url`, `og:image` (absolute URL, at least 1200x630, under about 5 MB), `og:image:alt`, `og:site_name`, `og:locale` |
| Twitter/X card | `twitter:card=summary_large_image` (X falls back to the OG tags for the rest) |
| icons | favicon.ico, 32x32 and 16x16 png, apple-touch-icon 180x180, manifest with 192 and 512 icons, `theme-color` |
| duplicates | no duplicate title/description/canonical tags on a page; no two pages share title or description |
| load order | `defer` on scripts; critical font and LCP image preloaded; no render-blocking third-party scripts |

## Step 3: HTML structure

- Exactly **one `<h1>`** per page, matching the page's search intent; heading levels never skip; headings describe content (not just styling).
- Landmarks: one `<header>`, `<nav>` (labelled if more than one), one `<main>`, `<footer>`; sections with an accessible name.
- Semantic markup: `<ul>/<ol>` for lists, `<address>` for contact details, `<table>` with `<caption>` and `<th scope>` for opening hours, `<button>` for actions and `<a>` for navigation, `<time>` for dates.
- Links: descriptive anchor text (no "click here"), no empty links, no links to `#` or `javascript:`, `target="_blank"` has `rel="noopener"` and a visible or hidden "opens in new tab" hint, tel: links for phone numbers.
- Internal linking: every page reachable from the nav and the footer within 2 clicks of home, no orphan pages, key pages linked from the home page with natural text.
- URLs: lowercase, short, hyphenated, no query strings for content pages, consistent trailing-slash style.
- Content visible in the raw HTML (not injected by JS): business name, address, phone, hours, prices, services.
- Enough unique text per page for the topic; local terms used naturally (service + town + neighbourhood + street); no copied text across pages.
- Custom 404 page, `noindex`, links back to home.

## Step 4: Images and media

- Every informative `<img>` has a specific `alt` (what is shown, 5-125 characters, no "εικόνα του", no keyword lists); decorative images have `alt=""`; the logo's alt is the business name. Flag duplicates, filenames used as alt, and alt text longer than 125 characters.
- `width` and `height` on every image; `loading="lazy"` and `decoding="async"` below the fold; the LCP image is eager with `fetchpriority="high"` and preloaded.
- Modern formats (WebP/AVIF) with a fallback; `srcset` + `sizes` where images are large; file sizes (flag over 150 KB for photos, over about 1.5 MB for video); descriptive file names (e.g. `skin-fade-lamia-01.jpg`, not `IMG_0042.jpg`).
- Video: poster image, no autoplay with sound, `preload` thought through, text equivalents for the information it carries.
- Inline SVG icons: `aria-hidden="true"` or an accessible name when meaningful.

## Step 5: ARIA and accessibility (affects SEO through UX and semantics)

- Native HTML first; ARIA only where needed. Flag redundant roles, `aria-label` that contradicts the visible text, `aria-hidden` on focusable elements, `aria-labelledby`/`aria-describedby` ids that do not exist.
- Several `<nav>` landmarks must each have a unique `aria-label`; the current page link has `aria-current="page"`; icon-only buttons and links have an accessible name; form controls have labels.
- Skip link to `#main` that exists and works; visible focus styles; the menu works with the keyboard (and without JS).
- Colour contrast at least 4.5:1 for text (3:1 for large text); touch targets at least 24x24 px (44 px is better); text can be zoomed to 200%; `prefers-reduced-motion` respected.
- Language changes inside the page use `lang` on the element.

## Step 6: Structured data (JSON-LD)

- Parses as JSON; types and properties valid for schema.org; every value matches what is **visible** on the page and what the data file says.
- Local business: the most specific type (`HairSalon`) with `@id`, `name`, `url`, `image`, `logo`, `telephone`, full `address`, `geo`, `openingHoursSpecification` (and `specialOpeningHoursSpecification` for holidays), `priceRange`, `sameAs`, `areaServed`, `hasMap`, and `hasOfferCatalog` for services and prices.
- `WebSite` with `@id` links between entities; `BreadcrumbList` only on pages with real hierarchy.
- **Do not** mark up the business's own reviews or rating as `aggregateRating` for itself (self-serving, ineligible). FAQ markup no longer yields rich results for most sites.
- Validate with Google's Rich Results Test and the Schema Markup Validator (manual step).

## Step 7: Local SEO

- **NAP consistency:** business name, address and phone identical in the footer, contact page, JSON-LD, Google Business Profile and any directory.
- The address and phone are crawlable text, not an image, and the phone is a `tel:` link.
- A "directions" link; the visit page names the neighbourhood and street.
- Google Business Profile: claimed, correct primary and secondary categories, hours (including holidays), photos, services with prices, booking link pointing at the site, posts, review replies (manual step).
- Reviews: a clear link for customers to leave one; never write your own.
- Citations in local directories with the same NAP; links from local sites (suppliers, local press, partners).

## Step 8: Crawling and indexing files

- `robots.txt`: no accidental `Disallow: /`, does not block CSS/JS/images, points to the sitemap with an absolute URL. Note: on a GitHub Pages **project** site (`user.github.io/project/`) robots.txt is only read at the domain root, so submit the sitemap in Search Console.
- `sitemap.xml`: every indexable page, none of the `noindex` pages, absolute canonical URLs, valid XML; `lastmod` only if accurate.
- HTTPS only; one canonical host; no redirect chains; correct 404 status; no mixed content.
- Manifest valid JSON with name, icons, start_url inside scope.

## Step 9: Speed and Core Web Vitals

- Targets: LCP 2.5 s or less, CLS 0.1 or less, INP 200 ms or less, small total transfer, few requests.
- If Chrome and the registry are reachable, run Lighthouse against the local server: `npx lighthouse http://localhost:PORT/index.html --chrome-flags="--headless --no-sandbox" --only-categories=performance,accessibility,best-practices,seo --output=json --output-path=/tmp/lh.json`, then read category scores and failing audits. Local results do not include real network conditions: say so.
- Static checks: CSS/JS small; fonts self-hosted, `font-display: swap`; no unused third-party scripts; hero video lazy and not blocking LCP; cache-busting fingerprints on assets.

## Step 10: Content and search intent

For each page write one line: primary keyword, search intent (find a barber near me, prices, examples of work, opening hours and directions) and whether the title, h1, first paragraph and meta description all reflect it. Suggest missing but useful pages or sections (services, prices, answers to common questions visible on the page, about the barber, directions) without proposing thin or duplicate pages. Greek sites: check natural variants (κουρείο, barber, κούρεμα, γενειάδα, fade) and town/neighbourhood names, and that accents are present in titles.

## Step 11: Report

Write in the user's language, short enough to read in a few minutes.

1. **Σύνοψη:** overall state, a score out of 10 per area (Head, Δομή, Εικόνες, ARIA, Structured data, Local, Ταχύτητα, Περιεχόμενο), and the one most valuable fix.
2. **Πίνακας ευρημάτων:** `Περιοχή | Έλεγχος | Κατάσταση (OK / Προσοχή / Πρόβλημα / Δεν ελέγχθηκε) | Απόδειξη (page + value) | Επίδραση (Υψηλή/Μέση/Χαμηλή) | Προσπάθεια | Τι να κάνεις`. Problems first. One line for checks that passed.
3. **Οι 10 καλύτερες κινήσεις** ranked by impact divided by effort.
4. **Τι δεν μπόρεσα να ελέγξω** (external links blocked by the sandbox, real Core Web Vitals, Search Console data).
5. **Χειροκίνητα βήματα εκτός κώδικα:** verify the site in Google Search Console and submit the sitemap, Bing Webmaster Tools, URL Inspection on the home page, Rich Results Test, PageSpeed Insights on mobile, Google Business Profile completeness and NAP match, ask customers for reviews, local directory listings.
6. Offer: "Θες να διορθώσω κάτι από αυτά;" and change nothing unless asked.
