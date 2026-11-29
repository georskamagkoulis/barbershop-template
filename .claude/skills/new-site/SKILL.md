---
name: new-site
description: "Runbook για να φτιαχτεί νέο site κουρείου από το template: νέο repo, intake με τον πελάτη, build, reviews, τελικός έλεγχος, deploy. Ξεκίνα με /new-site."
---

# Νέο site από το template

Τρέχει στην κύρια συνεδρία (ο intake χρειάζεται συζήτηση). Ο builder, ο reviewer και ο final-reviewer τρέχουν ως υπο-agents (`.claude/agents/`). **Σταμάτα στις πύλες ✋ και περίμενε έγκριση.**

## 0. Νέο repo από το template
```bash
gh repo create <slug-πελάτη>-site --template georskamagkoulis/barbershop-template --private --clone
cd <slug-πελάτη>-site
```
(Το template πρέπει να είναι σημειωμένο ως «Template repository» στις ρυθμίσεις του GitHub.) Χωρίς `gh`: Use this template → Create a new repository.
Σε νέα συνεδρία, ανοίγεις Claude Code μέσα στον φάκελο, ώστε να φορτώσουν `CLAUDE.md`, agents και skills.

## 1. Intake  ✋
Ακολούθησε το skill `client-intake` (agent `intake`). Έξοδος: `data/site.json`, `data/theme.json`, `assets-inbox/`, πίνακας-περίληψη.
**Πύλη:** ο Skam/πελάτης εγκρίνει τα στοιχεία.
→ Agent `reviewer` (φάση «μετά το intake»). Αν ΕΠΙΣΤΡΟΦΗ, διόρθωσε και ξανά.

## 2. Build
Agent `builder` (skill `fast-seo-build`): εικόνες, κείμενα, θέμα, τυχόν προσαρμογές δομής.
→ Agent `reviewer` (φάση «μετά τον builder»). Επανάληψη μέχρι ΕΓΚΡΙΣΗ.

## 3. Προεπισκόπηση  ✋
`npm run build`, άνοιγμα `index.html` (ή screenshots από `scripts/screenshots.py`). Ο Skam βλέπει και εγκρίνει/ζητά αλλαγές. Κάθε αλλαγή ξαναπερνά από reviewer.

## 4. Τελικός έλεγχος
Agent `final-reviewer`: `npm run release-check`, `seo-max-audit`, `security-owasp`, `site-maintenance-audit`, Lighthouse. Επιστροφή στον builder για ό,τι αποτυγχάνει. Επανάληψη μέχρι `ΕΓΚΡΙΣΗ ΓΙΑ ΑΝΕΒΑΣΜΑ`.

## 5. Ανέβασμα  ✋
1. Commit και push στο `main` (το GitHub Action τρέχει tests, build, audit και ανεβάζει).
2. GitHub → Settings → Pages → Source: **GitHub Actions**. Settings → Pages → **Enforce HTTPS** ✔.
3. Αν υπάρχει domain: Custom domain + DNS, και αλλαγή του `website.url` (https, με `/` στο τέλος), νέο build.
4. Έλεγξε στο live: αρχική, 404, `/data/site.json` (πρέπει 404), τηλέφωνο, κράτηση.

## 6. Μετά το ανέβασμα (χειροκίνητα, κανένας κώδικας δεν τα κάνει)
- Google Search Console: επαλήθευση και υποβολή `sitemap.xml`. URL Inspection στην αρχική. Bing Webmaster Tools.
- Google Business Profile: κατηγορία «Κουρείο», ώρες (και αργίες), φωτογραφίες, υπηρεσίες με τιμές, σύνδεσμος στο site. Ίδια NAP με το site.
- Ζήτα κριτικές από πελάτες (σύνδεσμος στο GBP). Τοπικοί κατάλογοι με ίδια στοιχεία.
- PageSpeed Insights σε κινητό, Rich Results Test, δοκιμή σε πραγματικό κινητό.

## 7. Παράδοση και συντήρηση
- Γράψε στον πελάτη σε 5 γραμμές: πώς αλλάζει ώρες/τιμές (`data/site.json` στο github.com ή μέσω Skam), ότι αργίες μπαίνουν στα `closures`.
- Μηνιαίος έλεγχος: skill `site-maintenance-audit` (ή το Notion checklist).
- Σημείωση: το GitHub σταματά τις προγραμματισμένες εκτελέσεις μετά από 60 μέρες χωρίς δραστηριότητα στο repo.
