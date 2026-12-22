# Grafiken

Grafiken ritas med Three.js i WebGL och finns i `src/render/`, med overlay och vyer i `src/ui/`. Den läser simuleringens tillstånd men skriver aldrig till det. Ett test (`tests/architecture.test.ts`) och ESLint kontrollerar att fysiken i `src/sim/` inte är beroende av grafiken.

Grafiken är medvetet enkel. Realismen ligger i simuleringen. Det finns inga texturer, skuggor eller efterbehandling, bara färgade ytor, dimma och två ljuskällor: himmel (hemisfärljus) och sol (riktat ljus).

## Två takter

- **Fysiken** räknar i fasta steg om 0,01 s (100 Hz).
- **Grafiken** ritas en gång per skärmuppdatering, normalt 60 gånger i sekunden.
- **Loopen** (`FixedStepLoop` i `src/game/loop.ts`, anropad från `src/game/app.ts`):
  1. lägger verklig tid × tidskomprimering i en ackumulator,
  2. kör de hela fysiksteg som har hunnit bli aktuella,
  3. skickar ett `RenderState` till renderingen: läge, orientering, roder- och djuproderutslag, propellervinkel och periskopets höjd.
- **Instrumentpanelen** uppdateras tio gånger i sekunden.
- **Fel i en bild:** `frame` ber om nästa bild först och fångar fel i resten. Det första felet (också från `window.onerror` och `unhandledrejection`) pausar spelet och visar menyskärmen `error` med en felrapport. Senare fel går bara till konsolen, högst fem, tills spelet startas om.
- **Förlorad grafik:** webbläsaren kan ta tillbaka WebGL-kontexten (`webglcontextlost`). Spelet pausas och menyskärmen `graphics` visas. Three.js bygger upp buffertar, texturer och shaders igen vid `webglcontextrestored`, och då kan spelaren fortsätta. Esc gör ingenting medan grafiken är borta.
- **Minnet på grafikkortet:** att ta bort ett objekt ur scenen frigör inte dess buffertar. Grupper som byggs om (fartygen, fyrarna) töms med `disposeTree` (`dispose.ts`), som lämnar delade material och texturer och spritarnas gemensamma geometri. Terrängen skriver nya normaler och färger i de befintliga buffertarna. `?perf` visar antalet geometrier, texturer och shaderprogram, som inte ska växa när ett spel startas om.

## Koordinater

Fysiken räknar i NED (norr, öster, nedåt) och FRD i kroppen. Three.js har Y uppåt. Bara `src/render/coords.ts` översätter: norr → −Z, öster → +X och nedåt → −Y. Ubåtsmodellen byggs i ett eget lokalt system med samma avbildning, och orienteringen blir C·R·Cᵀ.

## Ubåten (`submarineModel.ts`)

- **Mått:** modellen byggs av samma mått som fysiken använder (`src/sim/config/submarine.ts`).
  - Skrovet roteras fram ur skrovets radieprofil (`LatheGeometry`).
  - Tornet, rodren, djuprodren och propellern placeras på sina positioner i kroppen.
- **Lager:** yttre skrov, tryckskrov, tankar, avdelningar och utrustning ligger i separata grupper med egna material. Genomskärningen lägger sitt klippningsplan på dem (`renderer.localClippingEnabled`).
- **Rörliga delar:** roder, djuproder, propeller och master följer simuleringens värden varje bild.
- **Den modellerade ubåten** (`hullParts.ts`, `public/models/ubat.glb`): det som syns utifrån (ytterskrov, torn, roder, akterroder, propeller, master) byggs först av primitiver och byts mot delarna i glb-filen när den har laddats (`applyHullParts`). Går filen inte att ladda står primitiverna kvar.
  - Källan är `assets/blender/ubat.blend`. Axlar i Blender: X styrbord, Y framåt, Z uppåt, 1 enhet = 1 m; glTF-exporten (+Y upp) ger då modellens lokala system. Exporten är glTF binary med Draco, utan kameror och ljus, och med vertexfärger efter materialet.
  - Objekten heter som i `HULL_PARTS` och har origo där spelet vrider eller flyttar dem: rodret och akterrodren i gångjärnet (fenans plats i konfigurationen), propellern i navet, masterna vid foten i tornets topp. `rudder` och `sternPlanes` är klaffarna; de fasta stabilisatorerna framför dem hör till `outerHull`. Masterna är modellerade nedsänkta och skjuts uppåt hela; huvudena ligger 3 cm under tornets topp när de är nere.
  - Skrovets profil följer `hullRadius` (48 segment runt om; ringarna ligger 0,5 m isär där skrovet kröker, 1 m längs den raka mittdelen, och tätare i förens spets). Ändras skrovets mått i konfigurationen måste modellen byggas om; `tests/hullModel.test.ts` kontrollerar delarnas origo mot konfigurationen och att filen håller sig under 20 000 trianglar (nu 11 695).
  - Detaljerna (bordläggning, däck, limberhål, luckor, djupgångsmärken, sonarfönster, tornets fönster, vindruta, mastöppningar och lanternor) är vertexfärg som multipliceras med materialets färg. Skrovets och tornets material får därför en ljusare grundfärg när delarna är inne (`PAINT_BASE`, samma som filens material), och plåten målas ned till mörkgrått: då kan detaljer vara både ljusare och mörkare än plåten. Materialen är spelets egna (`materials` i `submarineModel.ts`, med `vertexColors` på), så att genomskärningen kan klippa dem; filens material används inte.
  - Draco-avkodaren följer med Three.js (`DRACO_GLTF_CONFIG`) och hämtas vid första laddningen.

