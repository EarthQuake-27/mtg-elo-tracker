# 🃏 Elo del Gruppo — Classifica Elo per Magic: The Gathering

Sito statico, gratuito, ospitato su GitHub Pages, per tenere la classifica Elo
del tuo gruppo di gioco: registri un torneo (partecipanti, mazzi, risultati
turno per turno) e il sito calcola automaticamente l'Elo di tutti, mostra la
classifica generale e le statistiche individuali di ogni giocatore (winrate,
colori giocati, quanti colori per mazzo).

Nessun database, nessun server da pagare: i dati vivono in due semplici file
JSON dentro questo stesso repository (`data/players.json` e
`data/matches.json`), e l'Elo viene ricalcolato al volo nel browser ogni
volta che qualcuno apre il sito.

> Nota: **il sito pubblicato è in inglese** (per essere facilmente
> condivisibile con chiunque nel gruppo). Questo file README, che è la tua
> guida personale per pubblicarlo e mantenerlo, resta in italiano.

## Come si gestisce un torneo

La pagina **New Tournament** ha due modalità: **Run a tournament** (il torneo
si gestisce dal vivo, è quella predefinita) e **Record a finished one** (per
registrare un torneo già giocato).

### Run a tournament (draft dal vivo)

1. **Setup**: nomi dei giocatori, numero di round, minuti per round (a scatti di
   5). Con più di 8 giocatori vengono creati più tavoli (preferibilmente pari,
   es. 14 = 8+6; a richiesta tavoli da 10) e scegli se ai round 2 e 3 si può
   giocare contro persone di un altro tavolo.
2. **Conferma dei nomi**, poi estrazione **casuale** di tavoli e posti.
3. **Draft**, poi "Draft done".
4. **Round**: **Start round** fa partire il timer. La pagina non avanza mai da
   sola, nemmeno a tempo scaduto: inserisci tutti i risultati e premi **OK**.
   Prima di far partire il round successivo puoi correggere quello precedente.
5. **Fine**: classifica, colori/splash/archetipi, **Save tournament**. Da qui
   si può ancora correggere qualsiasi risultato (**Fix a result**).

**Pairing**: al round 1 si gioca contro chi è seduto di fronte; poi svizzero,
senza rivincite finché possibile. Dal round 4, con più tavoli, tutti giocano
contro un altro tavolo (dove i numeri lo permettono) e i primi due si
affrontano. Con giocatori dispari c'è un bye (3 punti, non conta per l'Elo e
non compare nello storico). Classifica del torneo: 3 punti la vittoria, 1 il
pareggio, poi OMW%, GW%, OGW%.

**Tempo scaduto**: la pagina suona, e sul computer mostra anche una notifica
(consenti le notifiche al primo **Start round**). La pagina deve restare aperta;
sul telefono lo schermo resta acceso finché il round è in corso.

Il torneo in corso resta salvato **solo nel browser da cui lo gestisci**, che
deve avere il token (o la password) in Impostazioni per poterlo salvare.

### Record a finished one

Le partite del gruppo non sono mai "una tantum": si gioca sempre in mini-tornei
di più turni (tipicamente 3) in cui ogni giocatore usa lo stesso mazzo per
tutto il torneo. Il form **Nuovo Torneo** rispecchia questo (più un **nome
del torneo** facoltativo, es. "Friday Night Magic" — se lo lasci vuoto,
ovunque il torneo viene mostrato compare solo la data):

1. **Chi ha giocato**: tocca i nomi dei giocatori già registrati; chi è nuovo
   lo aggiungi dal campo **Someone new** (viene creato automaticamente). Per
   ognuno scegli, una volta sola per tutto il torneo: **colori principali**
   (da 1 a 5, facoltativi), fino a 2 **colori di splash** (colori giocati "in
   prestito", diversi dai principali — es. mazzo Blu-Nero con uno splash di
   Bianco) e uno o più **tag di archetipo** facoltativi (Aggro, Control,
   Midrange, Combo, Reanimator...). Un mazzo può avere più tag: un
   "Reanimator-Control" si registra come **Reanimator** + **Control** (scrivi
   il primo, premi Invio, poi il secondo — oppure separali con una virgola),
   così ogni tag conta per sé nelle statistiche. Mentre scrivi, il campo
   suggerisce i tag già usati; maiuscole e minuscole vengono uniformate, i
   refusi no. La lista di partenza è in `assets/js/config.js`
   (`DEFAULT_ARCHETYPES`).
