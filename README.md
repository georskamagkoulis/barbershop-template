# Barbershop template

Πρότυπο για γρήγορα, ασφαλή sites κουρείων. Βασίζεται στη δομή του Afra's Chop Shop: όλα τα στοιχεία σε αρχεία δεδομένων, κοινά κομμάτια σελίδας (partials), build χωρίς εξαρτήσεις, tests και audit που τρέχουν πριν από κάθε ανέβασμα.

## Νέο site για πελάτη (π.χ. SALA)

1. Φτιάξε repo από αυτό το template (στο GitHub: Settings → ✔ Template repository, μία φορά):
   ```bash
   gh repo create sala-site --template georskamagkoulis/barbershop-template --private --clone
   cd sala-site
   ```
2. Άνοιξε Claude Code μέσα στον φάκελο και γράψε `/new-site`. Η ροή:
   **intake** (ρωτά χρώματα, στυλ, φωτογραφίες, logo, ώρες, τηλέφωνο) → **builder** → **reviewer** → προεπισκόπηση → **final-reviewer** (SEO, ασφάλεια, ταχύτητα) → ανέβασμα.
   Στο τέλος κάθε φάσης σταματά και ζητά έγκριση.
3. Αν θες χωρίς agents: γέμισε `data/site.json` και `data/theme.json` στο χέρι, ρίξε τις εικόνες στο `assets/`, τρέξε `npm run build`.

Το Claude Code διαβάζει αυτόματα το `CLAUDE.md` και τα `.claude/agents` και `.claude/skills` του repo. Ο `intake` χρειάζεται συζήτηση: τρέχει στην κύρια συνεδρία (μέσω `/new-site`, ή `claude --agent intake` αν η έκδοσή σου το υποστηρίζει).

## Αλλαγές στα στοιχεία

Edit το `data/site.json` (στο github.com με το μολύβι, ή τοπικά), commit, push στο `main`. Το GitHub Action τρέχει tests, build, audit και ανεβάζει σε ~1 λεπτό. Αν κάτι είναι λάθος (κόμμα, ώρα `9-14`, link χωρίς https), το build αποτυγχάνει με μήνυμα και το live site μένει όπως ήταν.

| Αλλάζω | Πού |
|---|---|
| Τηλέφωνο, διεύθυνση, ώρες, τιμές, links, κείμενα, φωτογραφίες | `data/site.json` |
| Αργίες / ειδικά ωράρια | `closures` στο `data/site.json` (ή Google Sheet με `closuresSheetCsv`) |
| Χρώματα, γραμματοσειρές (`editorial`, `heritage`, `street`) | `data/theme.json` |
| Αν η βαθμολογία φαίνεται | `rating.show` (μόνο αν είναι πραγματική) |

Αργίες, παράδειγμα:
```json
"closures": [
  { "from": "2026-12-24", "to": "2026-12-26", "note": "Χριστούγεννα" },
  { "from": "2026-12-31", "to": "2026-12-31", "note": "Παραμονή Πρωτοχρονιάς", "hours": ["09:00-14:00"] }
]
```
Χωρίς `hours` = κλειστά. Οι λήξασες εξαφανίζονται μόνες τους (το site ξαναχτίζεται κάθε ώρα). **Μπλόκαρε τις ίδιες μέρες και στο σύστημα κρατήσεων.**

### Δική μας σελίδα κράτησης (booking-system API)

Χωρίς το πεδίο `bookingApi`, τα κουμπιά «Κλείσε ώρα» ανοίγουν το `links.booking` (εξωτερική υπηρεσία) σε νέα καρτέλα.
Με αυτό, το build φτιάχνει και τη σελίδα `book.html`, και όλα τα κουμπιά πάνε εκεί:

```json
"bookingApi": { "url": "https://api.example.com", "shopSlug": "demo-barber" }
```

