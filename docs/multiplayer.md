# Flera spelare: inventering (B0)

Upp till fyra spelare har var sin ubåt och sin besättning i samma havsområde, med samma fartyg, djur och väder. De
hör och ser varandra under vattnet, och ubåtarna kan kollidera. Spelet är fredligt: inga vapen, korvetter eller
hotnivåer. Enspelarläget ska räkna exakt som i dag.

Det här dokumentet är inventeringen före bygget. Inget är byggt ännu. Stegen B1–B5 står sist, och de öppna
frågorna i [Risker och öppna frågor](#5-risker-och-öppna-frågor) behöver svar innan B1 börjar.

## Arkitekturen (beslutad)

- **Servern bestämmer.** En Node-process kör världen med koden i `src/sim` och `src/control`, utan grafik, i 100 Hz.
  Klienterna skickar `Order` och får ögonblicksbilder 10 gånger i sekunden över WebSocket. Klienten kör ingen egen
  fysik i multiplayer, utan ritar mellan ögonblicksbilderna. En ubåt svarar på sekunder, så fördröjningen märks
  knappt.
- **Klienterna räknar inte var för sig** (ingen lockstep). Flyttalen kan skilja i sista biten mellan plattformar
  (determinismreferensen finns per plattform), så klienter på olika processorer och i olika webbläsare skulle glida
  isär.
- **Ingen tidskomprimering och ingen paus** i multiplayer. Pausmenyn öppnas medan världen går vidare.
- **Klienten ligger kvar på GitHub Pages** och ansluter med `wss://` till den gemensamma servern hos Hetzner
  (repot `thohig-server-hetzner`, se [Servern](#servern)).

## 1. Ställen som utgår från en enda ubåt

Storleken är grov: **liten** (en kväll), **mellan** (några dagar) och **stor** (en vecka eller mer, eller många
filer).

### Simuleringen och världen (`src/sim`)

| Ställe | I dag | Ändras | Storlek |
|---|---|---|---|
| `World.sub` (`readonly sub: Simulation`) | Världen äger en ubåt och stegar den först. | `World.subs: Simulation[]`. `step()` stegar dem i indexordning, sedan fartygen och djuren. `World.sub` försvinner, eller blir `subs[0]` under övergången. | mellan |
| `World.contacts()`, `bioContacts()` | Avstånd och bäring från ubåten. | Tar ubåten som argument: `contacts(from: Simulation)`. Varje användare har en ubåt till hands. | liten |
| `World.obstacles()`, `applyContact()`, `impact()` (A5) | Fartygen nära den enda ubåten; impulsen till fartyget. | Per ubåt. Två ubåtar som stöter i samma fartyg i samma steg: impulserna läggs på i indexordning. Händelsen `collision` får ubåtens index. | liten |
| `World.checkTrawls()`, `heldBy`, `trawlClear` | En ubåt kan fastna i en trål. | Per ubåt: `heldBy` blir en lista. En trålare håller bara en ubåt åt gången. | liten |
| `World.collision` | Fartyget ubåten rör. | Per ubåt. | liten |
| `WorldEvent` | `sunk`, `snagged`, `freed`, `collision`. | `snagged`, `freed` och `collision` får `sub` (index). `sunk` gäller alla. | liten |
| `World.addLife` | Djuren får ubåtens `acousticGround`. | Områdets: alla ubåtar har samma område och samma rutnät (`areaAcousticGround(area)` finns redan). | liten |
| Kollision mellan ubåtar | Finns inte. | Ny: varje ubåts kontaktpunkter mot de andra ubåtarnas skrov (en cylinder med torn, inte fartygets prisma), med samma fjäder, dämpare och friktion som i A5. Se [öppna frågor](#5-risker-och-öppna-frågor). | mellan |
| `Simulation` | En ubåt med sina delsystem. | Ingen ändring: varje ubåt är en egen `Simulation`. Varje ubåt får egen startpunkt (`InitialConditions`). | – |

### Kontrollen (`src/control`)

| Ställe | I dag | Ändras | Storlek |
|---|---|---|---|
| `Controller` | Skapar sin `World` i konstruktorn och stegar den i mitten av `step()`: först order, manöver och ställdon, sedan `world.step()`, sedan `plant`, `watchWorld`, `sonar` och `radar`. | `step()` delas i `beforeStep()` och `afterStep()`. Med en egen värld (enspelare, testerna) gör `step()` som i dag: `beforeStep`, `world.step`, `afterStep`. Med en delad värld stegar rummet: alla `beforeStep`, `world.step`, alla `afterStep`. Konstruktorn tar en valfri `World`. | mellan |
| `Controller.watchWorld()` | Läser alla händelser. | Läser bara händelserna för sin ubåt (`e.sub`), och `sunk` för alla. Världen delar ut händelserna per ubåt i stället för `drainEvents()`. | liten |
| `Controller.watchCollision()` | Varnar för fartyg som kommer nära. | Också för andra ubåtar nära på samma djup. | liten |
| `Controller.collidedWith` | Det första fartyget ubåten kolliderade med. | Oförändrad, per ubåt. | – |
| `Sonar` (`hear`, `ping`, `shadowed`) | Hör fartygen (`world.contacts()`) och djuren. | Också de andra ubåtarna, med `subSourceLevel` och sonarekvationen, klassade som ubåt (B2). Pingen ger ekon från dem. Skuggan, bottenekot och skiktet är områdets och gäller alla. | mellan |
| `Radar` | Ser fartygen innanför radarhorisonten. | Också andra ubåtars torn i ytläge och master över vattnet (B2). | liten |
| `Crew`, `Conn`, `TrimAssist`, `Hover`, `Ascent`, `PlantWatch`, `Autopilot` | Per kontroller och ubåt. | Ingen ändring: de läser sin egen `Simulation`. `TrimAssist` (skyddsnätet) ser fartygen men inte andra ubåtar; med kollision mellan ubåtar kan det behövas en varning. | – |
| `Patrol` | Klockan, ljuset (`World.night`), ny trafik och distansen. | Delas. Klockan, ljuset och trafiken hör till världen (`PatrolClock` i rummet). Distansen och resultatet (`PatrolTally`, som i dag ligger i `ui/menuScreens.ts` och flyttas till kontrollen) hör till varje spelare. | mellan |
| `Missions` | Ett uppdrag åt gången för spelaren. | Ett eget uppdrag per spelare (enklast), eller gemensamma. Se [öppna frågor](#5-risker-och-öppna-frågor). | liten (per spelare) |
| `Controller.periscopeExposure`, `bridgeManned`, `selfHandled` | Per ubåt. | Ingen ändring. | – |
| `areas.ts` (`starts`, `patrol.meeting`, `depot`) | Ett startläge per val. | Fyra startpunkter per startval, med fritt vatten och avstånd mellan ubåtarna. Testas mot terrängen som trafiken. | liten |

### Spelet (`src/game`)

| Ställe | I dag | Ändras | Storlek |
|---|---|---|---|
| `GameSession` | En `Simulation`, en `Controller`, `Patrol` och `Missions`. Stegar allt. | Enspelare oförändrad. Ny `Room` (i `src/control`, utan DOM, används av servern): `World`, upp till fyra `Controller`, klockan, trafiken och uppdragen, och `step()` i fast ordning. `GameSession` kan bli ett rum med en ubåt, men bara om determinismen står still (se avsnitt 4). | mellan |
| `wiring.ts` (`audioInput`, `effectsInput`, `nearestShip`) | Läser `GameSession` och simuleringen direkt. | Läser en `BoatView` (se nedan). Närmaste fartyg eller ubåt för ljudet. | mellan |
| `tips.ts` | Läser sonaren och telemetrin, skriver i loggen. | Läser `BoatView`. I multiplayer skriver klienten tipsen i sin egen logg. | liten |
| `controlRoomFeed.ts` | Läser loggraderna och simuleringen (vatten, dörrar). | Läser `BoatView`. | liten |
| `app.ts` | Kopplar `GameSession` till vyer, ljud, meny och `FixedStepLoop`. | Två källor: en lokal session (stegas av `FixedStepLoop`) eller en anslutning (stegas inte, får ögonblicksbilder). Pausen stoppar inte världen i multiplayer. | stor |
| `flow.ts` | `menu`, `playing`, `paused`, `ended`. | `lobby` tillkommer, och `paused` stoppar inte världen i multiplayer. | liten |

### Gränssnittet, ljudet och grafiken

Grafiken (`src/render`) och ljudet (`src/audio`) läser redan bara rena tillstånd (`RenderState`, `AudioInput`) och
behöver bara mer i dem. Gränssnittet (`src/ui`) läser däremot `Controller` och `Simulation` direkt.

| Ställe | I dag | Ändras | Storlek |
|---|---|---|---|
| `ui/helm/` (`index.ts`, `panels.ts`), `instruments.ts`, `navPanel.ts`, `views.ts` | Läser `ctrl.sim.telemetry()`, `sim.y`, `setpoints`, `ap`, `duty()`, `conn.plan()`, `crewSpeed()`, `sonar.contacts`, `radar.echoes`, tankarna, `sim.commands` och `sim.actuators`. | Läser en `BoatView`: ett gränssnitt med det gränssnittet behöver. I enspelare byggs den ur `Controller` och `Simulation` (exakt det som visas i dag), i multiplayer ur ögonblicksbilden. Ordrarna går som i dag genom `submit`, som i multiplayer skickar dem till servern. | stor |
| `keyboard.ts`, `button.ts` | Bara `submit`. | Ingen ändring. | – |
| `render/scene.ts` (`RenderState`) | En ubåt (`position`, `quaternion`, roder, master) och `vessels`. | `others`: de andra ubåtarna, med läge, orientering, master och propeller, ritade med `submarineModel.ts`. Bara så långt sikten och diset räcker, och i periskopet och på bryggan när tornet eller masterna är över ytan. | mellan |
| `render/vessels.ts`, `render/life.ts` | Fartygen och djuren ur `World`. | Oförändrade: de får tillstånden ur ögonblicksbilden. | – |
| `render/cutaway.ts`, `render/controlRoom.ts` | Den egna ubåten. | Ingen ändring: de visar bara den egna. | – |
| `audio/` | Den egna ubåten och närmaste fartyg. | Närmaste andra ubåt hörs som ett fartyg (propellern). | liten |
| Menyn (`menuScreens.ts`) | Fritt spel. | "Flera spelare": skapa rum, gå med via kod, lobbyn och Starta. Resultatskärmen visar alla spelare. | mellan |

### Testerna

`ScenarioSession` (`tests/scenarios.ts`) och determinismtestet bygger en `Controller` med egen värld och anropar
`step()`. De ändras inte. Nya tester gäller `Room`: två och fyra ubåtar som hör varandra, kollision mellan ubåtar
och en determinismkörning med fyra ubåtar, två gånger.

## 2. Datamodellen

```ts
class World {
  readonly subs: Simulation[];          // index 0 i enspelare
  readonly vessels: Vessel[];
  readonly creatures: Creature[];
  night: boolean;
  step(dt): void;                       // ubåtarna i indexordning, sedan fartygen och djuren
  contacts(from: Simulation): Contact[];
  eventsFor(sub: number): WorldEvent[]; // händelserna per ubåt, och de gemensamma
}

class Controller {
  constructor(sim: Simulation, world?: World); // utan world: en egen, som i dag
  beforeStep(): void;  // kön, manövern, ställdonen
  afterStep(): void;   // maskinen, världens händelser, sonaren, radarn, skyddsnätet
  step(): void;        // beforeStep + world.step + afterStep, bara med egen värld
}

class Room {           // src/control/room.ts, ingen DOM; servern och testerna
  readonly world: World;
  readonly players: { id: string; name: string; ctrl: Controller; missions: Missions; tally: PatrolTally }[];
  readonly clock: PatrolClock; // ljuset och den nya trafiken
  step(): void;        // alla beforeStep, world.step, alla afterStep, klockan, uppdragen
}
```

- **Ägare:** händelserna (`collision`, `snagged`, `freed`) har ubåtens index. Kontakter i sonaren och ekon i pingen
  har `vesselId`; en annan ubåt får ett eget id (`sub-1`) och klassningen `ubåt`.
- **Ordningen är fast**, så att ett rum är deterministiskt: spelarna i den ordning de gick med, deras order i den
  ordning servern tog emot dem, verkställda i början av nästa tidssteg som i dag.
- **En spelare som lämnar** behåller sin ubåt, som besättningen sköter (`crewTakesAll`). Kommer spelaren tillbaka
  inom en minut tar den över igen.

## 3. Protokollet

JSON över WebSocket, med `permessage-deflate`. Varje meddelande har `type`.

**Klienten till servern**

| `type` | Innehåll |
|---|---|
| `hello` | protokollversion, och återanslutningens nyckel om den finns |
| `create` | område, startval, ljus, sjögång, uppdrag |
| `join` | rummets kod |
| `start` | (bara den som skapade rummet) |
| `order` | `seq` och `Order`, som `submit` i dag |
| `leave` | – |

**Servern till klienten**

| `type` | Innehåll |
|---|---|
| `welcome` | spelarens slumpade namn och återanslutningens nyckel |
| `room` | koden, spelarna, valen, vem som skapade rummet |
| `started` | spelarens index, startvalen och det som inte ändras (område, fyrar, fartygens och djurens definitioner) |
| `snap` | ögonblicksbilden, 10 gånger i sekunden |
| `log` | nya loggrader för den här spelaren, med kvittona (`seq`) |
| `ended` | allas resultat |
| `error` | en text på svenska |

**Ögonblicksbilden** (uppmätt med en session på Västerhavet, Östersjön och Atlanten efter fem minuter):

| Del | Innehåll | JSON |
|---|---|---|
| Den egna ubåten | `Telemetry` (läge, orientering, djup, farter, tankar, avdelningar, el, luft) | ~2,7 KB |
| | manövern: `plan()`, `crewSpeed()`, börvärden, `ap`, vem som sköter vad | ~0,3 KB |
| | sonarens kontakter, ekon och radarekon | 0,2–0,6 KB |
| Världen | fartygen (läge, kurs, fart, sjunker), ~70 byte styck | 0,2–0,7 KB |
| | djuren, ~120 byte styck | 0,1–0,4 KB |
| De andra ubåtarna | läge, orientering, master, propeller, ~150 byte styck, bara de spelaren kan veta om | 0–0,5 KB |

Det blir **~4–5 KB per spelare och bild**, alltså 40–50 KB/s per spelare med 10 bilder i sekunden och ungefär
0,2 MB/s för ett fullt rum. Ett rum som pågår dygnet runt en hel månad skickar ~0,5 TB, mindre efter komprimering.
Det är långt under trafikvaktens gränser (5 TB varnar, 15 TB stoppar). Räcker det inte går det att skicka
`Telemetry` som skillnader eller binärt.

**Fusk:** ögonblicksbilden har de andra ubåtarna bara när spelaren kan veta om dem: i sonaren (som kontakter,
med bäring men utan läge), synliga från periskopet eller bryggan, eller nära nog att synas under vattnet.

**Mellan bilderna:** klienten ritar 100–150 ms efter den senaste bilden och interpolerar läge (linjärt) och
orientering (slerp) för den egna ubåten, de andra, fartygen och djuren mellan de två senaste bilderna. Instrumenten
visar den senaste bilden. Propellerns vinkel och vågorna räknas i klienten (vågorna är en ren funktion av tiden).
En order kvitteras när servern har svarat med loggraden.

## 4. Enspelarläget förblir oförändrat

- **Samma kod, samma ordning.** Med en egen värld gör `Controller.step()` exakt det den gör i dag: först det som nu
  står före `world.step()`, sedan `world.step()`, sedan resten. `World.step()` med en ubåt stegar den först, sedan
  fartygen och djuren, som i dag. Delningen i `beforeStep` och `afterStep` flyttar ingen beräkning.
- **Inget `+ 0`.** Det som bara gäller flera ubåtar (andra ubåtar i sonaren, kollision mellan ubåtar) ligger i en
  `if` eller en tom lista, så att flyttalen räknas i samma ordning som förut (CLAUDE.md, Terrängens skugga).
- **Beviset:** determinismtestet (`tests/long/determinism.long.test.ts`) ska ge exakt samma hashar som före B1, utan
  `npm run update-determinism`. Alla tester ska gå igenom utan ändrade gränser. Ett nytt test kör samma situation som
  ett `Room` med en ubåt och som en `Controller` med egen värld och jämför hasharna.

## 5. Risker och öppna frågor

**Öppna frågor (behöver ditt svar):**

1. **Uppdragen:** ett eget per spelare (enklast, inget att tävla om), eller gemensamma som den första som klarar
   tar?
2. **Kollision mellan ubåtar:** ger den läckor som mot ett fartyg, eller bara en stöt? Prompten säger
   kontaktmodellen från A5, men den behöver en ny form (två cylindrar), och impulsen går åt båda håll i samma steg.
   Enklast: varje ubåt ser de andras skrov frusna från förra steget, som fartygen.
3. **Startpunkter:** fyra fasta per startval, eller samma punkt med 500 m mellan ubåtarna i en rad?
4. **Resultatet:** en tabell med alla (tid, distans, uppdrag), eller som i dag för var och en?
5. **Utläggningen när någon spelar:** pågående patruller bryts när servern startar om. Ska den vänta tills
   `"rum":0` (som reläet för Midsommarnattens tjuv), eller lägga ut direkt och låta patrullerna brytas (som Kille
   inte behöver, eftersom borden sparas)?
6. **Namnen:** slumpade (de gemensamma reglerna), till exempel fartygsnamn som "U Sälen"?

**Risker:**

- **Gränssnittet är det största arbetet.** `BoatView` rör `app.ts`, `helm/`, `navPanel.ts`, `instruments.ts` och
  `views.ts`. Görs det i ett steg innan nätverket kommer, kan enspelarläget prövas med alla befintliga tester.
- **Processorn på servern.** Ett helt spelsteg (kontroll, värld, sonar, patrull) tog 46–134 µs per ubåt på en
  M-dator (lugnt hav till grov sjö), alltså ungefär 5 % av en kärna för ett rum med fyra ubåtar. CX23 har två
  delade vCPU, troligen 2–3 gånger långsammare per steg: 10–15 % av en kärna per rum. Med `CPUQuota` 75 % ryms
  några rum, och gränsen för antal rum sätts efter mätningar med robotklienter på servern, som Ormtornet gjorde.
  De andra spelen ska inte märka det.
- **Ett steg som tar för lång tid.** Hinner servern inte 100 steg i sekunden går världen långsammare för alla.
  Servern loggar tiden per steg och varnar över 2 ms; den kan hellre ta färre steg och låta tiden gå långsammare
  än stega ikapp i en klump.
- **Determinism i rummet** behövs bara för testerna (servern är ensam om att räkna). Ordningen på order från olika
  spelare i samma steg är fast i den ordning servern tog emot dem.
- **Minnet:** terrängens rutnät är högst 400 rutor à 65 × 65 flyttal (~7 MB) per område och delas av alla ubåtar och rum i samma område; resten är några MB per rum. Ett
  `MemoryMax` på 512 MB bör räcka men mäts först.
- **Fördröjningen:** 10 bilder i sekunden plus nätet ger ~150–250 ms innan en order syns. Ubåten svarar på
  sekunder, men kompassen och telegrafen ska visa det beordrade direkt (som i dag), inte vänta på servern.

## Servern

Ubåtssim blir det fjärde spelet på den gemensamma servern i `thohig-server-hetzner` (CX23 i Helsingfors, 2 delade
vCPU, 4 GB, Node 22 och Caddy 2.6), efter mönstret från Kille och Ormtornet. Allt i serverrepot och på servern
görs först när du sagt ja.

- **I serverrepot:**
  - En ledig port i portlistan, troligen 8801 (8800 är reserverad för närvaron).
  - Vägen `/ubatssim*` i `caddy/Caddyfile` och i kopian i `cloud-init.yaml`. Läggs ut med `caddy/installera.sh`
    när ingen spelar, gärna långt innan spelet är klart, eftersom varje omladdning bryter alla spelares
    förbindelser.
  - `ubatssim` i `TJANSTER` i `trafik/servertrafik` och i `trafik/installera.sh`.
  - Hälsoadressen `/ubatssim/halsa` i `tyst()` i `caddy/installera.sh`.
  - Tabellerna i `docs/gemensam-server.md`.
- **I ubåtssim:**
  - `server/`: Node och TypeScript med `ws`, utan Three.js och DOM (ESLint håller gränsen). Lyssnar på
    `127.0.0.1:8801`.
  - De gemensamma reglerna: bara `Origin: https://thohig.github.io`, gränser per IP-adress för förbindelser och nya
    rum per timme (IPv6 per /64), `X-Forwarded-For` bara från 127.0.0.1, inga konton, slumpade namn, ingen fritext
    mellan spelare, IP-adresser bara i minnet och inget på disk.
  - `/ubatssim/halsa` svarar utan att ändra något, med `"rum":0` när ingen spelar.
  - `deploy/ubatssim.service`: `DynamicUser`, `MemoryMax`, `CPUQuota` (förslag 75 %, kanske `CPUWeight`),
    `IPAccounting=yes`, `Restart=always` och systemds skydd.
  - `deploy/installera.sh`, som går att köra igen och inte rör Caddy eller `ufw`.
  - `deploy/ubatssim-deploy`, ett tvingat kommando för utläggningsnyckeln, som lägger tillbaka förra versionen om
    den nya inte svarar inom 15 s.
  - Ett jobb i Pages-arbetsflödet som skickar servern över SSH, före sidan när protokollet ändras. Hemligheterna
    `UBATSSIM_SSH_HOST`, `UBATSSIM_SSH_KEY`, `UBATSSIM_SSH_KNOWN_HOSTS` och serverns adress till Vite-bygget. Inget
    av det i koden.
  - En kort `docs/gemensam-server.md` som hänvisar till serverrepot.
- **Om servern ligger nere** fungerar enspelarläget som vanligt, och "Flera spelare" säger att servern inte svarar.

## Stegen efter B0

- **B1. En ubåt blir flera, i enspelarläget:** `World.subs`, `Controller.beforeStep`/`afterStep`, `Room`,
  händelser per ubåt och klockan i världen. Determinismreferensen ändras inte.
- **B2. Ubåtarna med varandra:** sonaren, pingen och radarn mellan ubåtarna, kollision mellan ubåtar, de andra
  ubåtarna i grafiken. Tester med två och fyra ubåtar och en determinismkörning med fyra.
- **B3. Servern:** `server/`, rummen, protokollet, de gemensamma reglerna, återanslutning inom en minut, tester
  med fyra påhittade klienter i samma process.
- **B4. Klienten:** `BoatView`, anslutningen, menyn och lobbyn, interpoleringen, resultatet för alla, e2e med en
  lokal server och två flikar.
- **B5. Utläggningen:** ändringarna i serverrepot, `deploy/` och jobbet i GitHub Actions, efter ditt ja för varje
  del.

Klart när fyra spelare i olika webbläsare kör samma patrull via `/ubatssim` på den gemensamma servern och hör och
ser varandra, de andra spelen inte märker det, enspelarläget har samma determinismreferens och alla tester går
igenom.