2. **Risultati**: per ogni turno scegli i due giocatori di ogni incontro e
   tocca il punteggio (2-0, 2-1, 1-1...).
3. Un solo click salva tutto il torneo in blocco (uno o due commit in tutto,
   non uno per partita).

Quello che inserisci resta salvato come **bozza** nel browser finché non salvi
il torneo (o premi **Discard draft**): puoi chiudere la pagina e riprendere.
Se il salvataggio si interrompe, ripremi **Save tournament**: non crea doppioni.

## Come funziona il calcolo dell'Elo

- Il punto di riferimento è **1000** punti Elo (modificabile in
  `assets/js/config.js`): i fondatori partono da lì, i giocatori che arrivano
  dopo ricevono una stima a fine primo torneo (vedi sotto).
- Ogni match vale come **una partita di scacchi**: chi vince guadagna punti,
  chi perde ne perde, in base alla differenza di Elo attesa.
- **Pareggio** (1-1 o 0-0): 0.5 punti a testa, nessun vincitore.
- **K-factor**: standard (32) per la maggior parte dei risultati (2-0, 2-1,
  0-2, 1-2, 1-1, 0-0). Per i risultati **corti** (1-0 / 0-1, cioè una sola
  partita giocata) il K-factor è ridotto al **90%**, perché un singolo game
  è meno rappresentativo di un Bo3 completo.
- **Nuovi giocatori** (chi entra dopo il primo torneo del gruppo): durante il
  loro primo torneo non hanno un Elo. A fine torneo ricevono un livello
  **stimato** dai loro risultati, tenendo conto della forza degli avversari
  incontrati e "tirando" il valore verso 1000 (3 partite dicono poco). Fino al
  secondo torneo il valore è **provvisorio** e il sito mostra il badge
  **new ±100**; dal secondo torneo in poi sono giocatori normali. I veterani
  che li affrontano vengono aggiornati contro questo livello stimato, non
  contro un 1000 "alla cieca": perdere contro un principiante fa perdere
  poco, batterlo fa guadagnare poco (e viceversa per un principiante forte).
  I **fondatori** (chi ha giocato il primissimo torneo) partono da 1000 e
  sono valutati partita per partita. L'incertezza e la forza del "tirare
  verso 1000" si regolano con `NEW_PLAYER_PRIOR_SD` in `assets/js/config.js`.
- L'Elo **non è salvato da nessuna parte**: viene ricalcolato da zero ogni
  volta, rigiocando tutto lo storico partite in ordine di data. Questo
  significa che classifica e statistiche sono sempre coerenti, anche se
  correggi un risultato passato.

## Struttura del progetto

```
index.html          → Classifica generale, podio, andamento, record e colori del gruppo
players.html         → Elenco giocatori + form per aggiungerne di nuovi
player.html          → Statistiche individuali (?id=...)
head-to-head.html     → Scontri diretti tra due giocatori (?a=id&b=id)
archetypes.html       → Statistiche globali sugli archetipi (occorrenze + winrate)
tournaments.html      → Elenco di tutti i tornei, con classifica finale e dettaglio turno per turno
new-tournament.html   → Torneo dal vivo, oppure registrazione di uno già giocato
settings.html        → Password di gruppo o token GitHub (solo per chi inserisce i dati)
assets/css/style.css  → Stile del sito
assets/js/config.js   → Impostazioni del gruppo e parametri Elo
assets/js/elo.js      → Motore Elo e statistiche
assets/js/app.js      → Parti comuni: intestazione, caricamento e salvataggio dati
assets/js/pages.js    → Contenuto delle pagine
assets/js/insights.js → Forma recente, serie, record, avversari e rivalità
assets/js/planner.js  → Torneo dal vivo: posti, round, timer, classifica
assets/js/swiss.js    → Regole: tavoli, pairing svizzeri, spareggi
assets/js/alerts.js   → Suono, notifica sul computer, schermo acceso
assets/js/new-tournament.js → Registrazione di un torneo già giocato
assets/js/tournament-form.js → Parti comuni alle due modalità (giocatori, mazzi, formato salvato)
worker/worker.js      → Servizio Cloudflare che permette agli altri di salvare i tornei con la password di gruppo (vedi sezione 3)
data/players.json     → Elenco giocatori
data/matches.json     → Storico partite
```