- `url`: η διεύθυνση του booking-system, χωρίς path και χωρίς `/` στο τέλος. Μόνο `https://` (το `http://localhost:8080` γίνεται δεκτό για τοπική δοκιμή, αλλά το `release-check` το απορρίπτει).
- `shopSlug`: το id του μαγαζιού στο API.
- Η φόρμα παίρνει υπηρεσίες, τιμές και ελεύθερες ώρες από το API, άρα δεν χρειάζεται να συμφωνούν με τα `prices`.
- Μόνο το `book.html` μπορεί να μιλήσει με το API (`connect-src` μόνο αυτή η διεύθυνση). Οι άλλες σελίδες μένουν με `connect-src 'none'`.
- Το API πρέπει να επιτρέπει το origin του site: `BOOKING_CORS_ALLOWED_ORIGINS=https://user.github.io` στο backend (χωρίς το path του repo).
- Χωρίς JavaScript, ή όταν το API δεν απαντά, η σελίδα δείχνει το τηλέφωνο.
- Η σελίδα απορρήτου αλλάζει μόνη της ώστε να λέει τι κρατά η φόρμα.

Τοπική δοκιμή: ξεκίνα το API (`mvn spring-boot:run -Dspring-boot.run.profiles=dev` στο booking-system), βάλε `"url": "http://localhost:8080", "shopSlug": "demo-barber"`, τρέξε `npm run build` και σέρβιρε τον φάκελο στο `http://localhost:5500` (όχι `127.0.0.1`, όχι διπλό κλικ).

## Τι ελέγχεται αυτόματα

- **Schema** (`data/*.schema.json`): κάθε πεδίο υπάρχει, σωστός τύπος και μέγεθος, σύνδεσμοι μόνο `https://`, άγνωστο πεδίο = λάθος.
- **Θέμα**: το build αρνείται χρώματα με χαμηλή αντίθεση (WCAG).
- **Εικόνες**: αρχείο που λείπει σταματά το build· width/height διαβάζονται από το αρχείο.
- **Escaping (XSS)**: κάθε τιμή περνά από escape· το JSON-LD γράφεται με `JSON.stringify`.
- **`npm test`**: 29 tests. **`npm run audit`**: SEO, δομή, alt, ARIA, JSON-LD, CSP και εξωτερικοί πόροι, inline scripts, sinks XSS, secrets, workflow, βάρος. **`npm run release-check`**: και υπολείμματα του demo.

Τι δεν ελέγχεται από κώδικα (χειροκίνητα, βλ. `.claude/skills/new-site`): Search Console, Google Business Profile, πραγματικό κινητό, 2FA στο GitHub, Enforce HTTPS.

## Δομή

```
data/site.json, theme.json      στοιχεία και θέμα (+ *.schema.json)
src/*.html, src/partials/       σελίδες με {{placeholders}} και κοινά κομμάτια
build.mjs, build-helpers.mjs    build (μόνο Node ≥ 18), validate.mjs, fonts.mjs
css/main.css, js/               εμφάνιση και λίγη JS (μόνο βελτίωση)
assets/                         fonts (self-hosted), εικόνες, εικονίδια
assets-inbox/                   πρωτότυπο υλικό πελάτη (δεν ανεβαίνει)
scripts/audit.mjs, screenshots.py
tests/                          tests (npm test)
.claude/                        agents και skills της ομάδας
.github/                        workflow (test, build, audit, deploy) και Dependabot
```
Τα τελικά αρχεία (`index.html`, …, `css/theme.css`, `manifest.webmanifest`) **δεν** μπαίνουν στο git: τα φτιάχνει το build.

## Ασφάλεια και όρια του GitHub Pages

Καμία φόρμα (εκτός από το προαιρετικό `book.html`, που στέλνει μόνο στο booking API), κανένα cookie, κανένα εξωτερικό script ή font, CSP χωρίς `unsafe-*`. Το GitHub Pages όμως δεν επιτρέπει δικά σου HTTP headers (`X-Frame-Options`, HSTS, `frame-ancestors`): η CSP μπαίνει με `<meta>`. Για πλήρη headers χρησιμοποίησε Cloudflare Pages ή Netlify με αρχείο `_headers`. Αναλυτικά: `.claude/skills/security-owasp`.

## Σημειώσεις
- Οι γραμματοσειρές (Manrope, Noto Serif Display, EB Garamond, Fira Sans Extra Condensed) είναι SIL OFL (`assets/fonts/OFL.txt`).
- Οι εικόνες στο `assets/` είναι **placeholders**· το `npm run release-check` αποτυγχάνει μέχρι να αντικατασταθούν.
- Το παλιό draft SALA (σελίδα με κρατήσεις Cal.com και δύο καταστήματα) υπάρχει στο ιστορικό του git (commit `cc2887c`).
- Το GitHub σταματά τα προγραμματισμένα runs μετά από 60 μέρες χωρίς δραστηριότητα στο repo.