## Terrängen (`terrain.ts`)

- **Två rutnät:**
  - ett detaljerat på 1,6 km med 8 m rutor runt ubåten
  - ett grövre på 31,2 km med 120 m rutor ut till där diset döljer land (minst 15,4 km från ubåten), alltid med samma mitt som det detaljerade och sänkt 6 m under det där de överlappar.
- **Höjd:** höjden kommer från samma höjdfunktion som fysiken använder, för det aktuella havsområdet (`heightFunction`). Det man ser är det man kan gå på grund mot.
- **Färg** efter höjd, lutning och terrängens sort (`colourFor`):
  - under vattnet efter bottentypen i fysiken (`sim/seabed.ts`): sand och grus på grunt vatten och på sockeln, silt och dy på djupet, berg där det är brant
  - ett svart lavbälte vid vattenlinjen
  - i skärgårdarna rosagrå granit med fläckar av ljung och tallskog
  - på norska kusten (fjorden, Eggakanten) gräs, björk och tall upp till trädgränsen (~180 m), kalt berg ovanför och snö över ~260 m.
- **Träd och hus** placeras i samma Web Worker ur det detaljerade rutnätets höjder (`scatter` i `terrainBuild.ts`): träd var tredje ruta där skogen växer (`forestAt`, samma regel som färgen), hus var femte ruta på flack mark nära vattnet i byar (brus), sjöbodar vid vattnet. Platserna följer världens rutnät med en hashfunktion, så att de står kvar när rutnätet flyttas. De ritas som `InstancedMesh` (kägla för träden; stomme, tak och fönster för husen). Fönstren lyser i skymning och natt.
- **Flytt:** det detaljerade rutnätet flyttas när ubåten är mer än 200 m från dess mitt, till närmaste 240 m (hela rutor i båda rutnäten, så att ytan inte "simmar"), och det grövre byggs om med samma mitt varje gång. Det nya detaljerade visas först när det grövre med samma mitt är klart, så att dess sänkta del alltid ligger under det.
- **Bakgrundstråd:** höjder, normaler och färger byggs i en Web Worker (`terrainWorker.ts`, koden i `terrainBuild.ts`), så att ombyggnaden inte ger ett ryck. Den gamla terrängen visas tills den nya är klar. Det första rutnätet i ett område byggs direkt.

## Vatten, ljus och väder (`environment.ts`)

- **Vattenytan:**
  - Ett vågnät på 560 m (160 × 160 rutor) följer kameran. Grafikkortet förskjuter det i en vertexshader med samma vågsumma som fysiken (`src/render/waveShader.ts`, `src/sim/waves.ts`) och räknar normalerna från vågornas lutning. Fasen vid nätets mitt räknas i dubbel precision varje bild, så att 32-bitarsprecisionen räcker även långt bort. Vågorna tonar ut mot nätets kant.
  - Utanför nätet når en plan ram (40 km) ut till horisonten.
  - Det som flyter (fartyg, valar, måsar, partiklar) följer den ritade ytan (`drawnElevation` i waveShader.ts): vågorna tonas ut mot nätets kant som i shadern och är plana utanför. Ett fartyg som sjunker sätter sig på aktern runt sin egen tväraxel (`shipAttitude` i vessels.ts).
  - Ytan är halvgenomskinlig och syns både ovanifrån och underifrån.
- **Under vattnet:**
  - **Ljusstrålar** på dagen: 22 långa plan som hänger från ytan runt kameran, med en textur som är ljus upptill och tonar nedåt, additivt blandade, vända mot kameran och svajande. De syns bara med kameran under ytan och tonas ut mot 70 m djup, svagare i grumligt vatten (Östersjön). Inställningen "Ljusstrålar under ytan".
  - Dimma och bakgrundsfärg beror på kamerans djup under den lokala vågytan. Färgen går mot djupets färg med 1 − e^(−djup/90 m), och dimman tätnar med den.
  - Varje havsområde har sitt vatten (`WATER_LOOK`): en ton som blandas med ljusets vattenfärg och en extra dimma. Östersjön är grön och grumlig, fjorden grönbrun, Västerhavet blågrönt och Atlanten klar och blå.
  - Svävande partiklar ("havssnö") runt kameran visar rörelsen. De kan stängas av i inställningarna.
- **Ljus och sikt:** dag, natt och dimma byter himmelsfärg, vattenfärg, ljusens styrka och dimmans täthet. Sikten i luft är ungefär 2 / täthet: ~15 km på dagen, ~5 km på natten och ~200 m i dimma. Kameran ritar ut till 20 km, så ett fartyg 5–6 km bort syns tydligt i periskopet (djupbuffertens precision beror på det nära planet, 0,5 m, inte på det bortre).
- **Fyrarna:**
  - Ett vitt torn med rött band står på marken.
  - Lampan blinkar efter simuleringstiden, med fyrens period.
  - Skenet ritas som en glödande sprite utan dimma, så att det syns långt innan land syns på natten.
