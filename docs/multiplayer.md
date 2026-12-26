# Flera spelare: inventering (B0)

Spelet blir **en gemensam spelvärld** på servern. Högst fyra spelare har var sin ubåt och sin besättning i samma
havsområde, med samma fartyg, djur, ljus och väder. De hör och ser varandra under vattnet, och ubåtarna kan
kollidera. Spelet är fredligt: inga vapen, korvetter eller hotnivåer.

Det här dokumentet var inventeringen före bygget och följer det nu. B1–B4 är klara: flera ubåtar i en värld som hör, ser och kan kollidera med varandra, omröstningen, servern med protokollet, och sidan som spelar genom servern. B5, utläggningen, är klar: servern (vägen i Caddy, trafikvakten och tjänsten) och hemligheterna på GitHub sedan 2026-12-16, och varje push lägger ut servern. Stegen B1–B5 står sist. Därefter den [delade skärmen](#delad-skärm-december-2026), där två telefoner styr var sin ubåt på en stor skärm.

## Besluten (december 2026)

- **Bara världen.** Det finns inget lokalt enspelarläge i spelet längre: den som spelar går med i den gemensamma
  världen, också ensam. Svarar servern inte går det inte att spela, och menyn säger det. Demon bakom startsidan och
  testerna räknar fortfarande lokalt med en egen värld.
- **Högst fyra spelare.** Den femte får beskedet att världen är full.
- **Startpunkten är alltid nära en annan ubåt**, i ytläge på samma kurs: 400 m tvärs om den, annars 300, 500 eller
  600 m, tvärs, akter eller för om (`SHARED.startRanges`, `SharedWorld.startPoint`), med minst 25 m vatten, 400 m till
  närmaste fartyg och 200 m till andra ubåtar. Är ingen annan där blir det områdets första startläge.
- **Omröstning om miljön.** En spelare föreslår ett annat område, ljus eller sjögång. Säger mer än hälften av
  spelarna ja inom 60 s byts miljön för alla: världen byggs om, och ubåtarna placeras om nära varandra i det nya
  läget. En ensam spelares förslag går igenom genast, och miljön byts 10 s senare som för alla (`VOTE.delay`).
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
- **Världen står still när ingen spelar:** den stegas inte utan spelare och ligger kvar i minnet tills
  servern startar om. Den första som kommer efter en omstart får en ny värld i Västerhavet.
- **Klienten ligger kvar på GitHub Pages** och ansluter med `wss://` till den gemensamma servern hos Hetzner
  (repot `thohig-server-hetzner`, se [Servern](#servern)).

## 1. Ställen som utgår från en enda ubåt

Tabellerna visar läget före B1 och vad som planerades. Hur det blev står under [Stegen efter B0](#stegen-efter-b0)
och i avsnitten om datamodellen och protokollet.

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
  drainEvents(sim: Simulation): WorldEvent[]; // händelserna per ubåt, och de gemensamma
}

class Controller {
  constructor(sim: Simulation, world?: World); // utan world: en egen, som i dag
  beforeStep(): void;  // kön, manövern, ställdonen
  afterStep(): void;   // maskinen, världens händelser, sonaren, radarn, skyddsnätet
  step(): void;        // beforeStep + world.step + afterStep, bara med egen värld
}

class SharedWorld {    // src/control/sharedWorld.ts, ingen DOM; servern och testerna
  readonly world: World;
  readonly players: Player[];   // id, name, sim, ctrl, bot, course; högst fyra spelare och tre botar
  readonly patrol: Patrol;      // klockan, ljuset, den nya trafiken och depåfartyget
  generation: number;           // räknar bytena av miljö
  vote: Vote | null;            // förslaget, vem som sagt ja och nej, när det går ut
  best: Map<string, { name: string; time: number }>; // banornas bästa tider
  join(id: string, name: string): Player | null; // en ny ubåt nära en annan; namnet drar servern
  leave(id: string): void;
  propose(id: string, env: Environment): string | null; // skälet till en vägran
  answer(id: string, yes: boolean): void;
  step(): void;        // alla beforeStep, world.step, alla afterStep, klockan, omröstningen
}
```

- **Ägare:** händelserna samlas per ubåt (`World.drainEvents(sim)`); `sunk` går till alla, och en stöt mellan ubåtar
  är `subCollision` med den andras `subId`. Kontakter i sonaren och ekon i pingen
  har `vesselId`; en annan ubåt får ett eget id (`sub-1`) och klassningen `ubåt`.
- **Ordningen är fast**, så att världen är deterministisk: spelarna i den ordning de gick med, deras order i den
  ordning servern tog emot dem, verkställda i början av nästa tidssteg som i dag.
- **En spelare som tappar förbindelsen** behåller sin ubåt i en minut. Efter `CREW_AFTER` (2,5 s) tar
  besättningen över det spelaren styrde för hand (ordern `crew` `'all'` från `'assist'`, `WorldHost.handOver`).
  Kommer spelaren tillbaka inom minuten säger loggen det (`CREW_TOOK_OVER`), och besättningen har kvar systemen tills
  spelaren tar över dem; annars tas ubåten bort och platsen blir ledig. En förbindelse som tystnar utan att stängas
  märks av serverns ping (var 10:e s), alltså först efter 10–20 s. En spelare som lämnar via menyn tas bort direkt.
  Nyckeln tar också över från en förbindelse som servern ännu inte sett dö (sidan bytte nät): den gamla stängs. Gick
  ubåten förlorad medan spelaren var borta kommer `lost` i stället för `joined`.
- **En förlorad ubåt** (skrovet kollapsar, för mycket vatten inne) sjunker och tas bort efter 30 s (`LOST_STAYS`),
  eller direkt när spelaren går med igen. Spelaren får
  skärmen `lost` och kan gå med igen med en ny ubåt nära en annan.
- **Slumpen** (namnen, nycklarna och den delade skärmens koder) dras på servern utanför simuleringen och skickas in
  som vanliga värden, så att `src/sim` och `src/control` förblir utan `Math.random()`. Startpunkten räknas
  deterministiskt (`SharedWorld.startPoint`).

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
| `expert` | `on`: expertläget på eller av (av: besättningen tar tillbaka manövern med vanliga `crew`-order) |
| `leave` | – |
| `screen`, `pair`, `unpair`, `view` | den delade skärmen, se [Delad skärm](#delad-skärm-december-2026) |

**Servern till klienten**

| `type` | Innehåll |
|---|---|
| `welcome` | protokollversionen (`PROTOCOL_VERSION`, nu 3), spelarens slumpade namn och återanslutningens nyckel |
| `world` | `generation` (räknar bytena av miljö), miljön (`env`), spelarna (`name`, `you`, `bot`), fartygens och djurens definitioner i ögonblicksbildens ordning och banornas bästa tider (`best`); skickas igen när någon kommer eller går, när ett fartyg kommer eller försvinner, när en bästa tid slås och efter ett byte av miljö |
| `joined` | ubåtens namn: ubåten är i världen (läget kommer med nästa ögonblicksbild) |
| `snap` | ögonblicksbilden, 10 gånger i sekunden (en trålares tillstånd har trålens öppning, `VesselState.mouth`, så att nätet ritas där det fångar) |
| `log` | nya loggrader för den här spelaren, med kvittona (`seq`) |
| `vote` | förslaget (`env`), vem som föreslog (`by`), antalet ja och nej, när det går ut (`endsAt`) och när bytet sker (`changeAt`, världstid), och om spelaren har svarat (`youAnswered`); `null` när inget förslag står |
| `lost` | ubåten gick förlorad, och varför |
| `full` | världen har redan fyra spelare |
| `error` | en text på svenska |
| `screenCode`, `screenBoat`, `view`, `paired`, `unpaired` | den delade skärmen (dit går också `snap` och `log` med `slot`), se [Delad skärm](#delad-skärm-december-2026) |

**Ögonblicksbilden** (uppmätt med en session på Västerhavet, Östersjön och Atlanten efter fem minuter):

| Del | Innehåll | JSON |
|---|---|---|
| Den egna ubåten | `Telemetry` (läge, orientering, djup, farter, tankar, avdelningar, el, luft) | ~2,7 KB |
| | manövern: `plan()`, `crewSpeed()`, börvärden, `ap`, vem som sköter vad | ~0,3 KB |
| | sonarens kontakter, ekon och radarekon | 0,2–0,6 KB |
| | banan ubåten går (`course`: bana, nästa grind, starttid) | några tiotal byte |
| Världen | fartygen (läge, kurs, fart, sjunker), ~70 byte styck | 0,2–0,7 KB |
| | djuren, ~120 byte styck | 0,1–0,4 KB |
| De andra ubåtarna | namn, bot eller spelare, läge, orientering, roder, djuproder, master, propeller, ~150 byte styck, bara de spelaren kan veta om | 0–0,5 KB |

Det blir **~4–5 KB per spelare och bild**, alltså 40–50 KB/s per spelare med 10 bilder i sekunden och ungefär
0,2 MB/s för en full värld. En full värld dygnet runt en hel månad skickar ~0,5 TB, mindre efter komprimering.
Det är långt under trafikvaktens gränser (5 TB varnar, 15 TB stoppar). Räcker det inte går det att skicka
`Telemetry` som skillnader eller binärt.

**Fusk:** ögonblicksbilden har de andra ubåtarna bara när spelaren kan veta om dem: i sonaren (som kontakter,
med bäring men utan läge), när något av dem är över vattnet inom siktens längd (`SIGHT`: 15 km på dagen, 8 km i
skymning, 5 km på natten, 200 m i dimma), eller inom 300 m under vattnet (`UNDERWATER_SIGHT`).

**Mellan bilderna:** klienten ritar 0,15 s efter den senaste bilden (`DELAY`) och interpolerar läge (linjärt) och
orientering (nlerp) för den egna ubåten, de andra, fartygen och djuren mellan de två senaste bilderna. Instrumenten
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
  troligen 2–3 gånger långsammare per steg: 10–15 % av en kärna för en full värld. Det ryms gott i `CPUQuota` 100 % (en av två processorer),
  och mätningar med robotklienter på servern, som Ormtornet gjorde, ska visa det. De andra spelen ska inte märka det.
- **Ett steg som tar för lång tid.** Hinner servern inte 100 steg i sekunden går världen långsammare för alla.
  Servern tar högst 25 steg åt gången (`MAX_STEPS`), så att världen då går långsammare i stället för att stega
  ikapp i en klump. Tiden per steg loggas inte (inte byggt).
- **Determinism i världen** behövs bara för testerna (servern är ensam om att räkna). Ordningen på order från olika
  spelare i samma steg är fast i den ordning servern tog emot dem.
- **Minnet:** terrängens rutnät är högst 400 rutor à 65 × 65 flyttal (~7 MB) per område och delas av alla ubåtar; resten är några MB. Efter ett byte av miljö släpps det gamla områdets rutnät.
  `MemoryMax` är 256 MB; uppmätt ~80 MB med fyra ubåtar.
- **Omröstningen** kan störa den som är mitt i något: bytet sker först 10 s efter beslutet, med ett besked i allas
  logg, och en spelare kan ha högst ett förslag ute åt gången och ett nytt först efter 5 minuter.
- **Fördröjningen:** 10 bilder i sekunden plus nätet ger ~150–250 ms innan en order syns. Ubåten svarar på
  sekunder, men kompassen och telegrafen ska visa det beordrade direkt (som i dag), inte vänta på servern.

## Servern

Ubåtssim är det fjärde spelet på den gemensamma servern i `thohig-server-hetzner` (CX23 i Helsingfors, 2 delade
vCPU, 4 GB, Node 22 och Caddy 2.6), efter mönstret från Kille och Ormtornet. Driften står i
`docs/gemensam-server.md`.

- **I serverrepot:**
  - Port 8801 i portlistan (8800 är reserverad för närvaron).
  - Vägen `/ubatssim*` i `caddy/Caddyfile` och i kopian i `cloud-init.yaml`. Läggs ut med `caddy/installera.sh`
    när ingen spelar, eftersom varje omladdning bryter alla spelares förbindelser.
  - `ubatssim` i `TJANSTER` i `trafik/servertrafik` och i `trafik/installera.sh`.
  - Hälsoadressen `/ubatssim/halsa` i `tyst()` i `caddy/installera.sh`.
  - Tabellerna i `docs/gemensam-server.md`.
- **I ubåtssim:**
  - `server/`: Node och TypeScript med `ws`, utan Three.js och DOM (ESLint håller gränsen). Lyssnar på
    `127.0.0.1:8801`.
  - De gemensamma reglerna: bara `Origin: https://thohig.github.io`, gränser per IP-adress för förbindelser och
    förslag per timme (IPv6 per /64), `X-Forwarded-For` bara från 127.0.0.1, inga konton, slumpade namn, ingen fritext
    mellan spelare, IP-adresser bara i minnet och inget på disk. Gränserna (`DEFAULT_LIMITS` i `server/app.ts`):
    6 förbindelser åt gången och 30 nya per minut och adress, 200 i hela tjänsten, 2 ubåtar per adress, 20 förslag
    per timme, 40 meddelanden per sekund och förbindelse, högst 2 048 byte per meddelande, `hello` inom 10 s,
    10 kopplingsförsök per minut och 2 delade skärmar per adress.
  - `/ubatssim/halsa` svarar utan att ändra något, med `"rum":0` när ingen spelar (nyckeln som `tyst()` i serverrepot läser).
  - `deploy/ubatssim.service`: `DynamicUser`, `MemoryMax=256M`, `CPUQuota=100%`,
    `IPAccounting=yes`, `Restart=always` och systemds skydd.
  - `deploy/installera.sh`, som går att köra igen och inte rör Caddy eller `ufw`.
  - `deploy/ubatssim-deploy`, ett tvingat kommando för utläggningsnyckeln, som kontrollerar filen och lägger den
    som nästa version; `deploy/ubatssim-byt` byter när ingen spelar och lägger tillbaka den förra om den nya inte
    svarar inom 15 s.
  - Ett jobb i Pages-arbetsflödet som skickar servern över SSH, alltid före sidan (ett nytt protokoll behöver
    servern först). Hemligheterna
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
  Inte gjort: varningen när en annan ubåt kommer nära (`watchCollision` ser bara fartygen) och skyddsnätets blick på
  dem.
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
    nyckeln i minnet, `full`, `lost`, en ny miljö (en ny `RemoteSession` från nästa bild) och expertläget. Ett fel
    från servern som svar på `join` (till exempel gränsen per adress) visas i menyn.
  - Menyn: Till sjöss, skärmarna `connecting`, `full`, `offline`, `change` och `change-area`, omröstningen med Ja och Nej
    och spelarna i menyn, `lost` med Gå med igen. Tidskomprimeringen är borta: världen går i en fart.
  - e2e mot en egen server (port 18801, plats för alla sidor som körs samtidigt; den delade skärmen har en egen på
    18802 med de vanliga gränserna och omröstningen en på 18803, eftersom varje ubåt i världen har en röst) och ett
    test med två sidor.
  - Utöver planen: **botar** (`src/control/bot.ts`, `UBATSSIM_BOTS`, högst tre). De är spelare utan förbindelse i
    `SharedWorld`, med besättningen på allt och en förare som var 1,5–4:e minut (deterministiskt, den första sträckan direkt)
    ger en ny kurs mot djupt vatten, ett djup och en fart, vänder mot den närmaste spelaren när den är längre bort än
    1,5 km, ibland passerar en spelare några hundra meter tvärs om och har en mast uppe på periskopdjup (i provspelet
    var de för stilla: första sträckan efter 20–50 s, 4 knop till periskopdjupet och 2,5 km bort). Loggen, menyn och
    sjökortet säger "(bot)" eller "(spelare)" om de andra ubåtarna (`OtherBoat.bot`).
    De finns bara medan någon spelar, lämnar sin plats åt en spelare som kommer in i en full värld, kommer tillbaka när
    det finns plats, röstar inte, och räknas inte i hälsans `"rum"`, så att en utläggning inte väntar på dem.
    En förlorad bot tas bort efter 30 s och ersätts, botarnas första sträckor är förskjutna 4 s, och med en mast uppe
    går de högst 6 knop.
  - Utöver planen: **banorna** (`src/control/courses.ts`), som ligger i havet för alla. `SharedWorld.watchCourses`
    följer varje spelares ubåt tio gånger per sekund med en `CourseWatch` (inte botarna): loggen säger start, grindar,
    klar med tiden eller avbruten, de andra spelarna får en rad, och två som går samma bana inom fyra minuter gick i
    kolonn. Den bästa tiden per bana hålls i serverns minne (`best`; den försvinner vid en omstart), och när den slås
    skickar servern `world` igen (`bestVersion`). Sidan får banan i `OwnBoat.course` och tiderna i `WorldInfo.best`,
    och ☰ → Banor listar dem.
- **B5 (klar). Utläggningen:**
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
  - På GitHub 2026-12-16: hemligheterna `UBATSSIM_SERVER` och `UBATSSIM_SSH_*` och repot avarkiverat. Från samma
    kväll går jobbet `server` igenom vid varje push, och hälsan svarar efter bytet.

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

## Delad skärm (december 2026)

Två spelare vid samma stora skärm (dator eller tv) styr var sin ubåt med var sin telefon. Skärmen visar båda
ubåtarna sida vid sida, och en gemensam bild när de är nära varandra. Inget av det rör simuleringen:
determinismtestet står still.

### För spelarna

1. På datorn väljer man **Delad skärm** på startsidan. Sidan blir skärmen (`?delad`), som visar en egen kod och
   QR-kod i varje ledig halva, så att båda kan skanna samtidigt.
2. Varje spelare skannar QR-koden i sin halva med telefonen (`…/ubatssim/?skarm=K7QMH4`), från vilket nätverk som
   helst (wifi eller mobilnätet). Startsidan säger att ubåten visas på den stora skärmen, och Till sjöss går med som
   vanligt och kopplar sedan ubåten till den halvan.
3. Med en ubåt fyller den hela skärmen, och den lediga platsens kod väntar i ett hörn (`setSolo` i screenApp.ts).
   Kommer en andra delas skärmen lodrätt i två halvor, en per ubåt, och försvinner en spelare från skärmen igen (kopplar
   från, eller är borta mer än en minut) får den som är kvar hela skärmen. En spelare som bara lämnar världen
   behåller sin halva tills ubåten är tillbaka. Varje halva har en rad med namn, djup, kurs och fart (`hudLine`),
   planraden och de två senaste loggraderna (de senaste 8 s, `LOG_LIFE`).
4. Telefonen är ett **kontrollbord** (`body.controller`) från det att den öppnats med koden, också på startsidan
   och innan ubåten kommit upp på skärmen: skärmkontrollerna, instrumentpanelen, loggen, sjökortet och sonaren,
   men aldrig någon 3D-bild av världen. Där bilden skulle vara står vad som händer (kopplar, vilken halva, eller
   varför servern nekade kopplingen, `pairFailed`). Sjökortet och sonaren stannar på telefonen, så att de inte avslöjar något för den
   andra spelaren, och batteriet räcker längre. Canvasen ligger kvar osynlig, så att en dragning fortfarande vrider
   periskopet eller blicken från bryggan.
5. Vyknapparna och tangenterna på telefonen (Vy, Per, manöverrummet, genomskärningen) byter vy i spelarens halva av
   den stora skärmen. I yttervyn styr telefonens tomma fält kameran i spelarens halva: dra med ett finger för att
   vrida den runt ubåten, nyp med två för att komma närmare eller längre bort, och dubbeltryck för att ställa den
   bakom ubåten igen (`ViewState.orbit*`, `ORBIT` i views.ts, med vyn till skärmen som `orbitYaw`, `orbitPitch` och
   `orbitDist`; skärmen har då inga egna kamerakontroller). När halvorna är ihopslagna ställer den gemensamma
   kameran in sig själv så att båda ubåtarna syns, och dragningen gäller halvan när de delas igen. I de andra vyerna
   gör samma dragning det den gör annars (periskopet, blicken). Sidan går inte att zooma (`user-scalable=no`,
   `touch-action: pan-x pan-y` och Safaris `gesturestart` i app.ts): inzoomad gick telefonen inte att zooma ut. ☰ → **Koppla från skärmen** tar tillbaka bilden till telefonen.

Servern tar två ubåtar från samma adress (`boatsPerIp`), och `startPoint` lägger den andra ubåten 400 m tvärs om
den första.

### Protokollet och servern

- Meddelanden från klienten, kontrollerade i `parseClientMessage`:
  - `{ type: 'screen', version }`: en skärms första meddelande i stället för `hello`. Den får
    `{ type: 'screenCode', codes }` (en kod per plats, `''` där en spelare finns) och världens `world`, och skickar sedan ingenting (allt annat stänger
    den).
  - `{ type: 'pair', code }`: telefonen kopplar sin ubåt till platsen med den koden och får `{ type: 'paired', slot }`
    eller ett `error` som säger varför inte (ingen ubåt än, ingen ledig plats har koden). En skärm tar
    högst två ubåtar (`SCREEN_SLOTS`). `{ type: 'unpair' }` kopplar loss.
  - `{ type: 'view', view }`: vyn (`ViewInfo`: läget, blickriktningarna, förstoringen, platsen och ögats läge i ubåten
    (`station`, `controlX/Y/Z`), genomskärningens snitt och vinklar (`cutPlan`; `clear` är glasskrovet också inne i
    ubåten) och yttervyns kamera (`orbit*`)) skickas vidare till skärmen, högst tio gånger i sekunden och bara när den ändrats. Det
    är ingen `Order`: vyn tillhör spelaren, inte simuleringen.
- Till skärmen: `screenBoat` (en plats fick eller förlorade en spelare, `name`, eller en ubåt, `boat`), `snap` och
  `log` märkta med platsen (`slot`), och `view`. Till telefonen `unpaired` när skärmen försvinner.
- `WorldHost` håller skärmarna (platserna och deras koder) och skickar vid varje ögonblicksbild också
  `snapshotFor(ubåt)` till skärmen: två strömmar i 10 Hz, ungefär dubbla trafiken mot en spelare.
- **Skärmen ser bara det spelarna ser:** exakt samma `snapshotFor` som telefonerna (testat), ingen nyckel, inga
  order. En ny ubåt (efter en förlorad, eller en ny miljö) behåller platsen; en spelare som lämnar världen behåller
  platsen utan ubåt, och en spelare som är borta mer än en minut lämnar den.
- **Koderna** är sex tecken utan O, 0, I och 1 (`CODE_CHARS`), en per ledig plats. En kod gäller så länge platsen
  är ledig och skärmen finns kvar; en plats som lämnas får en ny. Telefonen kan vara på vilket nätverk som helst:
  förut krävdes samma adress som skärmen, men en dator på IPv6 och en telefon på IPv4 på samma wifi fick då inte
  koppla. Koden är alltså det enda som håller andra borta, och med 32⁶ ≈ 10⁹ koder och `pairsPerMin` (10 per IP och
  minut) blir det meningslöst att gissa. Högst två skärmar per adress (`screensPerIp`).
- Skärmen är ingen spelare: den räknas inte i hälsans `"rum"` eller `anslutningar`, i `maxPlayers` eller av botarna.
- Laddas skärmsidan om (eller bryts förbindelsen) glömmer servern skärmen: telefonerna får `unpaired` och visar
  bilden själva igen, och skärmen får nya koder. Skärmen försöker själv ansluta igen var 2:e s i upp till 55 s.

### Sidan

- **Skärmen** (`src/game/screenApp.ts`, startas av `main.ts` med `?delad`; adresserna i `screenLinks.ts`):
  `RemoteScreen` (`remoteScreen.ts`) bredvid `RemoteGame`, med en `RemoteSession` per plats (`mirror.ts`
  oförändrad), gjord från platsens första ögonblicksbild som spelarens egen. En egen sida i stället för ett läge i
  `GameFlow`: skärmen har ingen meny, inga kontroller och ingen egen ubåt. QR-koden ritas av en egen liten kodare
  (`src/ui/qr.ts`, byteläge, nivå M, version 1–10), prövad mot operativsystemets egen QR-läsare.
- **Ritningen:** två scener på var sin canvas (`createScene` per halva), så att terrängen, vattnet och effekterna
  följer var sin ubåt också långt isär. Det kostar dubbla buffertar och två terrängworkers. Varje halva har sitt eget
  vyöverlägg (`createViewOverlay` med halvans storlek) och sin egen `ControlRoomFeed`. Skärmen följer telefonens vy
  mjukt (`followView`: läget direkt, vinklarna den korta vägen).
- **Telefonen:** `body.controller` döljer bilden och `app.ts` slutar rita 3D-vyn och överlägget. Gränssnittet läser
  redan bara `BoatView`. Talsyntesen och loggens ljud spelas i telefonen, så att varje spelare hör sin egen
  besättning; havet och maskinen hörs från skärmen.
- **Ljudet på skärmen:** varje halva har en egen `AudioDirector` med omgivningsljudet (`soundLevels()` en gång per
  ubåt, ingen röst), panorerad åt vänster och höger (`AudioEngine.setPan`, en `StereoPannerNode`), i den gemensamma
  bilden efter var ubåten står.

### Gemensam kamera

När båda ubåtarna syns från samma kamera slås halvorna ihop till en bild (`src/game/shareCamera.ts`, en ren funktion,
testad i `tests/shareCamera.test.ts`).

- **När:** båda spelarna har yttervyn (periskopet, bryggan, manöverrummet och genomskärningen är personliga; byter
  en dit delas skärmen direkt), och den gemensamma kameran skulle se båda ubåtarna tydligt:
  - **Storleken i bilden** (`seenShare`): varje ubåts längd som kameran ser den, kortare sedd förifrån eller
    akterifrån (minst skrovet och tornet, 12 m), är minst `MERGE_SHARE` (5,5 %) av bildens bredd. Två ubåtar bredvid
    varandra på samma kurs, som två spelare som just gått till sjöss, slås ihop upp till ungefär 500 m isär; ligger de
    med sidan mot kameran upp till ungefär 600 m. Förut räknades hela längden oavsett vinkel, och
    ubåtar sedda rakt akterifrån slogs ihop fast de syntes dåligt. Gränsen följer skärmens form: på en smalare skärm blir ubåtarna större i bilden och slås ihop
    längre isär, på en bredare kortare. I luften (båda grundare än 12 m) avgör storleken ensam; förut var det ett
    fast avstånd, 500 m från kameran.
  - **Under vattnet** dessutom ur samma vattendimma som scenen ritar med (`underwaterSight` i `environment.ts`: FogExp2
    släpper igenom hälften av kontrasten vid √(ln 2)/ρ: från ~200 m nära ytan i Atlanten på dagen till ~35 m i Östersjön på natten). Halvorna slås ihop i klart dagsvatten när
    ubåtarna är några tiotal meter isär, men inte i grumligt vatten, där yttervyns eget avstånd redan är längre än
    dimman släpper igenom.
  - **En i ytläge och en neddykt:** kameran står under vattnet ovanför mittpunkten, och syns inte båda därifrån
    förblir skärmen delad.
- **Hysteres:** ihop från `MERGE_SHARE` och isär under `SPLIT_SHARE` (4,3 %); under vattnet
  ihop under 80 % av dimmans gräns (`MERGE_AT`) och isär över 100 %; varje läge minst 6 s (`HOLD`, förut 3 s), så att
  skärmen inte fladdrar när ubåtarna går parallellt vid gränsen.
- **Farten mot varandra:** gränserna ser `LEAD_TIME` (6 s) framåt längs ubåtarnas närmandefart (avståndets ändring,
  dämpad över en sekund och högst 30 m/s, så att ett hopp till en ny plats inte räknas som fart). Ubåtar som närmar
  sig fort slås ihop lite tidigare och ubåtar som skiljs fort delas lite tidigare, högst 12 % av storleken i bilden
  (`LEAD_MAX`). Det är väl innanför avståndet mellan de två gränserna (22 %), så att ubåtar som pendlar vid en gräns
  byter läge högst en gång (testet kör tre minuter vid var gräns).
- **Kameran:** siktar på mittpunkten, tvärs över linjen mellan ubåtarna, på den sida där spelare 1 hamnar till
  vänster och spelare 2 till höger. Ju mer den skulle se ubåtarna rakt förifrån eller akterifrån (`endOn`; två
  ubåtar bredvid varandra på samma kurs), desto högre står den och ser ned på dem: höjden är 0,25 av avståndet sedd
  från sidan och 0,5 rakt i linje (`LOOK_DOWN`; högre syns sömmen mellan vågornas rutnät och det plana havet), så att längden syns. Förut sågs de rakt akterifrån, små och korta.
  Avståndet räcker för båda ubåtarna, för och akter, med marginalen 1,2 i bilden, aldrig närmare än yttervyns 73 m. Läget, riktningen och avståndet dämpas
  (0,3 s, ungefär en sekund till ro), och riktningen vänder inte tvärt när ubåtarna byter plats: den går runt med
  dem. Närmare än 15 m behåller kameran sin sida.
- **Djupt:** är båda ubåtarna djupare än 12 m står kameran i höjd med dem, 8 % av avståndet över deras medeldjup
  (minst 4 m, högst 12 m, `LEVEL`), i stället för att stiga mot ytan som förut. Dimmans gräns räknas på kamerans
  djup som förut. Med en ubåt i ytläge och en neddykt står kameran som förut under vattnet ovanför mittpunkten.
- **Spelarna styr kameran:** medan bilden är gemensam vrider telefonernas drag kameran runt mittpunkten och höjer
  eller sänker den, och nyp zoomar. Telefonen skickar som förut bara sin egen yttervys kamera; skärmen räknar vad
  den har ändrats sedan halvorna gick ihop (`trackSteer`, också hela varv) och lägger det på den gemensamma kameran
  (`Steer`: vridning, höjdvinkel och zoom). Bilden börjar alltså alltid från kamerans eget läge, och ett
  dubbeltryck (telefonen ställer sin kamera bakom ubåten, `orbitHome` i `wiring.ts` känner igen det) släpper
  spelarens styrning. Styr båda gäller medelvärdet (`meanSteer`; en spelare som knappt rört kameran väger lite, så
  att den enes första rörelse inte halverar den andres). Gränserna (`STEER`): i luften från 0,08 till 1,35 rad
  över ubåtarna och alltid minst 5 m över vattnet, under vattnet aldrig under ubåtarna (botten kan vara där) och
  minst 5 m under ytan; aldrig närmare än att båda ubåtarna, för och akter, ryms i bilden, och aldrig längre bort
  än att halvorna skulle förbli ihop (storleken i bilden 5 % över `SPLIT_SHARE`, och under vattnet inom dimman).
  Styrningen ändrar inte när halvorna slås ihop eller delas: det avgör kamerans eget läge. När skärmen delas står
  spelarens egen kamera där telefonen har den, alltså vriden lika mycket som spelaren vred den gemensamma.
- **Övergången:** ihop glider båda halvornas kameror från spelarens egen kamera (`orbitPose`, där telefonen har
  den) till den gemensamma kamerans läge på en sekund, mjukt i början och slutet (`glideCamera`, `ease`),
  och varje halva visar samtidigt mer och mer av sin del av en bild som är dubbelt så bred (`CameraView` `free` med
  `split`: `setViewOffset` på en bild `1 + f` gånger så bred). Vid f = 1 är de två halvorna tillsammans exakt den
  gemensamma bilden, och då tar scen 1 hela skärmen, mittlinjen tonas bort och scen 2 slutar rita. Isär sker samma
  sak baklänges, tillbaka till yttervyns läge.
- **Lutande delning:** medan skärmen är delad och båda har yttervyn lutar linjen mellan halvorna tvärs över
  riktningen till den andra ubåten, som de två halvornas kameror ser den tillsammans (`dividerTilt`: riktningen
  från spelare 1:s ubåt till spelare 2:s i var kameras bild, medelvärdet; kameror som ser den åt motsatta håll ger
  ingen lutning). Högst 15° (`MAX_TILT`), dämpad över ett par sekunder, och linjen går alltid genom skärmens mitt:
  spelare 1 behåller vänster halva, så lutningen säger bara om den andra ubåten är uppåt eller nedåt i bilden
  (längre fram eller grundare, längre bak eller djupare), inte om den är till vänster. De två scenerna är då var
  sin canvas som når en bit över mitten (`#screen.slant`, `--sc-over`), var och en klippt längs linjen med
  `clip-path`, och kameran centreras i den egna halvan med `setViewOffset` (`split.overlap`), så att ubåten står
  mitt i halvan som förut. Under övergången rätas linjen upp i takt med att halvorna glider ihop. Med en spelare i
  periskopet, på bryggan, i manöverrummet eller genomskärningen är delningen rak som förut.
- **Pilen till den andra ubåten:** delad visar varje halva en pil vid kanten åt det håll den andra ubåten ligger i
  bilden, med avståndet (tiotal meter, från 1 km kilometer med en decimal), i den andra spelarens färg
  (`screenDirection`, `edgePoint`). Den visas i yttervyn, på bryggan och i periskopet, inte i manöverrummet eller
  genomskärningen, och inte i den gemensamma bilden eller utan en andra ubåt.
- **Ritningen:** ihopslaget ritas bara scen 1. Den andra ubåten ritas av `OtherSubsView` genom `RenderState.others`,
  med läget ur skärmens egen `RemoteSession` för ubåt 2, inte ur ubåt 1:s ögonblicksbild: den är interpolerad
  likadant och finns kvar också när servern inte skickar med den andra ubåten. Terrängen och vattnet följer
  mittpunkten (`RenderState.focus`). Scen 2 behåller sin terräng, så att uppdelningen går fort. Den andra ubåtens
  bubblor och kölvatten ritas inte i den gemensamma bilden.
- **Gränssnittet och ljudet:** båda HUD-raderna står kvar i vänster och höger hörn. Varje ubåt får en etikett med
  namnet i sin HUD-rads färg (orange och turkos). Loggraderna står kvar under sin HUD. Ljudet panoreras efter var
  ubåten står i bilden i stället för efter halvan.

### Stegen (klara)

1. Protokollet, servern och kopplingen. Tester i `tests/sharedScreen.test.ts`: en kod per plats, från vilket nätverk
   som helst, högst två ubåtar, att en lämnad plats får en ny kod, att skärmen får exakt `snapshotFor`, vyn, och att skärmen inte räknas i hälsan.
2. `RemoteScreen` och telefonens sida i `RemoteGame`, testade med en fejkad WebSocket (`tests/remoteScreen.test.ts`).
3. Två scener på skärmen och HUD-raden i varje halva.
   - 3b. Den gemensamma kameran (`shareCamera` och övergången).
4. Kontrollbordet på telefonen och vyn som skickas vidare.
5. Ljudet på skärmen.
6. e2e med en skärmsida och två telefonsidor (`tests/e2e/sharedScreen.spec.ts`, mobilstorlek): båda ubåtarna syns
   och styrs, bilden slås ihop när de just gått till sjöss, bryggan delar den igen, och en telefon som kopplar loss
   ritar själv.

### Avgjort

- **Två spelare vid ett tangentbord** blir det inte: skärmkontrollerna är byggda för en spelare, och telefonerna ger
  var och en sitt eget bord.
- **Fyra rutor** behövs inte. Tanken var att `maxPlayers` är fyra och att protokollet skulle klara det, men fyra
  spelare vid en skärm tar hela världen från en adress (gränsen är två ubåtar per adress just för att ingen ska
  kunna det), fyra scener ritade samtidigt ligger långt över prestandabudgeten, och en fjärdedel av en tv är för
  liten för periskopets bild. Två halvor räcker för det spelet är: två som sitter bredvid varandra.
