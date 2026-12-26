# Idéer

Förslag på vad som skulle förbättra spelet, med läge och en rekommenderad ordning. Det som är gjort beskrivs i README och de andra dokumenten. Här står bara det som återstår och varför.

Spelet har nu detaljerad fysik, ballast, trim, terräng (med kanjon och undervattensberg), liv i havet och på land, civil trafik, ljud, väder, besättningen, genomskärningen, manöverrummet inifrån, batteri och dieslar, läckage, passiv och aktiv sonar, radar, sjökort, skott och länsning, svävning utan fart och en startsida med egen musik.

Spelet gjordes fredligt i december 2026: torpederna, korvetterna, flyget och hotnivåerna togs bort.

## Rekommenderad ordning

Scenarierna är borttagna ur spelet (de lever kvar som testsituationer i `tests/scenarios.ts`). Uppdragen, resultatet och patrullens slut togs bort i december 2026 inför en gemensam spelvärld (`docs/multiplayer.md`): fritt spel har klockan, ny trafik, depåfartyget och tipsen (README, Till sjöss). Kvar att pröva:

- **Ljuset glider:** klockan byter ljus i steg (dag, skymning, natt). En mjuk övergång kräver att paletterna i `environment.ts` interpoleras.
- **Trafiken lämnar området:** de nya fartygen går fram och tillbaka på farleden i stället för att försvinna vid kanten.

Därutöver:

1. **Manöverrummet: ljud och fler skärmar** (se Grafik): reläer och ekolod inne i rummet och navigationspulpetens skärm. Litet, och vyn känns mer levande.
2. **Rummen på en telefon** (se Grafik): alla rum, pumprummet och glasskrovet är byggda men inte provade på en telefon, och bildtiden med glasskrovet är inte mätt (`docs/prestanda.md`).

## System

| Förslag | Läge | Innehåll |
|---|---|---|
| **Batteri, diesel och snorkling** | Klar | Se README och `docs/fysikmodell.md`. |
| **Passiv sonar** | Klar | Se README och `docs/fysikmodell.md` (Akustik). |
| **Sjökort och plott** | Klar | Se README och `docs/grafik.md`. |
| **Läckage och skador** | Klar | Se README och `docs/fysikmodell.md`. |
| **Sväva utan fart** | Klar | Se README (Besättningen och du) och `docs/fysikmodell.md`. |
| **Genomgång och målruta** | Borttagen | Med scenarierna. |
| **Telegrafen** | Klar | Läget Marsch, 12 knop, mellan Halv och Full fram. |
| **Aktiv sonar på ubåten** | Klar | En ping ger avstånd och bäring till fartyg, djur och vrak. Se README (Aktiv sonar och radar). |
| **Radar** | Klar | En egen mast, radarhorisonten och svep var 3:e s. Se README. |
| **Bäringen utanför periskopet** | Klar | Bäringsbandet under eller ovanför okularet. Se `docs/grafik.md`. |
| **Skott och länsning** | Klar | Vattentäta dörrar, vatten som rinner till den låga änden och länsa först. Se README (Läckage och skador). |
| **Besättningen sköter manövern** | Klar | Spelaren väljer fart, kurs och djup (Yta, Periskop, Djup), och vakthavande officer (`conn.ts`) väljer hur: inbromsning utan back, fartgräns och mjukare roder nära periskopdjup, trim före djupbytet. Planraden och detaljerna på tavlan, handstyrning i expertläge. Se README (Besättningen och du). |

## Grafik