- **Bojen** (`GameSession.waypoint`: depåfartyget) är en gul spirboj med toppmärke. Ljuset byter med klockan: `app.ts` anropar `setArea` igen med det nya ljuset (terrängen byggs inte om för samma område).
- **Lysbojar** (`AreaInfo.buoys`) är röda och gröna pricker med lampor som blinkar var 4:e s i mörker. **Vrak** (`SHELF_TERRAIN.wrecks`) ligger på botten med slagsida, med skrov, överbyggnad och en knäckt mast, där fysiken har dem.
- **Fartygen** (`vessels.ts`) följer vågytan i höjd och har lanternor i mörker och dimma: topplanterna, babord rött, styrbord grönt och akterlanterna. De byggs först av primitiver (skrov, överbyggnad, lastluckor) och byts mot modellerna i `public/models/fartyg.glb` när filen har laddats (`loadModel` i `hullParts.ts`; går den inte att ladda står primitiverna kvar).
  - Källan är `assets/blender/fartyg.blend`, med samma axlar och export som ubåten (glTF binary, +Y upp, Draco). De fyra typerna står bredvid varandra i filen, byggda i en typisk storlek: lastfartyg 130 m, färja 100 m, fiskebåt 18 m och segelbåt 11 m.
  - Varje typ har `<typ>Hull` (origo midskepps i vattenlinjen), `<typ>Top` (allt ovanför däck, origo på däckets höjd) och fyra tomma objekt `<typ>LightMast`, `…Port`, `…Starboard` och `…Stern` där lanternorna sitter.
  - Skrovet följer kollisionens prisma (`sim/vesselHull.ts`) i vattenlinjen och under den: raka sidor och en kil i fören på 15 % av längden, så att det man ser är det man krockar med. Segelbåten är smalare än prismat i ändarna.
  - `shipFit` passar in modellen på ett fartyg av annan storlek: skrovet skalas efter bredd, djupgående och längd, och överbyggnaden står på det skalade däcket och skalas med längden på höjden.
  - Färgerna är vertexfärg på ett vitt material. Alla fyra är tillsammans 4 260 trianglar och filen 27 kB. Test: `tests/shipModel.test.ts`.
- **Andra ubåtar** (`otherSubs.ts`, `RenderState.others`, i en gemensam värld): samma modell som den egna ubåten, med bara det yttre skrovet, rodren, propellern och masterna synliga. En modell per ubåt byggs när den kommer och frigörs med `disposeTree` när den går. Diset och ljuset döljer dem som fartygen. Spelet ger inga ännu (B4).

## Livet i havet och på land (`life.ts`, `seaLife.ts`)

- **Valar** följer simuleringens läge och djup. Kroppen är en utdragen ellipsoid med fena och stjärtfena som slår, kaskeloten med sitt fyrkantiga huvud, späckhuggarna fyra i bredd med vit fläck. De lutar nosen ned när de dyker och upp när de stiger, och blåser en kaskad vid ytan.
- **Sillstim:** 140 fiskar per stim (`InstancedMesh`) som simmar i cirkel runt stimmets läge, bara inom 350 m från kameran.
- **Måsar:** flockar om tolv följer fiskebåtarna (akter om dem) och flyger kring fyrarna, på dagen. När periskopet är uppe nära ytan inom 450 m lyfter de, flyger bort och kommer tillbaka efter 90 s. Grafik med slumptal, påverkar inget.
- **Tång och tare** (`seaLife.ts`) står på botten där det är 1,5–22 m djupt, inom 110 m från kameran på ett rutnät på 4 m (höjdfunktionen, inte workern; byggs om när kameran flyttat 30 m). Bladen böjs i vertexshadern, mer mot toppen. Mängden beror på området (inget på Atlanten).
- **Maneter:** 36 halvklot som pulserar runt kameran på 1–35 m djup, med områdets färg, svagt självlysande på natten.
- **Mareld:** på natten och i skymning tänds blågröna gnistor (additiva punkter, 900) längs skrovet, mest vid fören, och i propellerns svall, fler ju fortare ubåten går.
- **Trålen** ritas där den fångar: nätets öppning följer trålarens spår (`VesselState.mouth`, i ögonblicksbilden; `trawlPose`), och struten av nät (trådram) öppnar sig längs draget, från öppningens framkant 20 m för om dess mitt till 40 m akter om den, med två varpar från trålarens akter till öppningens hörn. Trålen ligger i världens koordinater, inte i fartygets, och ritas inte för en trålare som sjunker.
- **Segelbåtar** har mast, storsegel och fock och kränger lite.

Tång, maneter och mareld stängs av med partiklarna.

## Bubblor, kölvatten, plym och avgaser (`effects.ts`)

Tre partikelsystem (`THREE.Points`) med fasta pooler: bubblor (1 600), stänk (500) och rök (240). De drivs av ett `EffectsInput` som `src/game/wiring.ts` bygger varje bild ur simuleringen, utan kraftberäkning. Effekterna går på simuleringstid och står still i paus. Slumptal är tillåtna här, eftersom grafiken inte påverkar simuleringen.

