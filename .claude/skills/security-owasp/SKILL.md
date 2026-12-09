---
name: security-owasp
description: "Έλεγχος ασφάλειας ενός στατικού site κατά OWASP Top 10 (2021): τι ισχύει, πώς ελέγχεται, τι αποφεύγεται, και ποια όρια έχει το GitHub Pages. Χρησιμοποίησέ το στον τελικό έλεγχο και όταν προστίθεται οτιδήποτε με δεδομένα."
---

# Security (OWASP Top 10) για static site

Το site δεν έχει server, login ή βάση: η επιφάνεια επίθεσης είναι μικρή, αλλά όχι μηδενική. **Μην γράφεις «ασφαλές»· γράφε τι ελέγχθηκε.** Ό,τι δεν ισχύει το γράφεις ρητά ως «δεν εφαρμόζεται» με τον λόγο.

Αυτόματα: `npm run audit` (ενότητες HTML, JS, repo) και `npm test` (tests escaping). Χειροκίνητα: όσα γράφει ο πίνακας.

| OWASP 2021 | Τι σημαίνει εδώ | Πώς καλύπτεται | Έλεγχος |
|---|---|---|---|
| **A01 Broken Access Control** | Να μη δημοσιεύεται ό,τι δεν πρέπει | Το workflow ανεβάζει μόνο `*.html`, sitemap, robots, manifest, `css/`, `js/`, `assets/`. Όχι `data/`, `src/`, `tests/`, `scripts/`, `assets-inbox/`, `.claude/` | Άνοιξε `.github/workflows/deploy.yml` → βήμα «Collect the public files». Στο live site το `/data/site.json` δίνει 404 |
| **A02 Cryptographic Failures** | Όλα μέσω HTTPS, κανένα secret στο repo | GitHub Pages με «Enforce HTTPS». Σύνδεσμοι μόνο `https://` (schema `uri-https`). | Audit: «no http:// links», «no secrets in tracked files». Pages settings: Enforce HTTPS ✔ |
| **A03 Injection (XSS)** | Κείμενο από τα δεδομένα να μη γίνει κώδικας | Το build κάνει `escapeHtml` σε κάθε τιμή. Το JSON-LD γράφεται με `JSON.stringify` και το `<` γίνεται `<`. Η JS δεν χρησιμοποιεί `innerHTML`, `eval`, `document.write` | Test «text from the data is escaped...» · Audit: «no eval / innerHTML» |
| **A04 Insecure Design** | Μικρή επιφάνεια από σχεδιασμό | Καμία φόρμα, κανένας λογαριασμός, κανένα cookie. Κράτηση σε τρίτη υπηρεσία, ή (με `bookingApi`) στη φόρμα του `book.html`, που είναι η μόνη εγκεκριμένη φόρμα (threat model παρακάτω). Κάθε νέα λειτουργία (φόρμα, chat, upload) απαιτεί ρητή έγκριση, threat model και ενημέρωση της σελίδας απορρήτου | Audit WARN αν εμφανιστεί `<form>` |
| **A05 Security Misconfiguration** | CSP, referrer, ρυθμίσεις workflow | `<meta http-equiv="Content-Security-Policy">`: `default-src 'self'`, χωρίς `unsafe-inline/eval`, `object-src 'none'`, `base-uri 'self'`, `form-action 'none'`, `connect-src 'none'`. `referrer: strict-origin-when-cross-origin`. Workflow με ελάχιστα `permissions` | Audit: CSP checks, «workflow sets explicit permissions» |
| **A06 Vulnerable Components** | Βιβλιοθήκες και actions | Μηδέν npm εξαρτήσεις στο site, fonts self-hosted, καμία βιβλιοθήκη JS. Dependabot για τα GitHub Actions | Audit: Dependabot. Αν προστεθεί πακέτο: `npm audit` |
| **A07 Identification & Auth Failures** | Login/συνεδρίες | Δεν εφαρμόζεται (κανένα login). Η πρόσβαση στο GitHub λογαριασμό: 2FA υποχρεωτικό | Χειροκίνητα: 2FA στο GitHub, ξεχωριστός λογαριασμός ανά οργανισμό/πελάτη αν ζητηθεί |
| **A08 Software & Data Integrity** | Η αλυσίδα build/deploy | Actions με καρφωμένη έκδοση (`@v4`), κανένα εξωτερικό script ή CDN (άρα δεν χρειάζεται SRI). Το build αποτυγχάνει σε άκυρα δεδομένα και δεν δημοσιεύει τίποτα | Audit: «workflow actions are pinned», «no third-party scripts» |
| **A09 Logging & Monitoring** | Να φαίνονται οι αποτυχίες | Αποτυχημένο workflow στέλνει email από το GitHub. Στατιστικά μόνο GoatCounter (χωρίς cookies/IP) αν ζητηθεί και δηλώνεται στο απόρρητο | Χειροκίνητα: Actions → email ειδοποιήσεων ενεργό |
| **A10 SSRF** | Ο server να φορτώνει διευθύνσεις που δίνει ο χρήστης | Δεν υπάρχει server. Το build κατεβάζει μόνο το προαιρετικό Google Sheet αργιών και το schema το περιορίζει σε `https://docs.google.com/` | Schema: `closuresSheetCsv` pattern |