| Förslag | Läge | Innehåll |
|---|---|---|
| **Genomskärning** | Klar | Se README (Vyer) och `docs/grafik.md`. |
| **Livet under ytan** | Klar | Bubblor från huvudballasten, kölvatten, plym efter masterna och avgaser från snorkeln (`render/effects.ts`). |
| **Sikt under vattnet** | Klar | Mörker efter djupet, vattnets färg och klarhet per havsområde, och ljusstrålar nära ytan. |
| **Genomskärningen: etapp 4** | Klar | Vatten i läckande avdelningar, batterierna och dieslarna. |
| **Startsidan** | Klar | Ubåten glider förbi under vattnet i dagsljus, lugn musik, menyn som en färdorder. Se `docs/ljud.md` och `docs/grafik.md`. |
| **Skärmkontrollerna** | Klar | Yta / Periskop / Djup, planraden med detaljerna och expertläget. Vyknapparna med ikoner står i en kolumn mitt i högerkanten på dator. |
| **Manöverrummet** | Klar | Vyn inifrån med fem platser, skärmar som visar simuleringen, rött ljus, larmlampa, skakningar och vatten. Se README (Vyer) och `docs/grafik.md`. |
| **Manöverrummet: ljud och fler skärmar** | Förslag | Ljuden inne i rummet (reläer, klickande ekolod; fläktarna och styrkan per rum är klara) styrda av samma telemetri. Navigationspulpeten på styrbordssidan får en egen skärm, till exempel radarn eller ekolodet. Kortare övergång (en snabb tonad växling) mellan platserna. |
| **Fler rum inifrån** | Klar | Spelaren går genom hela ubåten på huvuddäcken, från förrummet till elmotorrummet, och kan göra skrovet till glas (Z). Se `docs/grafik.md`. |
| **Rummen: pumprummet, ljud och modeller** | Klar | Ned genom luckan till pumprummet, ljud efter rummet och Blender-modeller av alla rum. Se `docs/grafik.md` och `docs/ljud.md`. Inte provat på en telefon. |
| **Scenariolistan** | Borttagen | Med scenarierna. |
| **Ytan underifrån** | Klar | Snells fönster i havsytans shader. Se `docs/grafik.md`. |

## Liv i världen

| Förslag | Läge | Innehåll |
|---|---|---|
| **Eggakanten** | Klar | Nytt havsområde: sockel, brant, kanjon, undervattensberg, vrak och kust. Testsituationen Kanjonen. |
| **Terrängens skugga** | Klar | Botten och land skuggar ljudet; nere i en kanjon hörs inte fartygen ovanför. |
| **Bottentyper och bottenekot** | Klar | Lera, sand, grus och berg; nära en klippig botten drunknar pingens eko. |
| **Valar och sillstim** | Klar | Biologiska kontakter, ekon och ljud genom skrovet. |
| **Spridningsskiktet** | Klar | Djupt på dagen, grunt på natten; ger ett diffust eko vid en ping. |
| **Civil trafik och trålar** | Klar | Segelbåtar, trålare med trål att fastna i. |
| **Land och liv i bild** | Klar | Hus, skog, snö, lysbojar, vrak, måsar, tång, maneter, mareld. |

Knäppande räkor, som i förslaget skulle ge biologiskt brus på grunt vatten, lever inte i nordiska vatten. Sillens tickande på natten fick ta den platsen.

**Kvar att pröva:** fler vrak i de andra områdena.

## Tekniskt

| Förslag | Läge | Innehåll |
|---|---|---|
| **Robusthet** | Klar | Minnet på grafikkortet, förlorad grafik och felrutan. Se `docs/grafik.md`. |
| **Determinismtest** | Klar | Referens per plattform. Se CLAUDE.md (Simulering). |
| **Tester i webbläsaren** | Klar | Playwright i `tests/e2e/`, också i publiceringen. |
| **Uppdelning** | Klar | `src/ui/helm/`, `orderRegistry.ts` och `plantWatch.ts`. |
| **Ingen konsol** | Klar | Allt går med skärmkontrollerna och tangenterna. Loggen visas alltid men kortfattat, och historiken finns under ☰ → Loggbok. Parsern finns kvar för testerna. |

## Mindre idéer

- **Kortare långa tester:** testerna av tidsgränser körs med en kopia av testsituationen med kortare `timeLimit`. Resten kan gå fortare med mål närmare starten.
- **Publiceringen:** testdelarna och e2e-delarna tar 1,5–3 min var på CI och varierar mycket mellan körningar. Fyra testdelar eller tre e2e-delar sparar troligen bara någon halv minut; större maskiner (betalda) mer.
- **Fysiken i en Web Worker:** frigör huvudtråden, men lönar sig först när fler fartyg och djur spräcker fysikbudgeten i `docs/prestanda.md`. Gränssnittet läser i dag `sim` direkt på många ställen och skulle i stället få en tunn kopia av tillståndet per bild.

## Stigning och dykning