- **Huvudballasten:** luft bubblar upp ur ventilerna ovanpå en tank som fylls, eller sprutar upp i ytläge. En tank som blåses torr läcker luft ur bottenluckorna.
- **Kölvattnet:** bubblor blir kvar efter propellern, fler vid högt varvtal och nära ytan.
- **Ventilering grunt:** luft som ventileras ur huvudballasten grundare än 30 m kokar upp på ytan ovanför tanken (stänk).
- **Masterna:** ett periskop eller en snorkel som skär genom ytan i fart kastar upp en plym av stänk. Snorkeln ryker när dieslarna går.
- **Bubblorna** försvinner vid ytan, stänket när det faller tillbaka och röken när den har levt ut.
- **Ljuset:** partiklarna är obelysta, så deras färg skalas med dagerns styrka (`ambientLight` i environment.ts: himmelsljuset mot en klar dag, minst 0,12). I skymning blir de ungefär en tredjedel så ljusa, i natt en åttondel. Marelden är additiv och läggs ihop där gnistorna är täta, så den hålls svag (färre gnistor i propellerströmmen) och är något svagare i skymning än i natt.

Snorkelmasten ritas i ubåtsmodellen som periskopet, med ett lådformat huvud med ventilen. Radarmasten står mellan dem, med en platt antenn tvärs över båten.

## Sjökortet och sonaren (`src/ui/navPanel.ts`)

En panel med två flikar, ritad på en 2D-canvas ungefär 10 gånger i sekunden medan den är öppen. Storleken hålls av en `ResizeObserver`.

- **Sjökortet:** norr uppåt och ubåten i mitten, med fyra skalor (750 m, 2, 5 och 12 km till kanten). Djupet ritas från områdets höjdfunktion, som fysikens rutnät byggs ur (`chartDepths`), 216 × 216 prov i en bild som byggs om när ubåten flyttat en tiondel av skalan. Förut var det 72 × 72, och på den minsta skalan var en ruta ~50 m och skären block. Den nya bilden provas 12 rader per ritad bild (`CHART_ROWS_PER_FRAME`, 10–40 ms på en bärbar dator för hela bilden), och den gamla ritas så länge; den första och en ny skala ritas direkt. Ovanpå ritas spåret (en punkt per 25 m), fyrarna, bojen eller en pil mot den vid kanten, sonarens bäringar som streckade linjer, fartyg i sikte från periskopet eller bryggan (inom 8 km), radarekon som gröna kryss (etiketter som skulle hamna på varandra flyttas ned en rad, `placeLabel`) och ekona från den senaste pingen som ringar (tonas bort på en minut). **Radar** i panelens huvud sänder eller tystnar (lyser och heter "Radar sänder" medan den sänder).
- **Sonaren:** ett vattenfall med bäringen från fören (−180…180°) tvärs över och en rad per sekund nedåt, 180 s historik. Ljusare för starkare signal. Under det står kontakterna, ubåtens ljudnivå med skälen och ekona från den senaste pingen. **Ping** i panelens huvud sänder en ping.
- **På mobil** ligger panelen under statusraden, och loggboken döljs medan den är öppen.

## Startsidan

Bakom menyn går ubåten neddykt på 16 m norrut i 4 knop i dagsljus (`demoSession()`, `DEMO_DEPTH`), så att ljusstrålarna från ytan syns runt den. Kameran (`flyby` i `scene.ts`) står still i vattnet 75 m förut och 30 m om babord, 5 m djupare än ubåten, och ubåten glider förbi. När den är 70 m förbi flyttas kameran fram igen. Området har sin vanliga civila trafik. Menyn är utformad som en färdorder: ordernummer, stämpeln Övning, en stram rubrik med blå linje och en fiktiv, fredlig order som skrivs fram som på en skrivmaskin (utan rörelse med `prefers-reduced-motion`).

## Loggboken (`src/ui/log.ts`)

Loggboken ligger i `#top-center`, överst i mitten (på mobil under statusraden, liggande mellan statusraden och Vyer ▾). Loggen är ett halvgenomskinligt fönster som bara syns medan någon rad lever. På mellanstora skärmar (841–1179 px) ligger `#top-center` mellan instrumentpanelen och vyknapparna, och med sjökortet öppet mellan instrumentpanelen och sjökortet, vars bredd (`--nav-w`) krymper till minst 260 px. Vyns namnrad (`.mode`) står på en rad och kortas med … i stället för att löpa in under panelerna.

- **En ny rad** får klassen `live` och lever enligt `lineLife(kind, text)`: kvitton 2,5 s, information 4 s, varningar och fel 6 s, plus lästid för långa rader (25 tecken per sekund över 60). Då får den `fading`, och opaciteten går till 0 med en CSS-övergång (0,8 s, fel 1,5 s). Därefter tas `live` bort och raden döljs. Högst `LIVE_LINES` (2) rader är levande: en ny skjuter ut den äldsta vanliga raden, och en varning först när båda är varningar. Medan en varning syns har `#log` klassen `urgent`: då visas den också där resten av loggen är dold (genomskärningen, och på mobil med sjökortet, sonaren eller instrumentpanelen öppen, där den ligger ogenomskinlig över panelens nederkant och inte tar tryck). När alla levande rader tonas ut får `#log` klassen `idle`: fönstret tonas ut (0,6 s) och tar inga tryck. Tiderna går på väggklockan, eftersom loggen är gränssnitt.
- **Historiken:** ett tryck på loggen medan den syns visar `#log.expanded` (de senaste raderna, rullad till den nyaste). Ett tryck till eller Esc stänger. Esc stänger i tur och ordning loggens historik, panelen under planraden, sjökortet eller sonaren och vyn, och pausar först sist. ☰ → Loggbok (menyskärmen `logbook`) visar de 100 senaste raderna också när loggen är tom.

