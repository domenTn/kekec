# Kekec

Planinski vodnik po slovenskih gorah, slovensko in angleško. Poti z oceno zahtevnosti, načrtovalnik ture (pripravljenost, vreme in odhod, oprema) in uporabniški računi.

**Demo:** https://supsupea4t43.github.io/kekec/

## Demo na GitHub Pages

- Vsak push na `main` stran v 1–2 minutah sam zgradi in objavi (`.github/workflows/pages.yml`).
- GitHub Pages streže samo datoteke, strežnika ni. Zato demo nima prijave, registracije in strani Moj račun. Vse ostalo (poti, iskanje, načrtovalnik, vreme, oprema) teče v brskalniku, odgovori o kondiciji in kljukice pri opremi pa se shranijo v brskalniku.
- Račune preizkusiš lokalno z `npm run dev` (spodaj).
- Prva nastavitev, samo enkrat: Settings → Pages → Source: **GitHub Actions**.

## Zagon

Potrebuješ [Node.js](https://nodejs.org/) 20 ali novejši. Projekt nima zunanjih paketov, zato `npm install` ni potreben.

```
git clone https://github.com/supsupea4t43/kekec.git
cd kekec
npm run dev
```

Stran je na http://localhost:8080/. Za vreme potrebuješ internet (Open-Meteo, brez ključa).

## Ukazi

| Ukaz | Kaj naredi |
|---|---|
| `npm run dev` | zgradi stran v `dist/` in zažene strežnik |
| `npm test` | zažene teste |
| `npm run build` | samo zgradi stran |
| `npm run build -- --static --base /kekec` | zgradi stran brez računov pod potjo `/kekec/`, kot za GitHub Pages |
| `npm run check` | samo preveri podatke v `data/` |
| `npm run db` | izvozi bazo v `var/kekec.sql`, na Node 22.5+ tudi v `var/kekec.db` (SQLite) |

Drug port: `$env:PORT=3000; npm run dev` (PowerShell) ali `PORT=3000 npm run dev`.
Uporabniški računi se shranijo v `var/db.json`, ki ni v Gitu.

## Mape

- `data/` gore, poti, izhodišča, koče, nasveti in vodič za začetnike
- `i18n/` besedila SI in EN
- `src/lib/` logika (zahtevnost, vreme, sonce, prehrana, gneča, oprema), ista v testih in brskalniku
- `src/render/` strani, `src/assets/` CSS in JS za brskalnik, `src/auth/` računi in API
- `db/` ER-diagram in shema SQL
- `DESIGN.md` prvotna specifikacija, na katero se sklicuje koda (§)
- `porocila/` poročila po tednih