---

## 1. Provare il sito in locale (prima di pubblicarlo)

Il sito legge i file `data/*.json` con `fetch`, cosa che i browser **bloccano**
se apri i file `.html` direttamente col doppio click (protocollo `file://`).
Serve un piccolo server locale — bastano 10 secondi:

```bash
cd "/Users/federico/Claude/ELO Mtg"
python3 -m http.server 8000
```

Poi apri il browser su **http://localhost:8000**. Va benissimo anche
`npx serve` se preferisci Node.

In locale la scrittura (aggiungere giocatori/partite) funzionerà solo dopo
aver configurato `config.js` e un token come spiegato più sotto — altrimenti
puoi comunque modificare a mano `data/players.json` e `data/matches.json`
per fare qualche prova.

---

## 2. Pubblicare il sito su GitHub Pages (passo passo)

### Passo 1 — Crea un account GitHub (se non ce l'hai già)
Vai su [github.com](https://github.com) e registrati (gratuito).

### Passo 2 — Crea un nuovo repository
1. Clicca su **"New repository"** (in alto a destra, icona **+**).
2. Dai un nome, es. `mtg-elo-tracker`.
3. Impostalo come **Public** (necessario per GitHub Pages gratuito).
4. **Non** aggiungere README/gitignore (li abbiamo già): crea il repository vuoto.

### Passo 3 — Configura il progetto con i tuoi dati
Apri `assets/js/config.js` e modifica queste righe con il **tuo username
GitHub** e il **nome del repository** che hai appena creato:

```js
GITHUB_OWNER: "tuo-username-github",
GITHUB_REPO: "mtg-elo-tracker",
```

Puoi anche cambiare `SITE_NAME` con il nome del tuo gruppo di gioco.

### Passo 4 — Carica il progetto su GitHub
Da terminale, dentro la cartella del progetto:

```bash
cd "/Users/federico/Claude/ELO Mtg"
git init
git add .
git commit -m "Primo commit: Elo del Gruppo"
git branch -M main
git remote add origin https://github.com/TUO-USERNAME/mtg-elo-tracker.git
git push -u origin main
```

(Sostituisci `TUO-USERNAME` e `mtg-elo-tracker` con i tuoi valori reali. Se
richiesto, autenticati con le tue credenziali GitHub o un token.)

### Passo 5 — Attiva GitHub Pages
1. Sul repository, vai su **Settings → Pages**.
2. In **"Build and deployment" → "Source"** scegli **"Deploy from a branch"**.
3. In **"Branch"** scegli **`main`** e cartella **`/ (root)`**, poi **Save**.
4. Aspetta 1-2 minuti: GitHub ti mostrerà l'URL pubblico, tipo:
   `https://tuo-username.github.io/mtg-elo-tracker/`

Questo è il link da condividere con i tuoi amici: potranno vedere classifica
e statistiche, ma non modificarle (a meno che tu non dia loro un token, vedi
sotto).

### Passo 6 — Crea il tuo token GitHub (per poter inserire i dati)
Il sito pubblicato è statico: per permettere al form "Nuovo Torneo" di
salvare davvero i dati nel repository, serve un token personale che solo tu
(o chi inserisce i risultati) userà, direttamente dal browser.

1. Vai su [github.com/settings/personal-access-tokens/new](https://github.com/settings/personal-access-tokens/new).
2. In **"Repository access"** scegli **"Only select repositories"** →
   seleziona solo `mtg-elo-tracker`.
3. In **"Permissions" → "Repository permissions"** imposta **"Contents"** su
   **"Read and write"**. Lascia tutto il resto disattivato.
4. Genera il token e **copialo subito** (GitHub lo mostra una sola volta).
5. Vai sul tuo sito pubblicato → **Settings** → **Admin: GitHub token** →
   incolla il token → **Save token** → **Test connection**.

Il token resta salvato solo nel browser che stai usando in quel momento (nel
suo localStorage): se apri il sito da un altro computer o telefono dovrai
incollarlo di nuovo lì. Non condividerlo con nessuno: chi lo possiede può
modificare i dati del gruppo.
Il token è leggibile da ogni sito pubblicato sotto lo stesso indirizzo
`earthquake-27.github.io`, non solo da questo: dagli una scadenza e accesso al
solo repository.

### Passo 7 — Registra il primo torneo
1. Vai su **Nuovo Torneo**: tocca o aggiungi i partecipanti e indica i colori
   dei loro mazzi.
2. Premi **Enter results** e inserisci i match di ogni turno.
3. Ogni salvataggio crea un **commit automatico** nel repository: puoi
   sempre vedere lo storico completo delle modifiche nella scheda
   **"Commits"** di GitHub.
4. Dopo ogni salvataggio, GitHub Pages impiega di solito **10-60 secondi**
   per ripubblicare il sito con i nuovi dati: se non vedi subito
   l'aggiornamento, aspetta qualche istante e ricarica.

### Passo 8 — Condividi il link
Manda l'URL di GitHub Pages ai tuoi amici: potranno consultare classifica e
statistiche da telefono o computer, in sola lettura. Solo chi ha configurato
un token (in genere solo tu) può inserire nuovi risultati — oppure, se hai
attivato la sezione 3, chiunque conosca la **password di gruppo**.

---

## 3. Far inserire i risultati anche agli altri (senza account GitHub)

Con il solo token del passo 6, chi inserisce i dati deve avere un token
GitHub. Per far salvare i tornei a **chiunque nel gruppo**, anche senza
account GitHub, si usa un piccolo servizio gratuito su **Cloudflare**
(un "Worker", codice in `worker/worker.js`):

```
Form del sito ──(password di gruppo)──▶ Worker Cloudflare ──(token GitHub segreto)──▶ commit nel repo
```

- Il tuo token GitHub vive **solo dentro il Worker**, non nel browser di nessuno.
- Gli altri inseriscono **una volta sola** la password di gruppo in
  **Impostazioni** (resta salvata nel loro browser) e poi usano **Nuovo
  Torneo** normalmente.
- Il Worker può solo **aggiungere** tornei e giocatori (mai modificare o
  cancellare l'esistente) e controlla che i dati siano validi. Ogni
  inserimento è un normale commit: se qualcuno sbaglia o fa scherzi, lo
  annulli da GitHub (`git revert`). I commit fatti così hanno nel messaggio
  la dicitura "(via web form)".
- Se la password gira troppo, la cambi in 1 minuto da Cloudflare (passo C)
  e la ridai solo a chi vuoi.

### Passo A — Crea l'account Cloudflare (gratuito)
1. Vai su [dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up).
2. Inserisci email e password, conferma l'email che ti arriva.
3. Non serve carta di credito, né un dominio: il piano gratuito basta e
   avanza (100.000 richieste al giorno).

### Passo B — Crea il Worker
1. Nel menu a sinistra: **Compute (Workers) → Workers & Pages** →
   **Create application** → **Create Worker** (se ti propone "Start with
   Hello World!" va bene).
2. Chiamalo `mtg-elo-submit` e premi **Deploy**.
3. Premi **Edit code**: cancella tutto il codice di esempio, incolla **tutto**
   il contenuto di `worker/worker.js` e premi **Deploy** (in alto a destra).
4. Torna sulla pagina del Worker: sotto il nome trovi il suo indirizzo,
   tipo `https://mtg-elo-submit.TUO-NOME.workers.dev`. Copialo: serve al
   passo D.

### Passo C — Imposta le variabili e i segreti
Nel Worker: **Settings → Variables and Secrets → Add**. Aggiungine **6**:

| Nome | Tipo | Valore |
|---|---|---|
| `GITHUB_OWNER` | Text | `EarthQuake-27` |
| `GITHUB_REPO` | Text | `mtg-elo-tracker` |
| `GITHUB_BRANCH` | Text | `main` |
| `ALLOWED_ORIGINS` | Text | `https://earthquake-27.github.io` (l'indirizzo del sito, **senza** `/mtg-elo-tracker` e senza `/` finale). Se vuoi provare anche in locale: `https://earthquake-27.github.io,http://localhost:8000` |
| `GITHUB_TOKEN` | **Secret** | un token GitHub nuovo, creato come nel passo 6 (solo questo repository, "Contents: Read and write"); scegli una scadenza lunga (es. 1 anno) e segnati di rinnovarlo |
| `GROUP_PASSWORD` | **Secret** | la password di gruppo che scegli tu (**lunga e casuale**: il Worker non limita il numero di tentativi, e chi la conosce può aggiungere tornei) |

Premi **Deploy** per applicare le modifiche.

### Passo D — Collega il sito al Worker
1. Apri `assets/js/config.js` e metti l'indirizzo del Worker:
   ```js
   SUBMIT_URL: "https://mtg-elo-submit.TUO-NOME.workers.dev",
   ```
2. Se l'indirizzo **non** finisce con `.workers.dev` (dominio tuo), aggiungilo
   anche a `connect-src` nella riga `Content-Security-Policy` di tutte le
   pagine `.html`, altrimenti il browser blocca il salvataggio.
3. Fai commit e push (GitHub Pages si aggiorna in 1-2 minuti).

### Passo E — Prova e condividi
1. Sul sito vai su **Impostazioni** → **Group password** → incolla la
   password → **Save password**.
2. Prova a inserire un torneo da **Nuovo Torneo** e controlla il commit su GitHub.
3. Manda agli amici il link del sito e la password: devono solo fare il
   passo 1 (una volta per browser/telefono).

> **Cambiare la password**: Cloudflare → Worker → Settings → Variables and
> Secrets → `GROUP_PASSWORD` → Edit → Deploy. Chi ha la vecchia riceverà
> "Wrong group password" e dovrà inserire la nuova in Impostazioni.
> **Se non funziona**: "This site is not allowed" = `ALLOWED_ORIGINS`
> sbagliato; "Could not read data/... from GitHub" = token GitHub scaduto
> o senza permesso "Contents: Read and write" su questo repo.

---

## Suggerimenti per il futuro

- **Backup**: i tuoi dati sono già al sicuro nello storico Git — ogni
  modifica è un commit recuperabile.
- **Più persone che inseriscono risultati**: vedi la sezione 3 (password di
  gruppo, senza account GitHub). In alternativa puoi generare un token
  fine-grained per ogni persona di cui ti fidi, con "Contents: Read and
  write" solo su questo repository.
- **Modificare l'Elo iniziale o il K-factor**: cambiali in
  `assets/js/config.js`. Attenzione: essendo l'Elo ricalcolato da zero ogni
  volta, la modifica si applica retroattivamente a tutto lo storico.
- **Correggere un risultato sbagliato**: al momento va modificato a mano nel
  file `data/matches.json` su GitHub (pagina del file → matita per
  modificare → commit). Se vi serve spesso, si può aggiungere in futuro una
  pagina di modifica/cancellazione dedicata.
- **Se dopo un aggiornamento il sito sembra "vecchio"** (una pagina non
  riflette l'ultima modifica pubblicata): tutti i file `.css` e `.js` sono
  richiamati con un numero di versione in fondo all'indirizzo (es.
  `style.css?v=24`), proprio per evitare che il browser tenga in cache una
  versione superata. Se noti ancora qualcosa di vecchio, prova prima un
  hard refresh (`Cmd+Option+R` su Safari, `Cmd+Shift+R` su Chrome) — se il
  problema persiste, dillo così alzo quel numero di versione in tutte le
  pagine.