## Kameran och vyerna (`scene.ts`, `src/ui/views.ts`)

| Vy | Kamera |
|---|---|
| **Yttre** | `OrbitControls` följer ubåten. Du vrider och zoomar med mus eller finger. Avståndet sparas när du byter vy. |
| **Bryggan** | Fast vid bryggans ögonpunkt och följer ubåtens stamp och 40 % av krängningen: den som står där lutar sig emot (`BRIDGE_UPRIGHT`), och ubåten rullar upp till ~20° i grov sjö. Du drar för att titta runt (±160° åt sidorna, ±40° upp och ner). Synfält 70°. |
| **Periskopet** | I periskophuvudet. Vrids med ←/→ eller genom att dra. Förstoring 1,5× (synfält 32°) eller 6× (8°). Över 6 knop skakar bilden. |
| **Manöverrum** | Inne i manöverrummet, i ögonhöjd 1,62 m över övre däck: vid en av fem platser (`controlStations`) eller där spelaren har gått (↑ / ↓, ett tryck på durken). Dra för att titta runt (hela varvet, ±57° upp och ner). Synfält 68°, bredare på en stående telefon (`controlFov`: minst ~60° i sidled, högst 100°). Skakar vid grundstötning och kollision. |
| **Genomskärning** | Utanför ubåten, från styrbord eller ovanifrån, på ett avstånd som får plats med hela ubåten (synfält 40°). Dra för att vrida (±60° åt sidorna, ±45° upp och ner), zooma 1–6×. Ett tryck centrerar på det valda utrymmet. |

- **Vyval:** vyn är spelarens tillstånd, inte simuleringens. `ViewState` håller vy, blickriktning, periskopets riktning och förstoring.
- **Automatiskt byte:** `src/game/app.ts` öppnar periskopvyn när masten är uppe och lämnar en vy som inte längre finns, till exempel när bryggan utryms.
- **Overlay** (`viewOverlay.ts`): hårkors, periskopmask, bäringsskala och bryggans kompassband ritas i 2D på en egen canvas ovanpå 3D-bilden och under panelerna. Bojens riktning visas som en gul markering på bandet. I periskopet ligger bäringsbandet utanför okularet (`periscopeLayout`, testad): under det om en cirkel på minst 30 % av skärmen ryms ovanför skärmkontrollerna (eller 25 %, och större än ovanför), annars ovanför det, under loggen (`TOP_CLEAR`, 144 px fritt), och bara på en låg skärm ända uppe. Bäringssiffran och visaren står i en ruta inne i bandet, så att inget sticker upp ovanför det, och i periskopvyn (`body.periscope`) tar varje levande loggrad bara en textrad (… i slutet; historiken har allt): med uppdragsraden (borttagen) och två radbrutna loggrader nådde `#top-center` förut ned till y = 204 och täckte bandet. Hårkorset har en bred lucka i mitten (`CROSS_GAP`, 16 % av okularets radie, utan stadiestreck i den), så att ett fartyg vid horisonten syns fritt; förut gick linjen och strecken rakt genom ett litet fartyg. Ett kort tryck på ← / → vrider periskopet ungefär en halv grad, och hålls tangenten in ökar farten till 40°/s på en sekund (`trainRateFactor`). På 1280 × 800 hamnade bandet förut ända uppe, under loggen och vylappen. Okularet står kvar mitt på skärmen, där kameran tittar, och krymper hellre än att bandet hamnar i bilden. I sonarbilden hamnar namnen på kontakter med nästan samma bäring på varsin rad. I låga fönster (501–720 px) får sjökortets och sonarens text mer av panelen och mindre stil, så att hjälptexten inte klipps.
- **Den delade skärmen** (`src/game/screenApp.ts`, `docs/multiplayer.md`): två scener, en per halva, var och en med sitt eget vyöverlägg. Kameraläget `free` (`CameraView`) placerar kameran utifrån i NED; med `split` visar halvan sin del av en bild som är `1 + f` gånger så bred (`setViewOffset` och kamerans `aspect`), så att två halvor vid f = 1 är exakt en bild och skärmen kan gå från två scener till en utan hopp. `resize()` mäter om behållaren när halvorna slås ihop, `externalPose()` ger yttervyns läge att glida ifrån och `project()` var namnetiketterna ska stå. `RenderState.focus` låter terrängen och vattnet följa mittpunkten mellan ubåtarna.
- **Snells fönster** (`environment.ts`): havsytans vågshader färgar baksidan (sedd underifrån) efter vinkeln mellan synlinjen och ytans normal. Inom 48,6° från normalen (asin(1/1,333)) syns himlen, ljusare, och utanför speglas det mörka vattnet, med en mjuk kant (`SNELL_COS`). Vågornas normaler gör kanten levande. Dimman läggs på efter.

## Genomskärningen (`cutaway.ts`, `interior.ts`, `tankLevel.ts`)

Etapp 4 (vad som lever i snittet): vattnet i läckande avdelningar ritas som avdelningens cylinder klippt vid en vågrät yta (samma `waterLevel` som tankarna). Batteriernas material lyser efter laddningen (grönt pulserande vid laddning, gult under 30 %, rött och blinkande under 15 %). Dieslarnas material skakar och glöder när de går.