## Όρια του GitHub Pages (να τα λες στον πελάτη όταν μετράει)
- Δεν ορίζονται HTTP headers: όχι `X-Frame-Options`/`frame-ancestors` (clickjacking), όχι HSTS preload, όχι `Permissions-Policy`. Η CSP μπαίνει με `<meta>`, που δεν καλύπτει `frame-ancestors`.
- Για πλήρη headers: Cloudflare Pages ή Netlify με αρχείο `_headers`. Προτείνεται σε πελάτη που χρειάζεται ισχυρότερη ασφάλεια ή δικό domain με HSTS.
- Ένα εξωτερικό script (π.χ. βίντεο, χάρτης, widget) ανοίγει νέο ρίσκο: χρειάζεται CSP, απόρρητο και ρητή έγκριση.

## Όταν προσθέτεις κάτι με δεδομένα (φόρμα, chat, API)
1. Threat model σε 5 γραμμές: ποιος στέλνει τι, πού καταλήγει, τι μπορεί να πάει στραβά.
2. Server-side έλεγχος εισόδου (ποτέ μόνο στο browser), όρια ρυθμού, κανένα secret στον client.
3. CSP: άνοιξε μόνο τη συγκεκριμένη διεύθυνση (`connect-src https://...`), όχι wildcard.
4. Ενημέρωση σελίδας απορρήτου και tests.

### Threat model: φόρμα κράτησης (`book.html`, μόνο με `bookingApi`)
1. **Ποιος στέλνει τι:** ο επισκέπτης στέλνει υπηρεσία, ώρα, όνομα, τηλέφωνο και email με `fetch` στο booking-system API (`POST /api/businesses/{slug}/bookings`). Χωρίς cookies και χωρίς login.
2. **Πού καταλήγει:** στη βάση του booking-system. Το static site δεν κρατά τίποτα. Η απάντηση δεν επιστρέφει προσωπικά δεδομένα.
3. **XSS:** ό,τι έρχεται από το API γράφεται με `textContent`. Το CSP επιτρέπει `connect-src` μόνο προς τη διεύθυνση του API και μόνο σε αυτή τη σελίδα, και `form-action 'none'`.
4. **Τι μπορεί να πάει στραβά:** το endpoint είναι δημόσιο, και το CORS **δεν** το προστατεύει από `curl` και bots. Μπορεί κάποιος να γεμίσει το ημερολόγιο με ψεύτικες κρατήσεις. Η άμυνα είναι στον server: έλεγχος εισόδου (υπάρχει), rate limiting και όριο κρατήσεων ανά τηλέφωνο (**πριν από το πρώτο online deploy του API**).
5. **Απόρρητο:** η σελίδα απορρήτου αλλάζει μόνη της στο build, ώστε να λέει τι κρατά η φόρμα.

## Αναφορά
Πίνακας: `OWASP | Κατάσταση (OK / Προσοχή / Πρόβλημα / Δεν εφαρμόζεται / Δεν ελέγχθηκε) | Απόδειξη | Τι να γίνει`. Τελική γραμμή: ό,τι μένει χειροκίνητο (2FA, HTTPS enforce, 404 στο /data/).
