# Flera spelare: inventering (B0)

Spelet blir **en gemensam spelvärld** på servern. Högst fyra spelare har var sin ubåt och sin besättning i samma
havsområde, med samma fartyg, djur, ljus och väder. De hör och ser varandra under vattnet, och ubåtarna kan
kollidera. Spelet är fredligt: inga vapen, korvetter eller hotnivåer.

Det här dokumentet var inventeringen före bygget och följer det nu. B1–B4 är klara: flera ubåtar i en värld som hör, ser och kan kollidera med varandra, omröstningen, servern med protokollet, och sidan som spelar genom servern. B5, utläggningen: servern är klar (vägen i Caddy, trafikvakten och tjänsten, 2026-12-16), och kvar är hemligheterna på GitHub och en push. Stegen B1–B5 står sist. Därefter ett förslag på [delad skärm](#delad-skärm-förslag-december-2026) med två iPhones som handkontroller.

## Besluten (december 2026)

- **Bara världen.** Det finns inget lokalt enspelarläge i spelet längre: den som spelar går med i den gemensamma
  världen, också ensam. Svarar servern inte går det inte att spela, och menyn säger det. Demon bakom startsidan och
  testerna räknar fortfarande lokalt med en egen värld.
- **Högst fyra spelare.** Den femte får beskedet att världen är full.
- **Startpunkten är alltid nära en annan ubåt** (förslag: 300–600 m tvärs, i ytläge, i vatten djupt nog och fritt
  från fartyg). Är ingen annan där blir det områdets första startläge.
- **Omröstning om miljön.** En spelare föreslår ett annat område, ljus eller sjögång. Säger mer än hälften av
  spelarna ja inom 60 s byts miljön för alla: världen byggs om, och ubåtarna placeras om nära varandra i det nya
  läget. Ensam spelare byter direkt.
- **Kollision mellan ubåtar ger läckor**, som mot ett fartyg: hålet räknas ur energin (`collisionHole`), och båda
  ubåtarna får var sitt.
- **Slumpade namn**, till exempel "U Sälen", unika i världen. Inga konton och ingen fritext mellan spelare.
- **Utläggningen väntar tills ingen spelar.** Världen finns bara i minnet, så en omstart tar bort ubåtarna.
  Utläggningen väntar därför tills hälsoadressen svarar `"rum":0`, som reläet för Midsommarnattens tjuv.
- **Inga uppdrag, inga resultat och inget slut på patrullen.** De togs bort ur spelet före B1. Klockan, den nya
  trafiken och depåfartyget finns kvar och hör till världen.

## Arkitekturen (beslutad)

- **Servern bestämmer.** En Node-process kör världen med koden i `src/sim` och `src/control`, utan grafik, i 100 Hz.
  Klienterna skickar `Order` och får ögonblicksbilder 10 gånger i sekunden över WebSocket. Klienten kör ingen egen
  fysik i multiplayer, utan ritar mellan ögonblicksbilderna. En ubåt svarar på sekunder, så fördröjningen märks
  knappt.
- **Klienterna räknar inte var för sig** (ingen lockstep). Flyttalen kan skilja i sista biten mellan plattformar
  (determinismreferensen finns per plattform), så klienter på olika processorer och i olika webbläsare skulle glida
  isär.
- **Ingen tidskomprimering och ingen paus.** Menyn (☰) öppnas medan världen går vidare.
- **Världen står still när ingen spelar** (förslag): den stegas inte utan spelare och ligger kvar i minnet tills
  servern startar om. Den första som kommer efter en omstart får en ny värld i Västerhavet.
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
| Kollision mellan ubåtar | Finns inte. | Ny: varje ubåts kontaktpunkter mot de andra ubåtarnas skrov (en cylinder med torn, inte fartygets prisma), med samma fjäder, dämpare och friktion som i A5. Varje ubåt ser de andras skrov frusna från förra steget, som fartygen. Ger läckor i båda (`collisionHole`). | mellan |
| `Simulation` | En ubåt med sina delsystem. | Ingen ändring: varje ubåt är en egen `Simulation`. En ny ubåt får sin startpunkt nära en annan (`InitialConditions`). | – |
| Byte av miljö | Området, ljuset och sjögången väljs när spelet startar. | Världen byggs om med det nya området och den nya sjögången; ubåtarna byggs om i nya startlägen med sin besättning och sina inställningar. Ljuset ensamt byter bara `World.night` och klockan. | mellan |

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
| `Patrol` | Klockan, ljuset (`World.night`), ny trafik och depåfartyget. | Hör till världen och stegas en gång, inte per spelare. | liten |
| `Controller.periscopeExposure`, `bridgeManned` | Per ubåt. | Ingen ändring. | – |
| `areas.ts` (`starts`, `depot`) | Startlägen per område. | En funktion som ger en startpunkt nära en given ubåt: fritt vatten, djupt nog, inte nära fartyg eller andra ubåtar. Testas mot terrängen som trafiken. | liten |

### Spelet (`src/game`)

| Ställe | I dag | Ändras | Storlek |
|---|---|---|---|
| `GameSession` | En `Simulation`, en `Controller` och `Patrol`. Stegar allt. | Blir kvar för demon bakom startsidan. Ny `SharedWorld` (i `src/control`, utan DOM, används av servern och testerna): `World`, upp till fyra `Controller`, klockan och trafiken, omröstningen och `step()` i fast ordning. | mellan |
| `wiring.ts` (`audioInput`, `effectsInput`, `nearestShip`) | Läser `GameSession` och simuleringen direkt. | Läser en `BoatView` (se nedan). Närmaste fartyg eller ubåt för ljudet. | mellan |
| `tips.ts` | Läser sonaren och telemetrin, skriver i loggen. | Läser `BoatView`. I multiplayer skriver klienten tipsen i sin egen logg. | liten |
| `controlRoomFeed.ts` | Läser loggraderna och simuleringen (vatten, dörrar). | Läser `BoatView`. | liten |
| `app.ts` | Kopplar `GameSession` till vyer, ljud, meny och `FixedStepLoop`. | Spelet går genom en anslutning (stegas inte, får ögonblicksbilder); bara demon bakom startsidan stegas lokalt. Menyn stoppar inte världen. | stor |
| `flow.ts` | `menu`, `playing`, `paused`, `ended` (ubåten förlorad). | `connecting` tillkommer, `paused` blir menyn ovanpå en värld som går vidare, och från `ended` går spelaren med igen med en ny ubåt. | liten |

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
| Menyn (`menuScreens.ts`) | Fritt spel: område, ljus, sjögång och startläge. | "Till sjöss" ansluter till världen. Valen av område, ljus och sjögång blir ett förslag till omröstning (☰ → Byt miljö), och de andras förslag visas med Ja och Nej. Spelarna i världen med sina namn. | mellan |

### Testerna

`ScenarioSession` (`tests/scenarios.ts`) och determinismtestet bygger en `Controller` med egen värld och anropar
`step()`. De ändras inte. Nya tester gäller `SharedWorld`: två och fyra ubåtar som hör varandra, kollision mellan
ubåtar med läckor, startpunkten nära en annan ubåt, omröstningen och bytet av miljö, och en determinismkörning med
fyra ubåtar, två gånger.

## 2. Datamodellen

```ts
class World {
  readonly subs: Simulation[];          // index 0 med egen värld (demon, testerna)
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

class SharedWorld {    // src/control/sharedWorld.ts, ingen DOM; servern och testerna
  readonly world: World;
  readonly players: { id: string; name: string; ctrl: Controller }[]; // högst fyra
  readonly patrol: Patrol;      // klockan, ljuset, den nya trafiken och depåfartyget
  vote: Vote | null;            // förslaget, vem som sagt ja och nej, när det går ut
  join(id: string): Player;     // en ny ubåt nära en annan, ett slumpat namn
  leave(id: string): void;
  propose(id: string, env: Environment): void;
  answer(id: string, yes: boolean): void;
  step(): void;        // alla beforeStep, world.step, alla afterStep, klockan, omröstningen
}
```

- **Ägare:** händelserna (`collision`, `snagged`, `freed`) har ubåtens index. Kontakter i sonaren och ekon i pingen
  har `vesselId`; en annan ubåt får ett eget id (`sub-1`) och klassningen `ubåt`.
- **Ordningen är fast**, så att världen är deterministisk: spelarna i den ordning de gick med, deras order i den
  ordning servern tog emot dem, verkställda i början av nästa tidssteg som i dag.
- **En spelare som tappar förbindelsen** behåller sin ubåt i en minut, och besättningen sköter den
  (`crewTakesAll`). Kommer spelaren tillbaka inom minuten tar den över igen; annars tas ubåten bort och platsen blir
  ledig. En spelare som lämnar via menyn tas bort direkt.
- **En förlorad ubåt** (skrovet kollapsar, för mycket vatten inne) sjunker och tas bort efter en stund. Spelaren får
  skärmen `lost` och kan gå med igen med en ny ubåt nära en annan.
- **Slumpen** (namnen, startpunkten) dras på servern utanför simuleringen och skickas in som vanliga värden, så att
  `src/sim` och `src/control` förblir utan `Math.random()`.

## 3. Protokollet

JSON över WebSocket, med `permessage-deflate`. Varje meddelande har `type`.

**Klienten till servern**

| `type` | Innehåll |
|---|---|
| `hello` | protokollversion, och återanslutningens nyckel om den finns |
| `join` | – (gå med i världen) |
| `order` | `seq` och `Order`, som `submit` i dag |
| `propose` | område, ljus och sjögång |
| `answer` | ja eller nej till förslaget |
| `leave` | – |

**Servern till klienten**

| `type` | Innehåll |
|---|---|
| `welcome` | spelarens slumpade namn och återanslutningens nyckel |
| `world` | spelarna (namnen), miljön och det som inte ändras (område, fyrar, fartygens och djurens definitioner); också efter ett byte av miljö |
| `joined` | spelarens index och ubåtens startläge |
| `snap` | ögonblicksbilden, 10 gånger i sekunden |
| `log` | nya loggrader för den här spelaren, med kvittona (`seq`) |
| `vote` | förslaget, vem som föreslog, ja och nej hittills, tiden kvar; eller att det avgjordes |
| `lost` | ubåten gick förlorad, och varför |
| `full` | världen har redan fyra spelare |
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
0,2 MB/s för en full värld. En full värld dygnet runt en hel månad skickar ~0,5 TB, mindre efter komprimering.
Det är långt under trafikvaktens gränser (5 TB varnar, 15 TB stoppar). Räcker det inte går det att skicka
`Telemetry` som skillnader eller binärt.

**Fusk:** ögonblicksbilden har de andra ubåtarna bara när spelaren kan veta om dem: i sonaren (som kontakter,
med bäring men utan läge), synliga från periskopet eller bryggan, eller nära nog att synas under vattnet.

**Mellan bilderna:** klienten ritar 100–150 ms efter den senaste bilden och interpolerar läge (linjärt) och
orientering (slerp) för den egna ubåten, de andra, fartygen och djuren mellan de två senaste bilderna. Instrumenten
visar den senaste bilden. Propellerns vinkel och vågorna räknas i klienten (vågorna är en ren funktion av tiden).
En order kvitteras när servern har svarat med loggraden.

## 4. Den lokala räkningen förblir oförändrad

Spelet har inget enspelarläge längre, men en `Controller` med egen värld finns kvar: demon bakom startsidan,
testsituationerna och determinismtestet använder den, och den ska räkna exakt som i dag.

- **Samma kod, samma ordning.** Med en egen värld gör `Controller.step()` exakt det den gör i dag: först det som nu
  står före `world.step()`, sedan `world.step()`, sedan resten. `World.step()` med en ubåt stegar den först, sedan
  fartygen och djuren, som i dag. Delningen i `beforeStep` och `afterStep` flyttar ingen beräkning.
- **Inget `+ 0`.** Det som bara gäller flera ubåtar (andra ubåtar i sonaren, kollision mellan ubåtar) ligger i en
  `if` eller en tom lista, så att flyttalen räknas i samma ordning som förut (CLAUDE.md, Terrängens skugga).
- **Beviset:** determinismtestet (`tests/long/determinism.long.test.ts`) ska ge exakt samma hashar som före B1, utan
  `npm run update-determinism`. Alla tester ska gå igenom utan ändrade gränser. Ett nytt test kör samma situation som
  en `SharedWorld` med en ubåt och som en `Controller` med egen värld och jämför hasharna.

## 5. Risker

**Risker:**

- **Gränssnittet är det största arbetet.** `BoatView` rör `app.ts`, `helm/`, `navPanel.ts`, `instruments.ts` och
  `views.ts`. Görs det i ett steg innan nätverket kommer, kan gränssnittet prövas lokalt med alla befintliga tester.
- **Processorn på servern.** Ett helt spelsteg (kontroll, värld, sonar, patrull) tog 46–134 µs per ubåt på en
  M-dator (lugnt hav till grov sjö), alltså ungefär 5 % av en kärna för fyra ubåtar. CX23 har två delade vCPU,
  troligen 2–3 gånger långsammare per steg: 10–15 % av en kärna för en full värld. Det ryms gott i `CPUQuota` 75 %,
  och mätningar med robotklienter på servern, som Ormtornet gjorde, ska visa det. De andra spelen ska inte märka det.
- **Ett steg som tar för lång tid.** Hinner servern inte 100 steg i sekunden går världen långsammare för alla.
  Servern loggar tiden per steg och varnar över 2 ms; den kan hellre ta färre steg och låta tiden gå långsammare
  än stega ikapp i en klump.
- **Determinism i världen** behövs bara för testerna (servern är ensam om att räkna). Ordningen på order från olika
  spelare i samma steg är fast i den ordning servern tog emot dem.
- **Minnet:** terrängens rutnät är högst 400 rutor à 65 × 65 flyttal (~7 MB) per område och delas av alla ubåtar; resten är några MB. Efter ett byte av miljö släpps det gamla områdets rutnät. Ett
  `MemoryMax` på 512 MB bör räcka men mäts först.
- **Omröstningen** kan störa den som är mitt i något: bytet sker först 10 s efter beslutet, med ett besked i allas
  logg, och en spelare kan ha högst ett förslag ute åt gången och ett nytt först efter 5 minuter.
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
  - De gemensamma reglerna: bara `Origin: https://thohig.github.io`, gränser per IP-adress för förbindelser och
    förslag per timme (IPv6 per /64), `X-Forwarded-For` bara från 127.0.0.1, inga konton, slumpade namn, ingen fritext
    mellan spelare, IP-adresser bara i minnet och inget på disk.
  - `/ubatssim/halsa` svarar utan att ändra något, med `"rum":0` när ingen spelar (nyckeln som `tyst()` i serverrepot läser).
  - `deploy/ubatssim.service`: `DynamicUser`, `MemoryMax`, `CPUQuota` (förslag 75 %, kanske `CPUWeight`),
    `IPAccounting=yes`, `Restart=always` och systemds skydd.
  - `deploy/installera.sh`, som går att köra igen och inte rör Caddy eller `ufw`.
  - `deploy/ubatssim-deploy`, ett tvingat kommando för utläggningsnyckeln, som lägger tillbaka förra versionen om
    den nya inte svarar inom 15 s.
  - Ett jobb i Pages-arbetsflödet som skickar servern över SSH, före sidan när protokollet ändras. Hemligheterna
    `UBATSSIM_SSH_HOST`, `UBATSSIM_SSH_KEY`, `UBATSSIM_SSH_KNOWN_HOSTS` och serverns adress till Vite-bygget. Inget
    av det i koden.
  - En kort `docs/gemensam-server.md` som hänvisar till serverrepot.
- **Om servern ligger nere** går det inte att spela. Startsidan och demon fungerar, och "Till sjöss" säger att
  servern inte svarar.

## Stegen efter B0

- **Före B1 (klart):** uppdragen, resultatet och patrullens slut borttagna ur spelet.
- **B1 (klart). En ubåt blir flera, lokalt:** `World.subs`, `Controller.beforeStep`/`afterStep`, `SharedWorld` med
  `join`/`leave`, startpunkten nära en annan ubåt, händelser per ubåt och klockan i världen. Determinismreferensen
  ändras inte.
- **B2 (klart). Ubåtarna med varandra:** sonaren, pingen och radarn mellan ubåtarna, kollision mellan ubåtar med läckor, de
  andra ubåtarna i grafiken, omröstningen och bytet av miljö. Tester med två och fyra ubåtar och en
  determinismkörning med fyra.
  Kvar från B2: varningen när en annan ubåt kommer nära (`watchCollision`) och skyddsnätets blick på dem; de andra
  ubåtarna i spelets vy kommer med anslutningen i B4.
- **B3 (klart). Servern:** `server/`, världen, protokollet, de gemensamma reglerna, slumpade namn, återanslutning inom en
  minut, tester med fyra påhittade klienter i samma process och en femte som får `full`.
  Uppmätt: en ögonblicksbild är 4,9–5,4 KB (2,2–2,4 KB med `permessage-deflate`), alltså ~25 KB/s per spelare
  komprimerat, och en minut med fyra ubåtar tar 3,3 s processortid (~6 % av en kärna). Utöver planen: högst två
  ubåtar per IP-adress, så att ingen ensam tar alla platser, och den andra ubåten finns i ögonblicksbilden bara när den
  kan ses (över vattnet inom sikten, under vattnet inom 300 m).
- **B4 (klart). Klienten:** spelet startar inte längre lokalt; bara demon bakom startsidan räknas i sidan.
  - `BoatView` och `SessionView` (`src/control/boatView.ts`) är det gränssnittet, ljudet och tipsen läser av en ubåt;
    `Controller` och `GameSession` uppfyller dem, och i sidan `RemoteBoat` och `RemoteSession` (`src/net/mirror.ts`):
    en `MirrorSim` som aldrig stegas, med tillståndet och telemetrin ur ögonblicksbilden, och en värld vars fartyg och
    djur flyttas dit servern har dem.
  - Ritningen ligger 0,15 s efter den senaste bilden och interpolerar läget (rakt) och orienteringen (nlerp), också
    för fartygen, djuren och de andra ubåtarna. En order skickas med `seq` och syns i kön tills den kvitterats.
  - `RemoteGame` (`src/game/remoteGame.ts`): anslutningen, att gå med, återanslutning var 2:e s i upp till 55 s med
    nyckeln i minnet, `full`, `lost`, en ny miljö (en ny `RemoteSession` från nästa bild) och expertläget.
  - Menyn: Till sjöss, skärmarna `connecting`, `full`, `offline`, `change` och `change-area`, omröstningen med Ja och Nej
    och spelarna i menyn, `lost` med Gå med igen. Tidskomprimeringen är borta: världen går i en fart.
  - e2e mot en egen server (port 18801, plats för alla sidor som körs samtidigt) och ett test med två sidor.
  - Utöver planen: **botar** (`src/control/bot.ts`, `UBATSSIM_BOTS`, högst tre). De är spelare utan förbindelse i
    `SharedWorld`, med besättningen på allt och en förare som var 1,5–4:e minut (deterministiskt, den första sträckan direkt)
    ger en ny kurs mot djupt vatten, ett djup och en fart, vänder mot den närmaste spelaren när den är längre bort än
    1,5 km, ibland passerar en spelare några hundra meter tvärs om och har en mast uppe på periskopdjup (i provspelet
    var de för stilla: första sträckan efter 20–50 s, 4 knop till periskopdjupet och 2,5 km bort). Loggen, menyn och
    sjökortet säger "(bot)" eller "(spelare)" om de andra ubåtarna (`OtherBoat.bot`).
    De finns bara medan någon spelar, lämnar sin plats åt en spelare som kommer in i en full värld, kommer tillbaka när
    det finns plats, röstar inte, och räknas inte i hälsans `"rum"`, så att en utläggning inte väntar på dem.
- **B5 (servern klar). Utläggningen:**
  - Ubåtssim: `npm run server:build` (en fil med `ws`, provad utan `node_modules`), `deploy/` (tjänsten med tre
    botar, `installera.sh`, `ubatssim-deploy` och `ubatssim-byt` med timern) och jobbet `server` i Pages-arbetsflödet.
    Utöver planen: servern byts bara när ingen spelar (`"rum":0`), eftersom världen inte sparas; `ubatssim-byt`
    provades på den egna datorn mot den byggda filen (väntar, byter, lägger tillbaka en trasig version). Uppmätt
    minne: ~80 MB med fyra ubåtar.
  - Serverrepot: port 8801, vägen `/ubatssim*` (Caddyfile och `cloud-init.yaml`), `ubatssim` i trafikvakten och dess
    test, Ubåtssims hälsa i `caddy/installera.sh`, och `docs/gemensam-server.md`. `verktyg/kontrollera.sh` går igenom.
  - På servern 2026-12-16: vägen `/ubatssim*` i Caddy (när ingen spelade), trafikvakten med `ubatssim`, och tjänsten
    med `deploy/installera.sh` och en egen utläggningsnyckel. Första versionen kom genom nyckeln; utifrån svarade
    hälsan, en WebSocket från `https://thohig.github.io` gick med och fick ögonblicksbilder, en annan `Origin` fick
    403, och tjänsten använde 29 MB.
  - Kvar: hemligheterna `UBATSSIM_SERVER` och `UBATSSIM_SSH_*` på GitHub, och att repot avarkiveras före första
    pushen.

**Testerna i fas B.** De långa testerna (`tests/long/`, ~1050 s processortid av ~1300) prövar fysiken och besättningen
med en ubåt, som fas B inte ändrar så länge determinismtestet står still (1,2 s). Efter varje steg körs därför:

| Steg | Tester |
|---|---|
| Alla | lint, bygget, `npm test` och `tests/long/determinism.long.test.ts` |
| B2 | också `tests/long/collision.long.test.ts` och de nya testerna med flera ubåtar |
| B3 | också serverns tester |
| B4 | också e2e (`npm run test:e2e`) |
| B5 | publiceringen kör allt |
| Efter B5 | `test:all`, e2e och `npm run bench`, och en genomgång av fysiken |

Faller determinismtestet, har fysiken med en ubåt ändrats, och då körs `test:all` direkt.

Klart när fyra spelare i olika webbläsare är i samma värld via `/ubatssim` på den gemensamma servern, hör och ser
varandra och kan rösta om miljön, de andra spelen inte märker det, den lokala räkningen har samma
determinismreferens och alla tester går igenom.

## Delad skärm (förslag, december 2026)

Två spelare vid samma stora skärm (dator eller tv) styr var sin ubåt med var sin iPhone. Skärmen visar båda
ubåtarna sida vid sida, och en gemensam bild när de är nära varandra. Inget av det rör simuleringen:
determinismtestet står still.

### För spelarna

1. På datorn väljer man **Delad skärm** i menyn. Skärmen visar en kod och en QR-kod.
2. Varje spelare skannar QR-koden med sin iPhone (`…/ubatssim/?skarm=K7QM`). Telefonen går till sjöss som vanligt
   och kopplar sedan sin ubåt till skärmen.
3. Skärmen delas lodrätt i två halvor, en per ubåt. Varje halva har en tunn rad med namn, djup, kurs, fart och
   planraden, och de två senaste loggraderna.
4. Telefonen blir ett **kontrollbord**: skärmkontrollerna, instrumentpanelen, loggen, sjökortet och sonaren, men
   ingen 3D-vy. Sjökortet och sonaren stannar på telefonen, så att de inte avslöjar något för den andra spelaren,
   och batteriet räcker längre.
5. Vyknapparna på telefonen (Vy, Per, manöverrummet) byter vy i spelarens halva av den stora skärmen.

Det mesta finns redan: servern tar två ubåtar från samma adress (`boatsPerIp`), och `startPoint` lägger den andra
ubåten nära den första.

### Protokollet och servern

- Nya meddelanden, kontrollerade i `parseClientMessage`:
  - `{ type: 'screen' }`: en skärm ansluter utan ubåt och får `{ type: 'screenCode', code }`.
  - `{ type: 'pair', code }`: telefonen kopplar sin ubåt till skärmen efter `joined`. En skärm tar högst två ubåtar.
  - `{ type: 'view', view }`: vyn skickas vidare till skärmen. Det är ingen `Order`: vyn tillhör spelaren, inte
    simuleringen.
  - Till skärmen: `snap` och `log` märkta med ubåtens plats (0 eller 1).
- `WorldHost` håller skärmarna (koden → förbindelsen och ubåtarna) och skickar vid varje ögonblicksbild också
  `snapshotFor(ubåt)` till skärmen: två strömmar i 10 Hz, ungefär dubbla trafiken mot en spelare.
- **Skärmen ser bara det spelarna ser:** exakt samma `snapshotFor` som telefonerna, ingen nyckel, inga order.
- **Koden** gäller i 2 minuter, `pair` räknas mot gränserna per IP, och telefonen måste ha samma adress som skärmen
  (samma wifi, IPv6 samma /64). Att gissa koder blir meningslöst; en telefon på mobilnätet får gå över till wifi.
- Skärmen är ingen spelare: den räknas inte i hälsans `"rum"`, i `maxPlayers` eller av botarna.

### Sidan

- **Skärmen:** `RemoteScreen` bredvid `RemoteGame`, med två `RemoteSession` (`mirror.ts` oförändrad). `GameFlow`
  får läget `screen`, där väntan på telefonerna visar koden och QR-koden (ett litet beroende eller en egen enkel
  kodare).
- **Ritningen:** två scener på var sin canvas (`createScene` utgår redan från en behållare), så att terrängen,
  vattnet och effekterna följer var sin ubåt också långt isär. Det kostar dubbla buffertar och två terrängworkers;
  mät med `?perf` mot `docs/prestanda.md`. En renderare med `setScissor` och delad terräng kan komma senare, men
  terrängens rutnät, havsytans ram och effekterna utgår i dag från en ubåt. `setSafeArea` och manöverrummets
  synvinkel räknas för halva bredden.
- **Telefonen:** `body.controller` döljer `#scene` och slutar rita. Gränssnittet läser redan bara `BoatView`.
  Talsyntesen och loggens ljud spelas i telefonen, så att varje spelare hör sin egen besättning.
- **Ljudet på skärmen:** båda ubåtarnas omgivningsljud, `soundLevels()` en gång per ubåt, panorerade åt vänster och
  höger.

### Gemensam kamera

När båda ubåtarna syns från samma kamera slås halvorna ihop till en bild.

- **När:** båda spelarna har yttervyn (periskopet och manöverrummet är personliga; byter en dit delas skärmen
  igen), och en kamera kan visa båda tydligt, beroende på mediet där kameran står:
  - **I luften** inom ungefär 400 m. Längre bort blir ubåtarna för små, fast diset släpper igenom dem.
  - **Under vattnet** ur samma vattendimma som scenen ritar med (`fog.density` i `environment.ts`, ~0,008–0,02, alltså
    några tiotal till drygt hundra meter): gränsen där dimman släpper igenom ungefär halva kontrasten. Halvorna
    slås ihop tidigare i klart dagsvatten än på natten och i dimma, som spelarna själva skulle se det.
  - **En i ytläge och en neddykt:** kameran står vid mittpunkten, och syns inte båda därifrån förblir skärmen delad.
- **Hysteres:** ihop under 80 % av gränsen, isär över 100 %, och varje läge minst 3 s, så att skärmen inte fladdrar
  när ubåtarna går parallellt vid gränsen.
- **Kameran:** siktar på mittpunkten, tvärs över linjen mellan ubåtarna, på den sida där spelare 1 hamnar till
  vänster och spelare 2 till höger, som i den delade skärmen. Avståndet är (halva avståndet mellan dem + en halv
  ubåtslängd) / tan(halva den vågräta synvinkeln) med marginal, aldrig närmare än yttervyns vanliga avstånd. Läget
  och riktningen dämpas över ungefär 1 s, och riktningen vänder inte tvärt när ubåtarna byter plats. Kameran sköts
  automatiskt och går inte att vrida.
- **Övergången:** ihop glider båda halvornas kameror först till den gemensamma kamerans läge; när de står likadant
  glider mittlinjen ut och scen 2 slutar rita. Isär sker samma sak baklänges: scen 2 börjar från den gemensamma
  kamerans läge, mittlinjen glider in och kamerorna går tillbaka bakom var sin ubåt.
- **Ritningen:** ihopslaget ritas bara scen 1. Den andra ubåten ritas av `OtherSubsView` genom `RenderState.others`,
  med läget ur skärmens egen `RemoteSession` för ubåt 2, inte ur ubåt 1:s ögonblicksbild: den är interpolerad
  likadant och finns kvar också när servern inte skickar med den andra ubåten (mer än 300 m bort under vattnet).
  Terrängen och vattnet följer mittpunkten (`env.update`), som gränsen på några hundra meter gott täcker. Scen 2
  pausas men behåller sin terräng, så att uppdelningen går fort; under tiden ritas en scen per bild.
- **Gränssnittet och ljudet:** båda HUD-raderna står kvar i vänster och höger hörn. Varje ubåt får en liten etikett
  med namnet i sin HUD-rads färg (till exempel orange och turkos). Loggraderna står kvar under sin HUD. Ljudet
  panoreras efter var ubåten står i bilden i stället för efter halvan.
- **Beslutet och kameran** är en ren funktion, ungefär `shareCamera(a, b, medium, fov, aspect, prev)`, som ger läget
  (`split`, `merging`, `merged`, `splitting`) och kamerans läge och riktning. Den testas utan grafik: gränsen i luft
  och vatten och att den följer dimman, hysteresen och minsta tiden, att båda ryms i bilden, att spelare 1 alltid
  står till vänster, och att en spelare i periskopet delar skärmen.

### Stegen

1. Protokollet, servern och kopplingen. Tester i `tests/server.test.ts`: koden, samma IP, högst två ubåtar, att
   koden går ut och att skärmen får exakt `snapshotFor`.
2. `RemoteScreen`, testad med en fejkad WebSocket som `RemoteGame`.
3. Två scener på skärmen och HUD-raden i varje halva.
   - 3b. Den gemensamma kameran (`shareCamera` och övergången).
4. Kontrollbordet på telefonen och vyn som skickas vidare.
5. Ljudet på skärmen.
6. e2e med en skärmsida och två telefonsidor (mobilstorlek): båda ubåtarna syns och styrs, och bilden slås ihop när
   de är nära.

Efter varje steg körs som i fas B lint, bygget, `npm test` och determinismtestet; serverns tester i steg 1, e2e i
steg 6.

### Öppna frågor

- **Två spelare vid ett tangentbord**, utan telefoner, vore ett enklare första steg (ingen koppling), men
  skärmkontrollerna är byggda för en spelare, så gränssnittsarbetet blir större än det ser ut.
- **Fyra rutor** upp till `maxPlayers` går med samma protokoll, men inte med en scen per ruta.