- **Inredningen är data** (`interior.ts`, utan Three.js): varje utrymme (avdelningarna med däck från `config/submarine.ts`, tankarna och de fritt flödande utrymmena sonardom, torn och akterpik) och utrustningen i dem som lådor och cylindrar med läge och material. Upprepade saker (kojer, battericeller, förrummets elektronikskåp) genereras. Inga människor. Testerna i `tests/cutaway.test.ts` kontrollerar att allt ligger inom sin avdelning och innanför tryckskrovet, och att möbler står på sitt däck.
- **Bygget** (`cutaway.ts`) sker första gången vyn öppnas. Utrustningen slås ihop till ett nät per material. Skotten är skivor med en dörr på babordssidan, och tryckskrovets insida är ljus.
- **Snittet:** ett klippningsplan i världen, genom mittlinjen (styrbordshalvan tas bort) eller vågrätt genom övre däck. Det läggs på skrov, torn, tankar och inredning. Allt är dubbelsidigt, så ett uppskuret föremål visar sin insida i stället för ett hål.
- **Vattnet i tankarna:** tankens form med ett andra klippningsplan vid vattenytan. Höjden räknas av `waterLevel` (`tankLevel.ts`): tanken provtas med punkter, och ytan läggs där andelen punkter under den är lika med fyllnadsgraden, längs den sanna lodlinjen. Ytan blir därmed vågrät och volymen rätt vid alla lutningar (testat). Den räknas om bara när fyllnaden ändrats med 1 % eller lutningen märkbart.
- **Rörliga delar:** bubblor (punkter) i huvudballasten när den ventileras eller blåses, pilar för trim- och kompenseringspumparna, HP-flaskornas sken efter trycket och axeln som snurrar med propellern. Telemetrin för snittet läses 10 gånger per sekund.
- **Kameran** står utanför ubåten och ramar in den i den fria delen av skärmen mellan panelerna (`setSafeArea`, `setViewOffset`). Ett tryck pekas mot snittplanet och översätts till kroppskoordinater, och `spaceAt` säger vilket utrymme punkten ligger i. Informationsrutan (`src/ui/cutawayInfo.ts`) är en ren funktion av utrymmet och telemetrin.

## Manöverrummet (`controlRoom.ts`, `controlRoom.data.ts`, `controlScreens.ts`)

- **En egen scen:** rummet byggs i modellens lokala koordinater och ritas i stället för världen. Varken havsytan, dimman, partiklarna eller ljusstrålarna kommer in, och ingenting utanför skrovet ritas, så vyn är billig. Kameran sitter fast i rummet, och ubåtens lutning syns på instrumenten och på lampan som hänger mot den sanna lodlinjen.
- **Att gå runt** (`walkSpace`, `canStand`, `walkStep`, `walkPath` i `controlRoom.data.ts`, `ViewState.walk` i `views.ts`): gångytan räknas ur samma inredning som rummet ritas av. Ögat får stå innanför skotten och skrovet och minst 0,2 m (`WALK.margin`) från varje möbels fotavtryck, så en ny möbel i `interior.ts` står i vägen utan mer data.
  - ↑ / ↓ går 1,4 m/s åt det håll spelaren tittar. Ett steg som tar i en möbel blir bara den fria delen, så att ögat glider längs den.
  - Till en plats (←/→, Plats, ett tryck på en skärm) och till en tryckt punkt på durken (`pickControlDeck`, `ControlRoom.deckAt`) går ögat 2,2 m/s längs en väg runt möblerna: bredden först på ett rutnät med 0,1 m och sedan uträtad. På väg till en plats vrids blicken till platsens riktning så att allt kommer fram samtidigt. Från en annan vy tas platsen direkt.
  - Ögat gungar 2 cm i steget. `body.walking` finns medan ögat är på väg (e2e-testet väntar på det).
  - Blicken räknas från platsens egen riktning (`controlYaw`, `controlPitch`), också när ögat har gått därifrån (`ViewState.controlEye`, `CameraView.eye`). Den delade skärmen får ögats läge (`ViewInfo.controlX`, `controlY`, `controlZ`).
  - Test: `tests/controlRoom.test.ts` (varje plats går att nå från varje annan på fri durk).
