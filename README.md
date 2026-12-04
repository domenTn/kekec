To je skupinsi projekt predmeta RPS-P 4.letnik.
člani skupine:

Domen Trdin (jaz) - programer

U. Robar - Vodja

J. Guček - UX design

# Kekec

Planinski vodnik po slovenskih gorah, slovensko in angleško. Poti z oceno zahtevnosti, načrtovalnik ture (pripravljenost, vreme in odhod, oprema) in uporabniški računi.

**Demo:** https://domentn.github.io/kekec/sl/

## Demo na GitHub Pages

- Vsak push na `main` stran v 1–2 minutah sam zgradi in objavi (`.github/workflows/pages.yml`).
- Demo je ista stran kot lokalno, le pod potjo `/kekec/`. GitHub Pages streže samo datoteke, strežnika ni, zato prijava, registracija in Moj račun v demu ne delujejo. Vse ostalo (poti, iskanje, načrtovalnik, vreme, oprema) teče v brskalniku.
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
