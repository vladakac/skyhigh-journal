# Trading Journal

Dnevnik trejdova sa automatskom sinhronizacijom iz MT4 (FTMO ili bilo koji broker, live ili demo).

```
MT4 terminal (investor šifra) + JournalSync EA
        │  HTTPS POST, X-Api-Key
        ▼
Cloudflare Pages Function  /api/sync      (web/functions/api/sync.ts)
        │  service role key
        ▼
Supabase Postgres: sync_ingest()          (supabase/migrations/0001_init.sql)
        ▲  Supabase Auth + RLS + Realtime
        │
Web aplikacija / PWA na telefonu          (web/src)
```

| Folder | Sadržaj |
|---|---|
| `supabase/migrations/0001_init.sql` | tabele, RLS, funkcija za prijem podataka, storage za slike |
| `web/` | React aplikacija (Vite, Tailwind, PWA) + Cloudflare funkcija `/api/sync` |
| `mt4/JournalSync.mq4` | Expert Advisor koji šalje trejdove (ne trguje) |

---

## 1. Supabase

1. Na [supabase.com](https://supabase.com) napravi novi projekat (free plan je dovoljan).
2. **SQL Editor → New query**: nalepi ceo sadržaj `supabase/migrations/0001_init.sql` i klikni **Run**.
3. **Project Settings → API** (ili **API Keys**) i zapiši:
   - **Project URL**
   - **anon / publishable** ključ, koji ide u browser
   - **service_role / secret** ključ, koji ide samo u Cloudflare. Nikad ga ne stavljaj u web kod ili EA.
4. **Authentication → URL Configuration**: kad dobiješ Cloudflare adresu (korak 2), upiši je kao **Site URL**, npr. `https://skyhigh-journal.pages.dev`.

## 2. Cloudflare Pages

Iz foldera `web`:

```powershell
cd web
copy .env.example .env.local     # pa upiši VITE_SUPABASE_URL i VITE_SUPABASE_ANON_KEY
npx wrangler login
npx wrangler pages project create skyhigh-journal --production-branch main
npm run deploy
```

Zatim postavi tajne za `/api/sync` funkciju:

```powershell
npx wrangler pages secret put SUPABASE_URL --project-name skyhigh-journal
npx wrangler pages secret put SUPABASE_SERVICE_ROLE_KEY --project-name skyhigh-journal
npm run deploy
```

Provera: otvori `https://<projekat>.pages.dev/api/sync` u browseru. Treba da piše `{"ok":true,...}`.

Kako se objavljuju izmene:
1. Izmene se prvo isprobavaju lokalno: `npm run dev` → **http://localhost:5173** (pravi podaci iz Supabase-a).
2. Kad je sve gotovo i proveren, sledi jedan `npm run deploy` na glavni sajt i jedan commit + push na GitHub.

**Napomene za ovaj računar:**
- **Avast** presreće HTTPS, pa wrangler javlja `UNABLE_TO_VERIFY_LEAF_SIGNATURE` ili `fetch failed`. Pre wrangler komandi u terminalu pokreni `$env:NODE_USE_SYSTEM_CA = '1'`, da bi Node koristio Windows sertifikate.
- Tajne ne prosleđuj kroz PowerShell pipe (`"..." | npx wrangler ...`), jer PowerShell dodaje nevidljivi BOM znak. Unesi ih ručno kad wrangler pita.

## 3. Aplikacija

1. Otvori sajt, registruj se, potvrdi email i prijavi se.
2. **Nalozi → + Novi nalog** → izaberi preset (npr. *FTMO Funded*) → **Napravi i generiši API ključ**.
3. Kopiraj **ApiUrl** i **ApiKey**. Ključ se prikazuje samo tada.

**Telefon:** otvori sajt u browseru.
- Android/Chrome: meni → *Add to Home screen* / *Install app*
- iPhone/Safari: Share → *Add to Home Screen*

## 4. MT4 terminal (FTMO Global Markets MT4 Terminal)

1. Prijavi se na FTMO nalog **investor šifrom** (FTMO Client Area → nalog → Credentials) i štikliraj *Save account information*.
2. **Tools → Options → Expert Advisors**:
   - štikliraj **Allow WebRequest for listed URL** i dodaj `https://<projekat>.pages.dev`
   - štikliraj **Allow DLL imports**, potrebno za sprečavanje sleep-a
3. **Terminal → Account History** → desni klik → **All History**. EA vidi samo istoriju koja je tu izabrana.
4. EA je već kompajliran u `MQL4\Experts\JournalSync.ex4`. U **Navigator → Expert Advisors** desni klik → *Refresh* ako ga ne vidiš.
   - Ako treba ponovo da se kopira: *File → Open Data Folder → MQL4 → Experts*, pa ubaci `mt4/JournalSync.mq4`.
5. Prevuci **JournalSync** na bilo koji chart (npr. EURUSD), pa u **Inputs** upiši `ApiUrl` i `ApiKey`.
6. Gore levo na chartu piše status. Posle prve sinhronizacije cela istorija se pojavljuje u aplikaciji.

### Podešavanja EA-a

| Input | Podrazumevano | Značenje |
|---|---|---|
| PreventSleep | dok postoji otvorena pozicija | računar ne ide u sleep dok si u trejdu |
| OpenSyncSec | 15 | koliko često šalje otvorene pozicije (floating, SL/TP) |
| SnapshotInTradeSec / SnapshotIdleSec | 60 / 900 | snimci equity-ja u trejdu / van trejda |
| ServerDst | US | FTMO server menja letnje vreme po US pravilu |
| FallbackGmtOffset | 2 | zimski GMT offset servera, koristi se samo dok EA ne izmeri pravi |

### Automatsko pokretanje sa Windowsom

`Win + R` → `shell:startup` → u taj folder stavi prečicu do
`C:\Program Files (x86)\FTMO Global Markets MT4 Terminal\terminal.exe`.
MT4 pamti prijavu i EA na chartu, pa sync krene sam posle paljenja računara.

---

## Kako sync radi

- Pri svakom pokretanju EA šalje celu istoriju u paketima od 200 trejdova. Server radi upsert po `ticket` broju, pa duplikata nema.
- Posle toga šalje samo nove zatvorene trejdove, otvorene pozicije na svakih 15 s i snimke equity-ja.
- **MAE/MFE** (najveći floating minus/plus) se beleži samo dok EA radi.
- **R** se računa iz prvog SL-a koji EA vidi. Za trejdove zatvorene dok EA nije radio koristi se poslednji SL iz istorije.
- Vremena se pretvaraju u UTC, a aplikacija ih prikazuje u lokalnom vremenu telefona ili računara.
- Delimično zatvaranje u MT4 pravi novi ticket za ostatak pozicije, pa se vidi kao dva trejda.

## Lokalni razvoj

```powershell
cd web
npm install
npm run dev
```