- **Inredningen** är manöverrummets övre däck ur `interior.ts` (samma data som snittet, och navigationspulpeten och radiostället på styrbordssidan, som också syns ovanifrån), med tryckskrovets insida, skotten med dörrarna (öppna eller stängda efter `Telemetry.doors`; bakom en öppen dörr är det mörkt), rör, kabelstegar och lampor i taket. Byggs första gången vyn öppnas och slås ihop till ett nät per material.
- **Inga ljus:** materialen är obelysta (`MeshBasicMaterial`), och skuggningen är bakad i hörnfärgerna från en lampa i taket (ovansidor ljusa, undersidor mörka, ljusare högt upp). Ljusets färg är materialens färg: vitt, eller rött på natten och i skymningen och med periskopet uppe. Larmlampan snurrar och färgar ljuset rött i takt.
- **Byggskripten** (`assets/blender/ubat_build.py`, `ships_build.py`, `room_build.py`, `env_build.py`): modellerna är byggda med Python i Blender, och skripten bygger om dem från början (`build_all()`); fartygens och rummets skript läser in ubåtens hjälpfunktioner ur samma mapp. Export: glTF binary, +Y upp, Draco, hörnfärger efter materialet, utan kameror och ljus.
- **Valar, fyrar, bojar, vrak, träd och hus** (`public/models/miljo.glb`, källan `assets/blender/miljo.blend` och `env_build.py`, `ENV_PARTS` i `hullParts.ts`): primitiverna byts mot modellerna när filen har laddats. Valarna (kaskelot med fyrkantigt huvud, knölval med långa bröstfenor, sillval och späckhuggare med hög ryggfena och vita fläckar; ~250 trianglar var) är en meter långa i filen och skalas efter djurets längd, med stjärten som eget objekt i leden den slår kring. Fyren (620 trianglar) har sockel, rött band, galleri med räcke och en öppen lanternin där spelets lampa lyser, bojarna (~290) flottör, torn och toppmärke (cylinder, kon eller kryss) och vraken (~370 var) skrov i terrängens mått med luckor, däckshus och fallen mast. Färgerna är hörnfärger. **Träd och hus ritas i tusental** (högst 7 000 och 900) och är därför enklare än de var: granen är två koner på 12 trianglar (förut 14) och huset med tak, skorsten, dörr och mörka fönster 38 trianglar i ett ritanrop (förut 20 i två), med nattens tända fönster som 10 till. De färgas av instansens färg gånger hörnfärgen. `tests/envModel.test.ts` håller måtten och budgeten.
- **Det modellerade rummet** (`public/models/manoverrum.glb`, källan `assets/blender/manoverrum.blend`, `ROOM_PARTS` i `controlRoom.ts`): rummet byggs först av primitiver ur `interior.ts` och byts mot modellen när den har laddats, första gången rummet visas. Den har tre objekt: `room` (tryckskrovets insida med spant var 0,5 m, durkplåtar, skotten med dörrkarmar, rör, kabelstegar och ventilationstrumma, pulpeten med rattar och telegraf, ballastpanelen med ventilrattar och manometrar, plottbordet, sonarhytten, navigationskonsolen, radiostället, periskopbrunnen med okular och handtag och tornluckans trumma med lejdare) och dörrarna `doorFwd` och `doorAft`, som visas när dörren är stängd. Ljuset från de tre taklamporna och den hängande lampan är bakat i hörnfärgerna, med skuggor under bord och bakom konsoler, så spelet behöver fortfarande inga ljus och det röda ljuset är materialets färg. Möblerna har samma grundytor som i `interior.ts`, som gångytan och skärmarnas platser räknas ur: flyttas en möbel där ska modellen byggas om. Lamporna, larmlampan, skärmarna och vattnet är spelets egna. Genomskärningen ritar som förut lådorna ur `interior.ts`. Cirka 11 100 trianglar och 87 kB; `tests/roomModel.test.ts` kontrollerar delarna, måtten och budgeten.
- **Skärmarna** (`controlScreens.ts`) ritas på canvasar som blir texturer, fem gånger per sekund ur telemetrin (`src/game/controlRoomFeed.ts`): pulpeten, ballastpanelen, sonarns vattenfall (en rad per sekund, 80 s, för i mitten) och plottbordet (norr upp, 4 km, kölvattnet var tionde sekund). Var de sitter står i `screenFaces`, och testerna kräver att varje plats tittar på sin skärm och att den vänder sig mot ögat. Ett tryck pekas mot skärmarna (`pickControl`).
- **Vattnet** på durken är ett stort plan vinkelrätt mot den sanna lodlinjen, på höjden ur `waterLevel` för rummet. Väggarna, skotten och durken skymmer det där det inte ska synas.
- **Händelserna** kommer från loggraderna (`shakeFor`, `alarmFor`): en grundstötning eller en kollision skakar hårt och dör ut (`SHAKE_DECAY`; kollisionen först lätt vid första beröringen, "Smäll mot skrovet!", och sedan efter stötens energi när den är räknad, `blowShake`), och larmraderna tänder larmlampan i 8 s. Lampan snurrar också så länge skrovet läcker eller ubåten är nära krossdjupet.

## Gränssnittet

Instrumentpanel, logg, menyer och skärmkontroller är vanlig HTML och CSS ovanpå 3D-bilden (`src/ui/`, `style.css`). HTML byggs med mallen `html` i `src/ui/dom.ts`, som escapar allt som infogas. Varje instrument är en liten komponent, och vilka instrument som visas i huvudpanelen följer vem som sköter vad (`instrumentLayout` i `instruments.ts`): panelen byggs om när det ändras. Resten ligger under knappen "Mer ▾" (klassen `expanded` på `#instruments`, hopfälld från start och kvar vid ombyggnaden); på mobil visas allt och knappen döljs. Menyskärmarna är en funktion var i `menuScreens.ts`.

Skärmkontrollerna (`src/ui/helm/`) har två nivåer. Grundnivån är det spelaren vill: Yta / Periskop / Djup och djupskalan, kompassbandet, telegrafen och planraden (`.helm-plan`), en rad med vad besättningen gör (`Conn.plan()`). Ett tryck på planraden fäller ut detaljerna: panelerna Manöver, Ballast, Trim, Fart och El. I expertläge (`.helm.expert`, `.helm-panel.expert`) tillkommer Auto / Hand och knapparna som tar över manövern (`.helm-hand`). Fyra små 2D-canvas: djupskalan, kompassbandet och, på Hand, mätarna för djuproder och roder. Bara två av dem syns åt gången. De ritas om bara när något som syns har ändrats, ungefär en pixel, och storleken hålls av en `ResizeObserver`. Läser man `clientWidth` under uppdateringen tvingas webbläsaren göra om layouten direkt efter att instrumentpanelen bytt text. Färgerna läses från CSS-variablerna en gång. Loggen och instrumentpanelen hålls ovanför kontrollerna med CSS-variabeln `--helm-h`. En panel öppnas ovanför kontrollerna, högst så hög att ☰ syns. Panelens flikar byter mellan Manöver, Ballast, Trim, Fart och El. I expertläge har djup- och kursgrupperna fast bredd, så att telegrafen står still mellan Auto och Hand, och instrumentpanelen har alltid stampvinkel, roder och djuproder i den ordningen.