Gjort: en ny fart framåt behåller den stegvisa stigningen, och stampvinkeln nedåt begränsas efter fart, botten och djup (README, `docs/fysikmodell.md`). `hold` släpper av sig själv när fartyget passerat (stark kontakt räknas bara inom 3 km). Kvar:

- **Yta via periskopdjup:** från djupare än 15 m planar besättningen ut på periskopdjup, hissar periskopet och tittar runt ~30 s innan den blåser; ett fartyg nära håller den där, Yta igen hoppar över. Ändrar troligen determinismens referens.
- **En tröskel:** stigningen startar i dag först djupare än 40 m men planar ut på 35 m, så från 36–40 m lyssnar ingen. `startBelow` 37 m.
- **Planraden:** säg hur länge besättningens fart gäller ("6 kn tills 16 m") och vilket mål knappen Djup går till.
- **`STILL_HINT` på alla djup:** i dag bara djupare än 40 m; på 20 m med varvtal 0 och Yta säger ingen något förrän stoppvakten efter 30 s.
- **Nödblåsningen från stort djup:** ett mål på 320 m får skyddsnätet att nödblåsa på ~260 m, och på väg upp tippar fören till −15° (8 knop) eller −30° (Full fram) och farten faller nästan till noll.

Från ett provspel av djupbyten från alla startlägen (djupmål 0–250 m, standardfart, Stopp och Marsch, lugn till grov sjö), rättat: Stopp med nytt djupmål gick först åt fel håll, svävningen sköt över korta djupbyten, skyddsnätets djupgräns gav aldrig tillbaka djupmålet, `hold` på 35 m utlöstes av fartyg 6–12 km bort och spärrade för alltid, "… är länsat." upprepades varje tidssteg efter en grundstötning, land förut ledde till yta i stället för stopp, en ubåt utan fart sjönk med en läcka till botten, nödblåsning från 50 m gav 31–36° fören upp, stora djupbyten i Sakta tog över 20 minuter, Full fram före djupordern gav ändå lyssnandet och trimmet förbereddes bara efter start och mål. Kvar:

- **Drivning i trånga sund:** drivvakten går rakt fram eller back, utan att gira (en gir mot strömmen svepte ubåten mot andra stranden). Med strömmen tvärs kursen hjälper det inte; då återstår varningen.
- **Svävning på djupet:** uppåt går nu fortare (200 → 100 m ~13 min), men nedåt begränsar pumpen mot havstrycket fortfarande till 0,12 m/s; en bromssträcka efter pumpens fart åt bromshållet provades, men underskattade hur länge ubåten glider när den väl är neutral (7–17 m översläng). Planraden säger tiden och att Sakta fram går fortare.
- **Saltsprångskiktet i Östersjön:** 13 → 90 m blir ~2,5 ton lätt under skiktet, mer än pumpen hinner med på vägen; ubåten hänger 1,5 m ovanför målet i några minuter.

## Från provspelningen (november 2026)

Allt som provspelningen hittade är rättat:

- **Djup:** pendlingen kring periskopdjupet efter en stigning (djupslingan och trimassistenten).
- **Ytläge och nödblåsning:** fören ned 40–60° från djupet; nu blåses för först. Stampmomentet från anfallsvinkeln räknas med u·w.
- **Skyddsnät:** "grunt förut" efter farten, besättningen saktar in och slår Stopp efter en grundstötning, ingen fartökning nära botten, och "Grundstötning!" högst var 20:e s.
- **Trim:** större kompenseringar vid fel över ett ton, och en påminnelse när luft i huvudballasten håller ubåten i ytan.
- **Scenarier:** Snorkling till 28 %, tydligare tips i Första dykningen.
- **Gränssnitt:** surfplattor på höjden får mobillayouten, mellanstora skärmar och liggande telefon utan överlapp, inget larm när snorkeln sänks.

Simuleringen fortsätter bakom skärmen för den förlorade ubåten med avsikt (`GameFlow.simRunning`).

## Från provspelningen (november 2026, andra omgången)

Alla scenarier spelades, med besättningen på allt och med egna order, och fritt spel i alla områden från alla startlägen. Rättat:

- **Navigering:** drivvakten backade in i kanjonens vägg (Kanjonen misslyckades utan order) och girade aktern in i fjordens sida. Den går nu bara åt ett fritt håll, och giren för land förut tittar på akterns sving. Skyddsnätets gräns till ytan loggas.
- **Dykning och blåsning:** D dök utan besättningens 6 knop (dubbelt så lång tid som Periskop). Spelarens Blås från djupet gav −32° och 9 knop back; nu blåses för först och djupstyraren följer med upp. Ett djupmål från en blåsning stod kvar på 200 m.
- **Besked:** "Öka till minst 4 knop" när besättningen redan körde 4 knop, råd om farten till spelaren när besättningen körde, "Håller." på Hand, "Bäring …, ja" utan utkik, "sköter allt" med låsningar, varning för master i fart och på djupet, och för fartyg som kommer nära.
- **Fritt spel** slutar med "Ubåten förlorad" när skrovet kollapsar (förut sjönk ubåten vidare till 1400 m och besättningen beställde 786 m³ ur kompenseringstanken).
- **Gränssnitt:** Esc stänger panelerna och sjökortet, periskopets bäringsband låg under loggen på 1280 px, statusraden klipptes på liggande mobil, hjälpen nämnde kommandon som inte finns, decimalkomma i manöverrummet och pingens text bredvid sonaren.

Kvar att pröva:

- **Drift utan styrning i trånga farvatten:** står ubåten still med strömmen tvärs mot en vägg (Fjordinloppet utan kursorder) räcker inte fram och back; då återstår varningen. En gir med fart bort från väggen svänger aktern in i den.
- **Nödblåsning från djupet:** fören går fortfarande ned ~17° i slutet av stigningen.

## Från genomgången (december 2026)

Koden och fysikmodellen gicks igenom efter fel, med provkörda manövrer, och fynden är rättade: fartygens utkik, vågornas kraft i ytläge, djuprodrens omslagsfart, Stopp, drivvakten, kollisionens energi och den stående mobilvyn (en låda med flikar). Kvar att pröva:

- **Kollision för om midskepps:** skyddsnätet blåser först vid 15 ton vatten, 1,5–3,5 minuter efter stöten, och ubåten går ned till 74–108 m innan den kommer upp. Med 30 % tryckluft går den förlorad. Spelarens nödblåsning efter 30 s håller den på 13 m. Besättningen kunde blåsa tidigare efter en stöt.
- **Kollision i ytläge och i kustvatten:** att ubåten går förlorad när ingenting görs gäller bara neddykt över djupt vatten. I ytläge är läckan ofarlig, och på grunt vatten lägger sig ubåten på botten utan att räknas som förlorad.
- **Tröskeln för att ett litet fartyg sjunker** (`COLLISION.sinkEnergy`, 5 J/kg) är svagt provad.
- **Drivning i sidled mot en rak strand** slutar fortfarande på grund, och i en helt sluten ficka går besättningen åt det håll som är fritt längst, vilket kan ge en beröring i under 2 knop. När drivvakten har gått sina 240 s utan att komma fri låter den maskinen gå 2 knop back.
- **Stopp för en bank:** besättningen stoppar ibland för en bank som ubåten förut gick över utan grundstötning (14 m, grov sjö), och en ny kurs som ges medan ubåten pekar rakt mot grundet nära inpå spärras igen.
- **Fartyg utan väg runt en ubåt** väntar hur länge som helst och vänder aldrig.
- **Back runt 3 knop i ytläge** håller fortfarande inte kursen; besättningen undviker farten i stiltje.
- **Yttervyn på en stående mobil:** kameran använder inte den fria ytan, så ubåten hamnar bakom en hög låda eller sjökortet (kräver en ändring i `scene.ts`).
- **Mobilvyn i övrigt:** djuplådan i expertläge når ~16 px över periskopets mitt på 360×640, engelskan klipper statusraden och radbryter "Radar mast" på 320 px, och kontrollbordet för den delade skärmen är bara provat med en låtsad `controller`-klass.
- **Inte provat på riktigt:** mobilvyn på en telefon, och kollisionens ljud och raden "Smäll mot skrovet!" i en webbläsare.
- **Testtider:** `tests/durations.json` mättes på en belastad dator; sex filer ligger över 60 s där (längst `newScenarios`), och `asternBand` simulerar 1460 s i ett test.