**Framåtblicken** (`src/ui/forecast.ts`, ren, `tests/forecast.test.ts`) är en hjälp för ögat och används aldrig av besättningen: `DepthForecast` ger djupskalans pil (djupet om 45 s) och tiden kvar när djupändringen har varit jämn i 12 s, `forecastTrack` sjökortets läge om 1, 2 och 3 minuter (girhastigheten ur manöverprovet, den beordrade farten och strömmen) och `stoppingDistance` stoppsträckan ur manöverprovets värden. Ändras manöverprovets stoppsträckor eller girtider ska de följa med. **Drag** (`helm/drag.ts`) på skalorna, bandet och sjökortet ger order när pekaren släpps, bara med huvudknappen; Esc eller ett släpp mer än 60 px vid sidan om ger ingen order. **Tangentbord:** `makeButton` verkar vid `pointerdown`, och ett klick utan ett sådant (Enter, mellanslag, skärmläsare) verkar också. Mellanslag går till knappen bara när spelaren har gått dit med Tab (`keyPressesButton`). Loggens fel har en egen, tät bakgrund, så att den röda texten har minst 4,5:1 också mot ljus himmel.

### Mobilvyn

Smalare än 840 px (också surfplattor på höjden) eller lägre än 500 px gäller den kompakta layouten. Samma mediefråga finns i `style.css` och i `src/ui/compact.ts` (`isCompact()`), som beteendet använder. Målet är att 3D-bilden får det mesta av skärmen och att inget värde visas två gånger:

- **Statusraden** (`src/ui/statusBar.ts`, `#status`) ersätter instrumentpanelen. Den visar bara det som kontrollerna inte visar: tid, fart genom vattnet, vatten under kölen och trim (`statusFields()` är ren och testad). Ett tryck sätter `body.inst-open` och visar hela instrumentpanelen under raden. På en liggande telefon har raden 300 px före loggen, och texten är något mindre (11,5 px), så att batteriets sista siffra inte klipps.
- **Loggboken** kortar varje rad till två textrader.
- **Vyknapparna** fälls ihop bakom **Vyer ▾** (`#view-btns.open`). På dator ligger Vy, Karta, Sonar, Per, Snork och radarmasten i stället som ikoner i en kolumn mitt i högerkanten, mellan knapparna under ☰ och skärmkontrollerna (`.helm-views`, `position: fixed`; `bindViewButtons` flyttar dem när mediefrågan ändras). Kolumnen står i de 64 px som sjökortet och `#top-center` håller fria, så den krockar inte med dem. En dold mastknapp behåller sin plats (`visibility: hidden`), så att de andra inte flyttar sig. Under 720 px höjd är knapparna 38 px, och under 640 px, där kolumnen inte ryms, ligger de i skärmkontrollerna mellan telegrafen och kompassen, i två kolumner: vyerna och masterna. Lägesindikatorn döljs, eftersom vyn syns på bilden. Under ☰ står de knappar som hör till vyn: Zoom och Brg i periskopet (Brg också på bryggan), Ovan/Sida och Hela i genomskärningen och Plats i manöverrummet.
- **Skärmkontrollerna** har båda varianterna i DOM:en och CSS väljer: i expertläge en Auto / Hand-knapp (`.helm-chip`) i stället för omkopplaren, och telegrafen som ett reglage. Planraden visar bara texten, på högst två rader. Telegrafens rad med farten visas på mobil mellan två lägen, och överallt medan besättningen kör en egen fart (klassen `crew` på telegrafen, som också dimmar klockorna och gör det beordrade läget till en kontur); annars står farten i instrumentpanelen. Reglaget är raden `.helm-bells`. Klockorna tar inte emot pekaren där, utan raden läser läget med `bindDrag` och `telegraphIndex()` och skickar ordern när fingret släpper. På bred skärm är draget avstängt, så en knapp ger fortfarande en order.
- **▲ 5 och ▼ 5** (`.helm-depth-steps`, bara på mobil, upprepas) ändrar djupmålet 5 m: på en liggande telefon är 5 m bara 1–3 px av skalan. Liggande har de en egen kolumn.
- **Stående:** djupskalan med Yta / Periskop / Djup till vänster, kompassen och planraden till höger, och telegrafen över hela bredden. **Liggande:** en grupp per tumme (djup och planraden till vänster, kompass och telegraf till höger), mitten fri, och en panel öppnas i mitten under statusraden.
- Kompassbandet skriver bara väderstrecken när det är smalt (mindre än 40 px per 30°), så att siffrorna inte flyter ihop.
- Texter som visar vägen nämner panelerna, inte knapparna ("i panelen Trim"), eftersom knapparna skiljer sig mellan mobil och dator.
