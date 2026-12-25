# Ubåtssim

[English](README.md) · **Svenska**

En ubåtssimulator i 3D som körs i webbläsaren, på dator och mobil. Fokus ligger på realistisk simulering av en dieselelektrisk ubåt på cirka 60 m: flytkraft, ballast och tryckluft, trim, hydrodynamik, roder, propeller, batteri och dieslar, läckage, passiv och aktiv sonar, radar och grundstötning. Spelet är fredligt: det handlar om att styra ubåten under och över ytan. Grafiken är medvetet enkel.

**Spela:** https://thohig.github.io/ubatssim/

## Innehåll

- [Spelet](#spelet)
- [Till sjöss](#till-sjöss)
- [Besättningen och du](#besättningen-och-du)
- [Styrning](#styrning)
- [Vyer](#vyer)
- [Stigning, ballast och fart](#stigning-ballast-och-fart)
- [Instrumentpanelen](#instrumentpanelen)
- [Batteri, diesel och snorkling](#batteri-diesel-och-snorkling)
- [Läckage och skador](#läckage-och-skador)
- [Sonar och sjökort](#sonar-och-sjökort)
- [Aktiv sonar och radar](#aktiv-sonar-och-radar)
- [Havsområden och väder](#havsområden-och-väder)
- [Livet i havet och på land](#livet-i-havet-och-på-land)
- [Ljud](#ljud)
- [Fysik i korthet](#fysik-i-korthet)
- [Utveckling](#utveckling)
- [Projektstruktur](#projektstruktur)
- [Genväg på Mac](#genväg-på-mac)
- [Publicering](#publicering)
- [Licens](#licens)

## Spelet

Det finns ett spelläge: **en gemensam värld** där du delar havet med högst tre andra ubåtar (se [Till sjöss](#till-sjöss)). Spelet har inga uppdrag och mäter inga resultat. Varje spel börjar med att **besättningen sköter ubåten**, och du tar över det du vill sköta själv (se [Besättningen och du](#besättningen-och-du)).

**Startsidan** är utformad som en färdorder, med ordernummer, stämpeln Övning och en fiktiv order som skrivs fram. Bakom menyn glider ubåten förbi på nära håll under vattnet, i dagsljus nära ytan där solstrålarna syns. Lugn, syntetiserad musik spelar (se [Ljud](#ljud)). Tre val finns:

| Val | Innehåll |
|---|---|
| **Till sjöss** | In i den gemensamma världen med en ny ubåt i ytläge nära de andra, med ett slumpat namn ("U Sälen"). Är världen full (fyra ubåtar) eller svarar inte servern, säger en skärm det och har Försök igen. |
| **Inställningar** | Ljud (volym, maskiner och larm, hav och vind, uppläsning av order, musik på startsidan och musikvolym), besättningens tips (av, eller visa alla igen), svävande partiklar och ljusstrålar under ytan, och språket: spelet är på svenska när webbläsaren är inställd på svenska och annars på engelska, och här väljer du själv (sidan laddas om). Inställningarna sparas i webbläsaren. |
| **Hjälp** | Till sjöss, besättningen, kontrollerna, tangenterna och tips. |

På iPhone och iPad kan spelet läggas på hemskärmen via Safaris Dela-meny ("Lägg till på hemskärmen"). Då startar det i helskärm med egen ikon.

Under spelet öppnar du menyn med ☰-knappen eller Esc. Världen går vidare medan menyn är öppen: den visar vem som sköter vad, miljön och vilka som är till sjöss, och har Fortsätt, Besättning, Byt miljö, Loggbok, Inställningar, Hjälp och Lämna världen. Menyn öppnas också när fliken döljs.

## Till sjöss

Världen går vidare tills du lämnar den (☰ → Lämna världen) eller ubåten går förlorad. Då visar en skärm varför, med Gå med igen. Ingenting sparas mellan besök. Bryts förbindelsen behåller du ubåten en minut medan sidan ansluter igen. Efter ett par sekunder tar besättningen över det du styrde för hand och håller djup, kurs och fart. När du är tillbaka säger loggen det, och du tar över igen när du vill.

- **De andra ubåtarna** hörs på sonaren (klassade som ubåt), ger eko av pingen, syns på radarn med tornet över vattnet och ritas i vyerna, över vattnet inom sikten och under vattnet inom 300 m. En kollision ger hål i båda.
- **Byt miljö:** i menyn föreslår du ett annat område, ljus och sjögång. Förslaget står i en minut, de andra röstar Ja eller Nej i sin meny, och säger fler än hälften ja börjar alla om i den nya miljön 10 s senare, i ytläge nära varandra.
- **Botar:** servern kan ha upp till tre botar, ubåtar som ingen styr (`UBATSSIM_BOTS`). Deras besättningar går i väg direkt och väljer en ny kurs mot djupt vatten, ett djup och en fart var 1,5–4:e minut. De håller sig inom 1,5 km från spelarna, passerar ibland en spelare på några hundra meters håll och har periskopet eller radarmasten uppe på periskopdjup, så att de syns. Loggen, menyn och sjökortet säger om en annan ubåt är en "(bot)" eller en "(spelare)". Botarna finns bara medan någon spelar, lämnar sin plats åt en spelare som kommer in i en full värld och röstar inte.

- **Delad skärm:** två spelare vid en dator eller tv styr var sin ubåt med var sin telefon. Välj **Delad skärm** på startsidan, så visar varje halva av sidan en QR-kod. Skanna koden i din halva med telefonen (vilket nätverk som helst) och gå till sjöss. Är ni två visar skärmen ubåtarna i var sin halva; är bara en kvar fyller den hela skärmen, och koden för den lediga platsen visas i ett hörn. Varje bild har en rad med namn, djup, kurs, fart, planraden och de senaste loggraderna. Telefonen är bara ditt kontrollbord och visar aldrig världen: skärmkontrollerna, instrumenten, sjökortet och sonaren, och vyn du väljer där (bryggan, periskopet, manöverrummet) visas i din halva. I yttervyn styr du kameran i din halva från telefonens tomma fält: dra för att vrida den runt ubåten, nyp för att zooma och dubbeltryck för att ställa den bakom ubåten igen. När båda har yttervyn och ubåtarna är nära varandra glider halvorna ihop till en bild, och de delas igen när ni skiljs åt eller någon byter vy. Den gemensamma bildens kamera styr ni tillsammans på samma sätt från telefonerna (dubbeltryck ger tillbaka kamerans eget läge). Delad visar varje halva en pil med avståndet till den andra ubåten, och linjen mellan halvorna lutar efter åt vilket håll den ligger. Varje ubåts hav och maskin hörs från dess sida; besättningens röst och larmen hörs i telefonen. ☰ → Koppla från skärmen tar tillbaka bilden till telefonen.

Till sjöss finns bara civil trafik: lastfartyg, färjor, fiskebåtar med trål och segelbåtar, och valar och sillstim under ytan.

- **Klockan går:** två timmar dag, tjugo minuter skymning, två timmar natt och tjugo minuter gryning, från det ljus du valde (dimma står kvar). Loggen säger när det skymmer, blir natt, gryr och blir dag. Natten flyttar spridningsskiktet och sillen.
- **Ny trafik:** var tjugonde minut kommer ett nytt lastfartyg in på en av områdets farleder, högst tre.
- **Depåfartyget:** varje område har ett depåfartyg för ankar. Bojen (gul) visar var det ligger, och **Mot bojen** styr dit.
- **Tips:** första gången något händer (ett periskop uppe, en sonarkontakt, djupt vatten, lågt batteri, natt) skriver besättningen ett tips i loggen, högst ett var 45:e sekund. Varje tips visas en gång; under Inställningar slår du av dem eller visar dem igen.
- **Banor:** i varje område ligger manöverbanor i havet för alla: genom sundet i skärgården, in över fjordens tröskel, upp genom kanjonen, back genom fyra grindar, sväva under språngskiktet, ligga stilla över vraket, gå under depåfartygets köl, en slalom mellan bojpar vid startläget och ett möte för två ubåtar. Gå in i den första grinden (gula eller röda och gröna bojar, ringar på sjökortet), så börjar tiden; Mot bojen visar vägen till nästa grind och en rad under loggen visar bana, grind och tid. De andra till sjöss får veta när du är klar, två som går samma bana tätt efter varandra gick i kolonn, och ☰ → Banor listar banorna med bästa tid hittills. Inget sparas mellan besök.

## Besättningen och du

Du väljer **fart** på telegrafen, **kurs** på kompassen och **djup**: Yta, Periskop eller vilket djup som helst. **Besättningen** bestämmer själv hur det ska gå till, utifrån läget: roder, djuproder, ballast, trim, fart, inbromsning och back. **Planraden** ovanför telegrafen säger vad den gör ("Går ned till 100 m."), och ett tryck på den visar varför, med roder, djuproder och varv. Simuleringen är densamma oavsett vem som styr: ballast, pumpar, tryckluft och hydrodynamik fungerar likadant.

### Hur besättningen väljer

Valen görs av vakthavande officer (`src/control/conn.ts`), som ensam ger order till djuproder, roder och propeller. Bara ett läge styr varje del åt gången, och planraden visar vilket.

| Situation | Besättningens val |
|---|---|
| **Djupbyte med fart** | På djuprodren, med en stampvinkel efter djupskillnaden (högst 12°, 10° på väg upp från djupet). Nedåt sjunker ubåten högst ~1 m/s, så fören går mindre ned ju fortare den går (9° i 12 knop), utom i Full fram. Närmare botten än 30 m (eller en halv minuts sjunkande) och djupare än 250 m högst 5° nedåt, också i Full fram. |
| **Djupbyte utan fart** | Stopp eller högst 1 knop: ubåten svävar med kompenseringstanken. Orkar djuprodren inte vid en låg fart, ökar maskinen till 4 knop tills djupet är nått eller du beordrar en ny fart. En dykning från ytan går i minst 6 knop när besättningen sköter farten, och ska ubåten stå still på djupet pumpar besättningen ut kompenseringen redan medan huvudballasten fylls, så att den inte sjunker förbi målet. |
| **Trim före djupbytet** | Trimassistenten pumpar direkt 80 % av det som skrovets hoptryckning och vattnets täthet ändrar på det nya djupet ("Trimmet förbereds för 90 m: lättare där."), så att ubåten inte hänger över eller under ett språngskikt i flera minuter. Resten mäts och kompenseras som förut. |
| **Upp från djupet** | Till 35 m (under de största fartygens köl), lyssna runt med en gir på 60°, och sedan upp. Stark kontakt: väntar på 35 m. |
| **Yta** | Upp på djuprodren, huvudballasten blåses på 15 m. |
| **Periskopdjup** | De sista 25 m upp och med periskopet uppe håller besättningen farten under 6 knop (inte på Full fram): en snabb ubåt skjuter över, och periskopets plym syns. Grundare än 20 m girar den med högst 15° roder, så att tornet inte bryter ytan. |
| **Gir i hög fart** | Neddykt över ~10 knop lägger besättningen mindre roder ju fortare ubåten går (~7° i 19 knop). Ett hårt roder kränger ubåten, och då går den mot djupet: en gir på 175° kostade förut 23 m i 19 knop, nu under 2 m. Giren tar upp till en halv minut längre. |
| **Lägre fart** | Ubåten glider ned i fart utan att propellern backar, vilket är tystare och sparar batteriet. Stopp, och grunt vatten förut, backar för fullt. |
| **Back** | Rodren verkar omvänt, och djupautopiloten vänder tecken. Djupbyten akterut görs med högst 5° stampvinkel. Neddykt går besättningen högst 3 knop back. |
| **I ytläge** | Djuprodren ligger i noll och ubåten flyter. Ett djupmål på 5 m eller mer startar dykningen: bryggan utryms och huvudballasten fylls. |

### Expertläge

Under ☰ → **Besättning** kan du slå på **Expertläge**. Då väljer du för varje system om **besättningen** sköter det eller om du gör det **själv**, när som helst. Utan expertläge sköter besättningen alltid manövern (djup, kurs, fart, ballast, trim och skyddsnät), och order som skulle ta över den vägras med ett besked. Laddningen kan du alltid ta över.

| System | Besättningen sköter (från start) | Du sköter själv (djup, kurs, fart, ballast, trim och skyddsnät bara i expertläge) |
|---|---|---|
| **Djup** | **Auto:** djupstyraren håller djupmålet från djupskalan. | **Hand:** du styr djuprodret. |
| **Kurs** | **Auto:** rorsmannen håller kursmålet från kompassen. | **Hand:** du styr rodret. |
| **Fart** | Maskinen följer telegrafen. | Du styr propellervarvet (panelen Fart). |
| **Ballast och brygga** | Yta, Periskop och Djup. Besättningen utrymmer bryggan, ett djupmål på 5 m eller mer i ytläge startar dykningen och ett djupmål grundare än 5 m med fylld huvudballast blåser den. Från djupare än 15 m stiger ubåten först på djuprodren, och huvudballasten blåses på 15 m. **Nödblåsning** (panelen Ballast eller Shift + S), ordern `ytläge` och skyddsnätet blåser på vilket djup som helst. Djupare än 20 m blåses då huvudballasten för först och akter några sekunder senare (från 3 s på 40 m till 15 s från 200 m), så att fören kommer upp utan att resa sig för brant. | Du fyller, blåser och stänger huvudballasten och klarar bryggan (panelen Ballast). Ett djupmål som inte går att nå med ballasten som den är ger en påminnelse. |
| **Trim** | Trimassistenten kompenserar och trimmar. | Du kompenserar och trimmar (panelen Trim). |
| **Laddning** | Maskinisten startar dieslarna och laddar batteriet när snorkeln är uppe eller ubåten ligger i ytläge, och stoppar dem när batteriet är fullt. | Du startar och stoppar dieslarna (panelen El). Att hissa snorkeln är alltid ditt beslut. |
| **Skyddsnät** | På: nödblåsning nära krossdjupet och när ubåten tagit in mycket vatten, djupgräns över botten och varning för grunt vatten. | Av. |

- **Ta över:** i expertläge, växla djup eller kurs till **Hand**, tryck på en knapp i panelerna Ballast, Trim och El (tryck på planraden), eller tryck **Ta över** i panelen. Panelens översta rad säger vem som sköter systemet, och knappen bredvid lämnar det till besättningen igen. Farten lämnar du också till besättningen med telegrafen, och loggen säger till när farten byter mellan dig och besättningen. ☰ → **Besättning** visar alla system på ett ställe, med skyddsnätet.
- **Order tar över:** en manuell order tar över systemet den gäller. Roder åt sidan sätter kursen på Hand, Trimma i panelen Trim avlöser trimassistenten, Fyll i panelen Ballast ger dig ballasten och Start i panelen El laddningen. Ett djup- eller kursmål och telegrafen lämnar axeln till besättningen igen.
- **Djuprodren behöver fart:** deras kraft växer med farten i kvadrat, så vid 3 knop orkar de knappt ändra djupet. Har djuprodret legat i fullt utslag i 30 s utan att djupet ändrats, mer än 1 m från målet, säger djupstyraren till. Medan huvudballasten fylls vid dykning från ytan räknas det inte, eftersom det då är luften som håller ubåten uppe. Sköter besättningen farten ökar maskinen till 4 knop tills djupet är nått och går sedan tillbaka till din fart. En ny fartorder avslutar ökningen direkt, så Stopp efter Full fram blir full back och inte 4 knop. Orkar rodren inte heller då, till exempel på periskopdjup i 3 knop med periskopet uppe, håller maskinen 4 knop tills du ändrar djup eller fart. Sköter du farten själv får du ett besked att öka till minst 4 knop.
- **Sväva utan fart:** är fartmålet högst 1 knop (till exempel Stopp) ökar besättningen inte farten. I stället svävar den: gör ubåten några hundra kilo tung eller lätt med kompenseringen, så att den sjunker eller stiger högst ~7 m i minuten, och gör den neutral i god tid före djupmålet, eftersom pumpen bara tar 6 liter i sekunden. 30 m tar ungefär 6–7 minuter, och planraden säger ungefär hur länge. Djupvisningen visar "svävar". Långt från målet går det fortare med Sakta fram: besättningen går då 8 knop till djupet. Det kräver att besättningen sköter djupet, farten och trimmet. Dyker ubåten från ytan till ett djup där den ska stå still, pumpar besättningen ut det mesta av dyktyngden medan huvudballasten fylls, och ubåten sjunker lugnt till målet. Vågorna suger en ubåt nära ytan uppåt och flyttar den upp och ned. Besättningen märker det när ubåten inte sjunker som den ska och gör den tyngre tills den står still på målet. I måttlig eller grov sjö på periskopdjup går det inte att stoppa: besättningen håller 4 knop trots Stopp, så att djuprodren biter, och loggen säger från vilket djup det går att ligga still. Mot land, eller in på vatten som är för grunt att gå neddykt i, håller den inte den farten: ubåten ligger då still, vågorna lyfter den mot ytan, och loggen säger att du ska backa undan och ge en ny kurs. Farten kommer tillbaka först när du ger en ny kurs, fart eller djup. Lyfter vågorna ubåten medan den går långsamt tar besättningen in vatten, och går 8 knop en stund om den kommit för grunt. Sköter du trimmet får du ett besked om att ändra djupet med In och Ut i panelen Trim. I språngskiktet blir ubåten lättare ju djupare den kommer, och på stort djup tyngre när skrovet trycks ihop: håll koll på Flytkraft.
- **Utan ryck:** tar du över djup eller kurs ligger rodren kvar där autopiloten hade dem. Lämnar du tillbaka dem sätts målen till nuvarande djup och kurs.
- **Instrumentpanelen** följer valen: tar du över kursen visas rodret, trimmet flytkraft och tankar, ballasten HP-luften, laddningen dieslarna, snorkeln och elförbrukningen.
- **Första gången** visas en kort introduktion.
- **Trimassistenten** ger vanliga order, och varje order kvitteras i loggen, till exempel `Kompensera ut 150 liter, ja`. Den är begränsad av pumparnas kapacitet (5–6 l/s), så den hinner inte rädda allt.
  - **Kompensering:** när ubåten är nedsänkt med full huvudballast och har legat stilla på sitt djup en stund, pumpar assistenten bort flytkraftsöverskottet i portioner om högst 200 l (500 l när felet är över ett ton). Små avvikelser (±50 kg) lämnas. Under 4 knop och mer än 1 m från djupmålet siktar den på 150 kg tung eller lätt per meter (högst 450 kg) i stället för neutral.
  - **Trim:** behöver djuprodret hela tiden ligga i samma riktning för att hålla djupet, flyttas vatten mellan trimtankarna.
- **Skyddsnätet:**
  - Nödblåsning under 255 m (85 % av krossdjupet 300 m), eller om ubåten sjunker fortare än 2 m/s under 250 m.
  - **Största dykdjup 250 m:** ett djupare mål blir 250 m ("Största dykdjup är 250 m med skyddsnätet på: besättningen går dit."), och djupskalans streckade linje står där. Förut tog besättningen målet och nödblåste sedan själv på 255 m. Utan skyddsnät (expertläge) gäller ditt djup.
  - Djupmålet begränsas så att det är minst 10 m under kölen, under ubåten och så långt fram som ubåten går på en minut (minst 150 m). När vattnet blir djupare igen går besättningen tillbaka till ditt djup ("djupare vatten, tillbaka till 150 m").
  - **Grunt förut:** stiger botten fortare än ubåten hinner upp, eller har ubåten i ytläge mindre än 3 m under kölen förut, varnar besättningen och saktar in till 4 knop. Så länge botten stiger (och 30 s efter) håller den farten under 4 knop vad du än beordrar, också Full fram; telegrafen visar din fart och skälet "grunt förut". I ytläge står det "Gir undan.": besättningen bromsar men styr inte runt grundet. **Land förut** neddykt i mer än 5 knop (en strand eller en fjordsida inom stoppsträckan), eller en botten som stiger för brant för att ubåten ska hinna upp (slutet på en kanjon): besättningen slår full back och girar 60° åt det håll där vattnet är djupare, och går inte upp mot ytan. Den girar bara dit där det är fritt också på vägen runt, annars stannar den rakt fram. Neddykt stannar den för land inom stoppsträckan också i lägre fart. **I 5 knop eller mindre i ytläge, och back,** stoppar besättningen när det är land rätt i ubåtens väg inom stoppsträckan (113 m från 4 knop, 87 m från stillastående; "land rätt förut" eller "land rätt akterut"), och därifrån går den inte åt det hållet igen: en ny fartorder vägras med en rad i loggen, och telegrafen visar skälet "land förut". Är landet lite längre bort, upp till 113 m, går besättningen dit i högst 2 knop och stoppar på 87 m, så att ubåten går att flytta också i ett trångt sund. Backa undan och gir sedan. Land vid sidan om räknas inte, så ett sund går fortfarande att gå igenom i 4 knop, och i en gir följer blicken girens bana fram till den beordrade kursen. Ger du en kurs som leder in i land inom stoppsträckan saktar besättningen in till 4 knop redan under giren ("land på den nya kursen"). Grunt förut håller också besättningens egen fart (för djuprodren eller ett djupbyte) under 4 knop, och i mer än 5 knop backar maskinen för fullt ned till 4 knop. **Still under ytan med ytan som mål** (stoppad för land efter en dykning, till exempel) blåser besättningen huvudballasten efter 20 s; har skyddsnätet i stället begränsat djupet till 5–7 m svävar den på 8 m. **Driver mot grund:** står ubåten still och driver med strömmen mot grunt vatten varnar besättningen och går fram eller back 2 knop bort från grundet tills det ligger dubbelt så långt bort som vakten tittar (ett par minuter), och stannar sedan igen ("Ubåten är fri från grundet"). Kommer den inte längre från grundet på fyra minuter säger besättningen att den inte får ubåten fri och låter maskinen gå: ge då själv fart och kurs. Den väljer det håll som går fritt längst med drivningen på vägen; den går också när inget håll är helt fritt. **Ström tvärs kursen:** besättningen räknar med att strömmen sätter ubåten, och stoppar inte där den stoppade ubåten skulle drivas på ett grund inom ett par minuter, utan dessförinnan ("strömmen sätter mot grund förut"). Det gör den bara när det är land längre fram på kursen: en ubåt som passerar ett skär fritt går vidare.
  - Varning i loggen när det är mindre än 10 m under kölen.

## Styrning

### Skärmkontrollerna

Kontrollerna längst ner visas alltid, på dator och mobil.

| Kontroll | Var | Funktion |
|---|---|---|
| **Yta / Periskop / Djup** | Vänster | Vilket slags djup du vill ha; det som gäller lyser. **Yta** är en vanlig stigning (se [Hur besättningen väljer](#hur-besättningen-väljer)). **Periskop** är 13 m, och i ytläge dyker ubåten dit. **Djup** går tillbaka till ditt senaste djupa djupmål (först 50 m). |
| **Djupskala** | Vänster | Visar djupet (vit linje), djupmålet (blå pil), periskopdjupet, botten (brun) och skyddsnätets gräns (röd streckad). Skalan är kvadratisk, så de grunda metrarna får plats. En vit pil visar djupet om 45 s, och när ändringen är jämn står ungefärlig tid kvar längst ned på skalan. Tryck eller dra för att välja djup i steg om 5 m. Målet sätts när du släpper. På en liggande mobil ändrar **▲ 5** och **▼ 5** målet 5 m i taget, och upprepas när du håller in dem; på en stående är draget på den höga skalan fint (se [Mobil](#mobil)). |
| **Kompass** | Höger | Visar 60° åt varje håll från kursen (röd linje), med kursmålet. Tryck eller dra för att välja kurs i steg om 5°. Bojen (depåfartyget) syns som en gul prick, och **Mot bojen** styr mot den. |
| **Planraden** | Mitten, ovanför telegrafen | Vad besättningen gör just nu, till exempel "Går ned till 100 m." eller "Låter farten avta mot 4 knop." Ett tryck öppnar detaljerna. |
| **Auto / Hand** (expertläge) | Vid djupskalan och kompassen | Vem som styr djupet och kursen. På en liggande mobil en knapp som visar Auto eller Hand (gul) och växlar vid tryck. |
| **Djuproder** (expertläge, Hand) | Vänster | Visar djuprodrets order och utslag. Tryck eller dra för en vinkel. **▲ Upp** / **▼ Ned** ändrar 5°, **Noll** lägger det i noll. |
| **Roder** (expertläge, Hand) | Höger | Visar rodrets order och utslag. Tryck eller dra för en vinkel. **◀ BB** / **SB ▶** ändrar 5°, **Mitt** lägger det midskepps. |
| **Maskintelegraf** | Mitten | Full, Halv och Sakta back, Stopp, och Sakta, Halv, Marsch och Full fram. Sakta och Halv är 2 och 4 knop back och 4 och 8 knop fram, och Marsch (marschfart) är 12 knop. Full back och Full fram är toppfarterna, 7 och 19 knop, så maskinen går för fullt (bakåt når ubåten ~6,5 knop, framåt 18,9 neddykt, i Östersjöns bräckta vatten ~17, och i ytläge bara ~11, eftersom vågorna den gör håller emot). Läget som gäller lyser, och klockan slår vid varje ny order. Den beordrade farten står i instrumentpanelen. När besättningen tillfälligt kör en egen fart, till exempel 8 knop när den stiger från djupet, 4 knop när djuprodren behöver fart eller högst 6 knop nära periskopdjup, står den och skälet ovanför telegrafen ("6 kn · periskopdjup"). Telegrafen dimmas då, men ditt läge har kvar en kontur, och när besättningen är klar går telegrafen tillbaka dit. Du kan ändå ge en ny order, och den gäller direkt. På mobil är telegrafen ett reglage: tryck eller dra längs det, och läget skickas när du släpper. |
| Detaljerna | Tryck på planraden | Öppnar panelen som visades senast, först Manöver. Flikarna Manöver, Ballast, Trim, Fart och El byter panel. Knapparna som tar över manövern (Fyll, Blås, Kompensera, Trimma, Varv och Ta över i Ballast, Trim och Fart) finns bara i expertläge. |
| Panelen **Manöver** | | Vad besättningen gör och varför, djup, fart och kurs mot målen, stampvinkel, girhastighet, djuproder, roder, varv och axeleffekt. |
| Panelen **Ballast** | | **Nödblåsning** (blåser båda tankarna på vilket djup som helst, full fart och djupmålet ytan; besättningen behåller ballasten), huvudballasttankarna med fyllnadsgrad, Fyll / Blås / Stäng för, akter och båda, bryggan (Klart bryggan, Bemanna) och HP-luften. |
| Panelen **Trim** | | Flytkraft, stampvinkel, pumparna, kompenserings- och trimtankarna. Kompensera in / ut och trimma för / akter, 100 eller 500 liter. |
| Panelen **Fart** | | Fart, varvtal och axeleffekt. Sköter besättningen farten: fartmålet ±1 knop. Sköter du den: varvtalet ±10 rpm och 0 rpm. |
| Panelen **El** | | Batteriets laddning, elförbrukningen, snorkeln (Upp / Ned), dieslarna (Start / Stopp) och länspumpen, med vattnet i varje avdelning som läcker. |
| **Vyknapparna** | En kolumn mitt i högerkanten (låga fönster: mellan telegrafen och kompassen; mobil: under Vyer) | Ikoner, uppifrån: ögat byter vy, sjökortet och sonarbågarna öppnar sjökortet och sonaren, och under dem hissar och sänker periskopet, snorkeln och radarn masterna (en mast som är uppe lyser). |

En flik eller planraden är gul när du sköter något av systemen själv. Håll in rodrens knappar så upprepas de, och fortare ju längre du håller.

**Ångra ett drag:** tryck Esc, eller dra långt åt sidan om skalan innan du släpper, så ges ingen order. Höger musknapp ger ingen order. **Med tangentbordet:** Tab går mellan knapparna, och Enter eller mellanslag trycker på den som är markerad. Efter ett klick är mellanslag åter Håll kurs och djup.

Vyknapparna gör samma sak som V, P, N, K och H, och Zoom och Brg uppe till höger samma sak som Z och B. **Ögat** byter mellan yttre vy, brygga, periskop, manöverrum och genomskärning (C går direkt till snittet). Periskopet och snorkeln visas när ubåten är grundare än 25 m eller en mast är uppe. Ögat visas alltid: djupt byter det mellan yttre vy, manöverrum och snitt. **Sjökortet** (K) och **sonaren** (H) öppnar sjökortet och sonaren (se [Sonar och sjökort](#sonar-och-sjökort)).

**Loggboken** visas alltid, överst i mitten, och tar liten plats: högst två rader i ett halvgenomskinligt fönster. En ny rad syns en stund och tonas sedan ut: kvitton efter 2,5 s, information efter 4 s och varningar och fel (röda) efter 6 s, långa rader lite längre. Varningar och fel syns också i genomskärningen och på mobil med sjökortet, sonaren eller instrumentpanelen öppen, där vanliga rader är dolda, och en vanlig rad skjuter inte undan en varning. Fönstret tonas ut med den sista raden, så när inget händer ligger ingenting över bilden. Tryck på loggen medan den syns för de senaste raderna, och tryck igen eller Esc för att stänga. Hela loggboken finns under ☰ → **Loggbok**.

### Mobil

På skärmar som är smalare än 840 px (också surfplattor på höjden) eller lägre än 500 px är vyn avskalad, så att 3D-bilden får plats:

- **Statusraden** överst visar tid, fart genom vattnet (liggande), vatten under kölen (när det är under 300 m), trim, batteriet och, vid en läcka, vattnet som kommit in. Djup, kurs och fart syns redan på kontrollerna. Tryck på statusraden för hela instrumentpanelen och igen för att stänga den.
- **Loggboken** ligger under statusraden (liggande: mellan statusraden och Vyer ▾). Varje rad kortas till två textrader, och hela texten finns i historiken.
- **Stående** är kontrollerna en låda med flikar, så att bilden får skärmen:
  - Längst ner ligger flikarna **Styr**, **Karta**, **Sonar** och **Vyer**.
  - Ovanför dem visar tre rutor läget och målet: **Djup** ("2 m → yta"), **Kurs** ("092° → 090°") och **Fart** ("7,9 kn → Halv fram"; medan besättningen kör en egen fart står skälet där). Ovanför rutorna ligger planraden.
  - Ett tryck på en ruta öppnar reglaget ovanför den, ett i taget: den höga **djupskalan** med Yta, Periskop och Djup bredvid, **kompassen** med Mot bojen, eller **telegrafen** med en knapp per läge (fram i övre raden, Stopp och back under). Ett tryck på djupskalan väljer djupet där, och ett drag därifrån flyttar målet i fina steg; ett långt drag slutar på djupet under fingret. Tryck på rutan igen, på bilden eller Esc för att stänga. I expertläge ligger **Auto / Hand** och mätarna för djuproder och roder där, och rutan säger Hand.
  - **Karta** och **Sonar** öppnar sjökortet och sonaren över skärmens nedre del; ett tryck på fliken igen, eller på Styr, stänger. **Vyer** har Vy och masterna (Periskop, Snorkel, Radarmast). Zoom, Brg, Ovan, Hela och Plats ligger kvar uppe till höger.
- **Liggande** ligger djupskalan och planraden under vänster tumme och kompassen och telegrafen under höger, med mitten fri; en panel öppnas i mitten under statusraden. **Vyer ▾** uppe till höger fäller ut vyknapparna (ikonerna) och Zoom och Brg, och ett val fäller ihop dem igen. Telegrafen är ett reglage: mellan två lägen visar det den beordrade farten, och medan besättningen kör en egen fart den farten och varför. I expertläge är **Auto / Hand** en knapp per axel, och ▲ 5 / ▼ 5 ändrar djupmålet 5 m.
- **Planraden** visar bara texten (inte lägets namn) och bryts på två rader.

### Tangentbord

Piltangenterna följer Auto / Hand (Hand bara i expertläge). Håll in en piltangent så upprepas den i samma takt som en skärmknapp. Andra tangenter verkar en gång per tryck, hur länge du än håller.

| Tangent | Besättningen | Hand (expertläge) |
|---|---|---|
| ← / → | Kurs 10° babord / styrbord | Roder 5° babord / styrbord |
| ↑ / ↓ | Djup 5 m grundare / djupare | Djuproder 5° upp / ned |
| Mellanslag | Håll nuvarande kurs och djup | Roder (eller djuproder) i noll |
| Shift + ↑ / ↓ | Telegrafen ett läge fram / back | Varv ±10 rpm |
| D / S | Dyk (djupmål periskopdjup, 13 m, om inget djupare mål finns) / Yta (stigning, huvudballasten blåses på 15 m) | Samma |
| Shift + S | Nödblåsning: båda huvudballasttankarna blåses på vilket djup som helst, full fart och djupmålet ytan | Samma |
| V | Byt vy (yttre, bryggan, periskopet, manöverrummet, genomskärningen). Besättningen bemannar bryggan i ytläge. | Byt vy (bryggan måste vara bemannad) |
| Z i manöverrummet | Skrovet i glas eller som vanligt | Samma |
| ← / → i manöverrummet | Nästa eller föregående plats (Shift + ←/→ styr) | Samma |
| ↑ / ↓ i manöverrummet | Gå framåt eller bakåt dit du tittar | Samma |
| P | Periskop upp / ned | Samma |
| Z | Periskopets förstoring, 1,5× / 6× (i genomskärningen: från sidan / ovanifrån / ubåten i glas) | Samma |
| C | Genomskärning på / av | Samma |
| + / − | Zooma genomskärningen | Samma |
| B | Rapportera bäringen dit periskopet eller blicken pekar | Samma |
| ← / → i periskopet | Vrid periskopet (Shift + ← / → styr) | Samma |
| Esc | Stäng loggens historik, en öppen panel, sjökortet eller sonaren, lämna en vy, eller pausa | Samma |
| N | Snorkel upp / ned | Samma |
| Y | Radarmast upp / ned | Samma |
| X | Radarn sänd / tyst (hissar masten) | Samma |
| A | En ping med den aktiva sonaren | Samma |
| G | Dieslarna start / stopp (tar över laddningen) | Samma |
| K / H | Sjökortet / sonaren | Samma |
| M | Ljud av / på | Samma |

På mobil ersätts instrumentpanelen av statusraden (se [Mobil](#mobil)).

Mus och finger styr kameran: dra för att vrida och nyp eller scrolla för att zooma. Kameran följer ubåten.

### Back

Ubåten backar med telegrafen (Halv back) eller med Shift + ↓ förbi noll. På Hand går det med negativt varvtal i panelen Fart. Instrumentpanelen visar då **BACK** framför farten, och maskintelegrafens klocka slår vid varje ny fartorder.

- **Stopp** gör som en besättning: maskinen backar för fullt tills farten är under ungefär 1 knop och minskar sedan backvarvet med farten som är kvar, så att ubåten ligger still där den stannade och inte börjar gå bakåt. I ett stopp från fart framåt vänds axeln fortare än vid andra fartbyten (0,5 varv/s² i stället för 0,15). Från 8 knop står den still efter ~43 s och 93 m (från 19 knop ~71 s och 313 m), från 2 knop efter ~11 m, och ett Stopp i 1 knop tar ~5 m.
- **Inbromsning:** medan ubåten fortfarande går framåt får drivningen backa med upp till 180 rpm, begränsad av motorns moment och effekt. Gränsen på 108 rpm gäller när ubåten går med aktern först.
- **Propellern** ger ungefär 60 % av dragkraften bakåt, och motorn tillåter högst 108 rpm back. Toppfarten bakåt blir ~6,5 knop (Full back) i ytläge, och det tar några minuter att komma upp i fart.
- **Neddykt högst 3 knop back.** Akterut är ubåten instabil: vattnets moment på skrovet (Munk-momentet) vrider fören bort från strömmen i stället för mot den, och det växer med farten i kvadrat. Sköter besättningen farten går den högst 3 knop back neddykt, vad telegrafen än står på, och instrumentpanelen säger "back neddykt". Kursstyraren styr dubbelt så hårt akterut.
- **Styrfart i sjögång** ("styrfart"). I ytläge vrider vågorna ubåten lika hårt hur sakta den än går, men rodret tar bara med fart. Ligger rodret dikt och ubåten ändå inte kommer till kursen (i grov sjö i 3 knop tvärs sjön, i måttlig sjö i 2), går besättningen 6 knop tills ubåten ligger på kursen, och behåller dem om kursen inte går att hålla långsammare. Sköter du farten själv säger loggen till.
- **I ytläge går besättningen fram för att gira** ("fram för giren"). Akterut sitter rodret i den ände som går först och ger avdrift i stället för gir, och tornet är torrt och håller inte emot. Beordrar du en ny kurs medan ubåten backar går besättningen därför fram 3 knop, girar till kursen och backar sedan igen (30° tar ett par minuter). Avbryter land förut giren backar besättningen undan och försöker igen när det finns plats. Rakt bakåt i lugnt vatten håller Sakta, Halv och Full back kursen; runt 3 knop back håller rodret den inte, så där backar besättningen 2,4 eller 3,5 knop i stället ("för rodret"; bara i lugnt vatten, i sjögång backar den som beordrat). I sjögång girar besättningen i högst 3 knop back ("gir akterut"), och i tvärsjö räcker inte rodret: fören viker av tills aktern pekar mot sjön.
- **Rodren verkar omvänt**, eftersom vattnet kommer bakifrån. Roder styrbord vrider fören åt babord, och djuproder ned lyfter fören. På Hand får du styra omvänt.
- **Djupstyraren och rorsmannen** (Auto) vet om att ubåten backar och vänder sina utslag själv. Den byter riktning när farten genom vattnet har passerat ±0,2 m/s och börjar då om från noll. Vid back tillåter den högst 5° stampvinkel, så djupändringar går långsamt.
- **Skyddsnätet** tittar efter grunt vatten åt det håll ubåten rör sig, alltså akterut vid back. Trimassistenten flyttar inget trimvatten medan ubåten backar.
- **Stoppa i god tid.** Ubåten glider länge. Fartautopiloten bromsar med propellern, men stoppet från 4 knop back tar ändå omkring en minut.

## Vyer

| Vy | Var du står | När den finns |
|---|---|---|
| **Yttre** | Bakom och ovanför ubåten. Dra för att vrida, nyp eller scrolla för att zooma. | Alltid |
| **Bryggan** | Överst i tornet. Dra för att titta runt. Kompassband med bäring och bojens riktning. | När bryggan är bemannad, i ytläge |
| **Periskopet** | I periskophuvudet: hårkors, bäringsskala och förstoring 1,5× eller 6×. Vrid med ←/→ eller genom att dra. | När periskopet är uppe |
| **Manöverrummet** | Inne i ubåten. Gå runt i alla rum med ↑ / ↓ eller ett tryck på durken, eller gå till en av nio platser: fem i manöverrummet och en i vart och ett av de andra rummen. Dra för att titta runt, och gör skrovet till glas med Z. | Alltid (Vy) |
| **Genomskärning** | Utanför ubåten, som är uppskuren längs mittlinjen (från styrbord) eller genom övre däck (ovanifrån), eller hel med genomskinliga skrov (Glas). | Alltid (Vy eller C) |

- **Bryggan** är bemannad i ytläge. Den måste utrymmas innan ubåten dyker:
  - Sköter besättningen ballasten utryms bryggan automatiskt när du trycker Dyk (D).
  - Sköter du ballasten själv trycker du Klart bryggan i panelen Ballast (eller `klart bryggan`). Annars vägrar ubåten att fylla huvudballasten.
  - Når vattnet över brygglisten utryms bryggan, och vyn byter till den yttre.
- **Lågtrycksblåsaren** går när bryggan är bemannad och håller huvudballasten torr i sjögång.
- **Genomskärningen** visar alla avdelningar utan människor: förrummet (bogsonarens elektronik i skåp, förråd och lastluckan), manöverrummet (två däck: manövercentral med sonar och radio, pumprum och HP-luft), bostäder och batterirum (två däck), maskinrummet med två dieselgeneratorer och elmotorrummet med huvudmotorn. Dörrar i skotten och lejdare binder ihop rummen från för till akter. Utanför tryckskrovet syns sonardomen, huvudballasttankarna, tornet med masterna och bryggan, och akterpiken med styrmaskinerna.
  - **Det som rör sig:** vattnet i tankarna har en vågrät yta också när ubåten lutar. Bubblor syns när huvudballasten ventileras eller blåses, pilar när pumparna går, och HP-flaskorna lyser efter trycket. Axeln snurrar med propellern, och periskopmasten, rodren och djuprodren rör sig.
  - **Så används den:** dra för att vrida, och scrolla, nyp eller tryck + / − för att zooma. Z, eller knappen bredvid **Hela**, byter i tur och ordning mellan snittet från sidan, snittet ovanifrån (**Ovan**) och ubåten i glas (**Glas**): då är inget bortskuret, skroven är genomskinliga och ubåten går att vrida hela varvet. **Hela** visar hela ubåten igen. Tryck på ett rum, en tank eller tornet, så markeras det, vyn zoomar dit och en ruta visar vad som finns där och läget just nu, till exempel tanknivå, pumpar, tryck på skrovet, HP-luft och motorvarv.
  - **Det som lever:** vatten i en läckande avdelning (med vågrät yta), batterierna som lyser grönt när de laddas och gult och rött när de tar slut och dieslarna som skakar när de går.
  - **På små skärmar** döljs kontrollerna och instrumentpanelen medan snittet visas. Vy, C eller Esc går tillbaka.
- **Manöverrummet** är vyn inifrån, den som djupt nere visar hur ubåten mår utan att se ut. Inga människor, samma inredning som i genomskärningen.
  - **Platserna:** ←/→ eller **Plats** (uppe till höger, på en liggande mobil under Vyer ▾) går mellan **Periskopet**, **Pulpeten**, **Ballastpanelen**, **Plottbordet** och **Sonarhytten**, ned till **Pumparna** och vidare genom dörrarna till **Mässen**, **Dieslarna**, **Huvudmotorn** och **Förrådet**. Ögat går dit runt möblerna i stället för att hoppa, fortare när det är långt. Dra för att titta runt, hela varvet. Shift + ←/→ styr som vanligt.
  - **Gå runt:** ↑ / ↓ går framåt och bakåt åt det håll du tittar, och ett tryck på durken går dit. Möblerna, skotten och skrovet står i vägen, och längs en möbel glider du vidare. I manöverrummet ändrar ↑ / ↓ alltså inte djupet: använd djupskalan.
  - **Hela ubåten:** genom dörrarna kommer du till förrummet för om manöverrummet och till bostäderna, maskinrummet och elmotorrummet akter om det. I förrummet och maskinrummet ligger golvet lägre, och där går du på trappsteg. En stängd dörr är stängd: då går det inte att komma förbi, och Plats hoppar över rummen bakom den. Dieslarna skakar när de går, axeln snurrar med propellern, och vatten syns i det rum som läcker. Luckan i manöverrummets durk leder ned till pumprummet: tryck på den för att klättra ned, och på lejdaren för att komma upp. Ljudet följer med dig: dieslarna dånar i maskinrummet, huvudmotorn i elmotorrummet och pumparna och kompressorerna i pumprummet. Batterirummet är fyllt av celler och går inte att gå i.
  - **Glasskrovet:** **Z**, eller knappen **Glas** under Plats, gör tryckskrovet till glas, så att du ser havet, botten, fartygen och djuren utanför medan du går omkring. Spanten, durken, skotten och utrustningen är kvar. Samma knapp (**Skrov**) ger skrovet tillbaka.
  - **Skärmarna** visar simuleringen: pulpeten djup, fart och kurs med målen, roder och djuproder (beordrat och verkligt) och en krängningsmätare med stampvinkeln; ballastpanelen tankarnas nivåer, lampor för ventiler och blåsning, HP-luften, batteriet och dörrarna; plottbordet sjökortet med kölvattnet, bäringslinjerna och bojen; sonarhytten ett vattenfall med bäringarna. **Tryck på en skärm** så öppnas panelen Manöver eller Ballast, sjökortet eller sonaren.
  - **Ljuset** är vitt, och rött på natten och i skymningen och med periskopet uppe. **Larmlampan** snurrar vid läcka, grundstötning, nödblåsning och nära krossdjupet. Grundstötningar och kollisioner skakar rummet (en kollision direkt vid första beröringen, med smällen, och sedan efter hur hård stöten var), och läcker ett rum syns vattnet på durken där. Dörrarna i skotten står öppna eller stängda som i simuleringen, och en lampa hänger alltid rakt ned när ubåten stampar och krängar.
  - Hissas periskopet går vyn till periskopet när det är uppe.
- **Periskopet** tar 8 s att hissa. Vyn öppnas när det är uppe. Huvudet når över vattnet ner till ungefär 14 m djup i stilla sjö. I grov sjö kan vågtopparna skölja över det. Över 6 knop vibrerar bilden, och den våta masten ger motstånd.

## Stigning, ballast och fart

Som på en riktig ubåt är huvudballasten full under vatten. Djupet ändras med fart och djuproder, och kompenseringen finjusterar. Huvudballasten blåses bara vid ytläge (på 15 m) och vid nödblåsning.

- **Upp från djupet** (besättningen sköter djup och fart, målet grundare än 35 m och ubåten djupare än 40 m): besättningen går upp i minst 8 knop med högst 10° stampvinkel, planar ut på **35 m** (under de största fartygens köl) i 4 knop och **lyssnar runt**: en kursändring på 60° i en minut, så att sonaren hör akterut också. Hörs ett fartyg nära (stark kontakt inom ungefär 3 km) stannar den på 35 m och säger till. Den lyssnar igen var 30:e sekund och går upp när fartyget har passerat; en ny djuporder tar ubåten upp direkt. Annars går den upp till målet i 6 knop och sedan tillbaka till din fart. Med Full fram beordrad före djupmålet går den upp direkt, utan att lyssna. Mot ytan blåses huvudballasten på 15 m. En ny fart framåt ändrar inte stegen: besättningen stiger i den farten om den är högre än 8 knop, lyssnar ändå i 4 knop och går över till din fart när ubåten är uppe. En ny kurs under lyssnandet tar ubåten upp direkt. Stopp, back, Full fram eller att du tar över djup eller fart avbryter, och loggen säger "Stigningen avbruten." Är den nya farten Stopp svävar besättningen upp i stället, mycket tystare men långsammare: från 150 m till periskopdjup ~18 min mot ~9 min.
- **Nödblåsning går alltid till ytan:** en blåsning från djupare än 20 m (Nödblåsning, Ytläge eller skyddsnätets) fullföljs. En djuporder eller Dyk under tiden vägras: "Nödblåsning pågår, ubåten går till ytan. Dyk igen därifrån." Tar du själv över ballasten i panelen Ballast är det ditt beslut.
- **Maskinen stoppas under nödblåsningen** när ubåten stiger fortare än 1 m/s: luften lyfter den. Med fart i en snabb stigning gick fören ned mot fullt djuproder (24° från 250 m i 12 knop) och propellern drev ubåten nedåt och akterut. Planraden säger "Nödblåsning: upp till ytan, maskinen stoppad."
- **Tryckluften räcker till ungefär en nödblåsning från djupet:** från 255 m sjunker flaskorna från 250 till ~15 bar. **Kompressorerna** fyller på dem i ytläge och med snorkeln uppe (från tomt till 250 bar på ~25 min, 60 kW från elen; KOMPR i panelen Ballast), och loggen säger "Luftflaskorna är fulla" när de är klara. Under 100 bar varnar besättningen. Räcker luften inte för att blåsa på det djup ubåten är på (flasktrycket under 1,15 gånger havstrycket, och ubåten stiger inte av sig själv), avbryts nödblåsningen: "Tryckluften räcker inte för att blåsa på 200 m (14 bar). Besättningen går upp på djuprodren." Besättningen stiger då med minst 8 knop som vid en vanlig stigning, och djuporder fungerar igen. Förut låg ubåten kvar på djupet i en kvart med djuporder vägrade.
- **En grund blåsning kan ångras:** beordrar du ett djup under ytan medan huvudballasten blåses på 15 m stoppar besättningen blåsningen, ventilerar och dyker till målet.
- **Utan fart** (du sköter farten och står still, eller batteriet är slut) svävar besättningen med kompenseringen, högst ~7 m i minuten och inte högre än 8 m, och säger "Ingen fart: djuprodren biter inte. Ge fart framåt, eller Nödblåsning." Den blåser aldrig själv.
- **Kompenseringspumpen** orkar mindre mot havstrycket: ut går hälften så fort på 200 m som vid ytan, in fortare.

Besättningen ändrar farten bara när den sköter farten: Stopp (full back tills farten är borta), back neddykt (högst 3 knop), en beordrad gir medan ubåten backar i ytläge (fram 3 knop för giren, sedan back igen; i sjögång högst 3 knop back), djuprodren orkar inte (minst 4 knop), stigning från djupet (8 knop, sedan 4 knop från 35 m), grunt förut (under 4 knop så länge botten stiger), land förut (Stopp, och ingen fart åt det hållet medan det är land rätt i vägen inom stoppsträckan; högst 2 knop strax utanför den), djupbyte på mer än 30 m i lägre fart (8 knop tills djupet är nått), ubåten sjunker förbi djupet i en beordrad fart under 6 knop, till exempel med en läcka (6 knop), grundstötning (Stopp), nödblåsning som stiger fort eller har fören mer än 15° ned när luften redan bär ubåten (maskinen stoppad), luften räcker inte för nödblåsningen (minst 8 knop), mer än 30 ton vatten inne (nödblåsning och 8 knop), fast i en trål (back 3 knop). Nödblåsning-knappen ger full fart fram.

## Instrumentpanelen

Panelen uppe till vänster visar från början bara tid, djup, fart, kurs, vatten under kölen och batteri, och det du sköter själv. I expertläge står stampvinkel, roder och djuproder alltid kvar på samma plats. Resten ligger under knappen **Mer ▾** längst ned. På mobil visas hela panelen när du trycker på statusraden.

- **Djup, fart och kurs:** med målet (→) när besättningen sköter dem. I ytläge visar djupet "→ yta": ubåten flyter och djuprodret ligger i noll. Farten är farten genom vattnet, som loggen mäter.
- **Stampvinkel och krängning.**
- **Under köl:** det minsta vattnet under fören, mitten och aktern, med stampvinkeln: med fören ned är det fören som når botten först. Rött under 5 m och vid grundstötning.
- **Roder och djuproder:** verkligt utslag och kommenderat utslag (orange markering). Rodren rör sig med begränsad hastighet, ~4°/s.
- **Trim:** Tung, Neutral eller Lätt (±100 kg), och Ytläge när ubåten inte är helt nedsänkt.
- **Batteri:** laddningen i procent, "↑ laddas" när dieslarna laddar. Gul under 30 %, röd under 10 %.
- **Vatten inne:** visas när ubåten läcker, med inflödet i l/s.
- **Det du sköter själv** visas i huvudpanelen: djuproder och stampvinkel på Hand, roder på Hand, varvtal och effekt för farten, flytkraft och tankar för trimmet, tankar och HP-luft för ballasten, dieslar, snorkel och elförbrukning för laddningen.
- **Under "Mer ▾"** (knappen längst ned i panelen, hopfälld från start; på mobil visas allt): djupändring, fart och kurs över grund, strömmen, varvtal, axeleffekt, elförbrukning, dieslar, snorkel, vatten inne, nivån i varje tank, ventil- och blåsstatus, HP-luftens tryck och flytkraftsöverskott (+ = lätt, − = tung).

## Batteri, diesel och snorkling

Under vattnet går ubåten på batteriet. Det rymmer 6 MWh och är fulladdat när spelet börjar.

- **Förbrukning:** elmotorn (axeleffekten / 92 %), hotellasten (60 kW: ljus, ventilation, elektronik) och länspumpen. Vid 4 knop räcker batteriet i ungefär två dygn, vid 8 knop i 16 timmar och vid full fart under två timmar. I ytläge kostar farten mer: 8 knop tar ~370 kW, 10 knop ~1,3 MW och Marsch nästan full effekt, mer än dieslarna ger, så batteriet töms. Neddykt tar 12 knop ~0,8 MW.
- **Tomt batteri:** motorn får bara det dieslarna ger. Utan dieslar stannar propellern.
- **Laddning:** två dieselgeneratorer ger tillsammans 1,2 MW. De behöver luft: i ytläge, eller på periskopdjup med **snorkeln** uppe (snorkelknappen, N eller `snorkel upp`). Snorkelns huvud når över vattnet till ungefär 14 m djup. Sköljer en våg över huvudet stängs ventilen, och dieslarna går några sekunder på luften i båten innan de stannar. Över 80 % tar cellerna emot allt mindre laddning.
- **Varningar** i loggen vid 30, 15 och 5 % och när batteriet är tomt.
- **Snorkling hörs:** dieslarna höjer ubåtens egen ljudnivå med 24 dB, och snorkeln ryker när de går (se [Sonar och sjökort](#sonar-och-sjökort)).

## Läckage och skador

Vatten kan tränga in i tryckskrovets avdelningar genom hål. Inflödet är Q = Cd·A·√(2Δp/ρ), så det växer med djupet.

- **Hål uppstår** vid en hård grundstötning (över ~2 knop: fören, aktern eller kölen efter rörelseriktningen), vid kollision med ett fartyg (efter stötens kraft, i avdelningen där fartyget tar; en lätt beröring ger ingen läcka, och en tvär stöt i 10 knop under vattnet är ett nödläge som ubåten klarar när dörrarna stängs och huvudballasten blåses, men på djupt vatten inte om ingenting görs; i ytläge blir läckan liten, och en stöt mot förskeppet tar ubåten djupast innan besättningen själv blåser, så blås genast) och under krossdjupet 300 m (maskinrummet, mer ju djupare). På 360 m kollapsar skrovet, och spelet slutar med Ubåten förlorad. Det gör det också när ubåten har mer vatten inne än huvudballasten kan bära upp (220 m³): då kommer den inte upp igen, inte ens med tomblåsta tankar.
- **Besättningen tätar** varje hål med en tidskonstant på 150 s, utom under krossdjupet. **Länspumpen** tar 20 l/s vid ytan och allt mindre ju djupare. På 250 m orkar den inte alls. Gå alltså grundare, så tätar besättningen fortare än vattnet kommer in.
- **Vattnet väger:** det ligger i avdelningens botten och gör ubåten tyngre där. Över 15 ton varnar loggen, och skyddsnätet blåser huvudballasten.
- **Följder:** ett maskinrum som är vattenfyllt till 30 % stoppar dieslarna, och ett elmotorrum till 30 % stoppar motorn.
- **Vattentäta dörrar:** skotten mellan avdelningarna har dörrar. Vid en läcka stänger besättningen dem (10 s), så att vattnet stannar där det kom in, och öppnar dem igen när allt är tätat och länsat. I panelen El stänger och öppnar du dem själv. Står de öppna rinner vattnet över tröskeln till grannavdelningen där ytan står lägre, Q = Cd·A·√(2g·Δh). Lutar ubåten rinner vattnet alltså till den låga änden, och tyngden där gör lutningen värre.
- **Länsa först:** i panelen El väljer du vilken avdelning länspumpen tar först. Annars tar den den blötaste.
- **Visas** i statusraden (LÄCKA), i instrumentpanelen, i panelen El och i genomskärningen, och hörs som ett väsande och länspumpens surr.

## Sonar och sjökort

**Sonaren** lyssnar passivt med bogens hydrofoner. Varje fartyg vars ljud når fram över bruset blir en kontakt (S1, S2 …) med bäring. Efter 20 s klassar operatören den efter propellern, till exempel "S1 är troligen ett lastfartyg (4 blad, 120 rpm)". Ett fartyg som ligger still klassas utan propellerljud ("propellern står still, bara maskinljud"). En kontakt som inte hörs på 20 s tappas, ett djur först efter 320 s (valar tystnar minuter mellan sina läten). Hörs en tappad kontakt igen inom 30 min får den tillbaka sin beteckning och klassning ("S1 hörs igen").

- **Sonarekvationen:** källans ljudnivå minus utbredningsförlusten (sfärisk spridning, absorption och 20 dB för varje skikt mellan källa och mottagare) minus bruset. Bruset kommer från havet och från ubåtens egen fart. Fort är alltså dövt.
- **Terrängen skuggar:** när botten eller land reser sig mellan källa och mottagare (en kanjonvägg, ett undervattensberg, en ö) försvinner det raka ljudet, och det som tar sig runt är 35 dB svagare. En ubåt djupt nere i en kanjon hör inte fartygen uppe på sockeln.
- **Liv i havet:** valar och sillstim hörs också. Operatören klassar dem som biologiska: kaskelotens klick (när den dyker), knölvalens sång, vikvalens låga pulståg, späckhuggarnas visslingar och sillens tickande (bara på natten, när stimmen står grunt). De kan förväxlas med fartyg innan de är klassade.
- **Ubåtens eget ljud** växer med farten (30 log), med kavitation över 6 knop + 1 knop per 10 m djup, och med 24 dB när dieslarna går.
- **Sonarvyn** (Sonar, H) är ett vattenfall: bäringen från fören tvärs över, tiden nedåt, starkare signal ljusare. Under den syns kontakterna och ubåtens egen ljudnivå, med skälen (kavitation, dieslarna, en mast som syns).

**Sjökortet** (Karta, K) har norr uppåt och ubåten i mitten, med fyra skalor (− / +). Det visar djupet ur samma botten som fysiken använder, spåret, bojen (eller en pil mot den), fyrarna, sonarens bäringar som streckade linjer, fartyg i sikte från periskopet eller bryggan, radarekon (gröna kryss) och ekona från den senaste pingen (ringar). Den blå linjen framåt är var ubåten beräknas vara om 1, 2 och 3 minuter, med giren och strömmen, den streckade blå linjen är den beordrade kursen, och det röda strecket är hur långt ett Stopp tar (ungefär 150 m i 8 knop och 460 m i 19). Tryck eller dra på kortet för att ge kursen till den punkten (inte med rodret på Hand); släpp utanför kortet eller tryck Esc för att ångra.

## Aktiv sonar och radar

**Aktiv sonar:** **Ping** i sonarvyn (A) sänder en ping med bogsonaren. Ekot från varje fartyg inom 12 km vars eko når över bruset (källnivå 215 dB minus två gånger utbredningsförlusten plus målstyrkan) ger avstånd (±0,4 %) och bäring. Ekon kommer också från valar och sillstim ("eko (fiskstim?)"), från vrak på botten ("eko (vrak?)") och som ett diffust eko från spridningsskiktet. Nära botten drunknar ekot i bottenekot, mest över berg. Sjökortet visar ekona i en minut. Mellan två pingar går minst 10 s.

**Radar:** radarn sitter på en egen mast (radarknappen eller Y), som ger motstånd i vattnet som de andra. Hissad når antennen ungefär lika högt som periskopet, så på periskopdjup är den 1–2 m över vattnet. **Radar** på sjökortet (X) sänder. Varje svep (3 s) ger avstånd (±0,3 %) och bäring till fartygen innanför radarhorisonten, 4,12 · (√h₁ + √h₂) km för antennhöjderna i meter, också i dimma och mörker. I grov sjö döljer sjöklottret fiskebåtar närmare än 2,5 km.

## Havsområden och väder

| Område | Terräng | Vatten | Ström |
|---|---|---|---|
| **Västerhavet** | Öppet hav (280–375 m) och Bohusläns skärgård från ~2 km österut: granithällar, kobbar och 20–50 m djupa sund. | Salt (1 025 kg/m³), språngskikt på 40–70 m. | Baltiska strömmen, 0,25 m/s norrut vid ytan. |
| **Östersjön** | Grundare hav (110–130 m) och en låg skärgård från ~3 km österut. | Bräckt (1 005 kg/m³). Saltsprångskikt på 60–80 m, där vattnet blir 2,4 kg/m³ tätare. | Svag, 0,1 m/s. |
| **Fjorden** | En fjord som går norrut mellan 300 m höga berg. Tröskel på 55 m vid mynningen, 380 m djup bassäng innanför. | Sötare ytskikt (1 012 kg/m³) ovanpå atlantvatten under 9 m. | Ytvattnet strömmar ut, 0,4 m/s söderut i de översta metrarna. |
| **Atlanten** | Djuphav, ~1 800 m. Ingen botten inom räckhåll. | Salt och kallt (1 027 kg/m³). | Nordatlantiska strömmen, 0,3 m/s mot nordost, ända ner till djupet. |
| **Eggakanten** | Norska kontinentalsockeln: sockeln på ~150 m med sanddyner, branten ned mot djuphavet (1 600 m), en undervattenskanjon som skär 150–300 m ner i sockeln, tre undervattensberg (ett med flat topp på 190 m), två vrak och en klippig kust 9 km österut. | Atlantvatten (1 027 kg/m³), språngskikt på 25–60 m och kallt djupvatten under 500 m. | Sluttningsströmmen, 0,3 m/s norrut längs kanten. |

- **Trafik:** fartyg går i varje område: lastfartyg, färjor, fiskebåtar, trålare och segelbåtar (nästan tysta, utan propeller) och ett depåfartyg för ankar. Nya lastfartyg kommer in medan du spelar (se [Till sjöss](#till-sjöss)). De följer sina rutter, har lanternor i mörker och dimma och hörs genom skrovet när de är nära. Fartygen håller utkik: en ubåt i ytläge i deras väg går de runt i låg fart på en sida med vatten under kölen, eller stannar och väntar när det inte går, och en ubåt de har stött emot minns de också på periskopdjup. En ubåt under ytan ser de inte. Ett fartyg på väg att gå över ubåten varnas för med djupet som går fri ("kommer nära … Gå djupare än … m"), och en kollision är en stöt mellan skroven: en fiskebåt knuffas undan och kan sjunka, ett lastfartyg knappt, fartyget backar och stannar en stund (ligger ubåten kvar i vägen väntar det längre, och backar till slut undan och går runt den), och ubåten får en läcka efter hur hårt det tog.
- **Barlast:** ubåtens fasta barlast är anpassad för området, som när en marin flyttar en ubåt mellan hav. Den är alltså neutral på konstruktionsdjupet i alla områden. Skillnaden märks i skikten, till exempel att ubåten blir flera ton lättare under Östersjöns saltsprångskikt, och att den flyter något djupare i fjordens sötvatten.
- **Ljusstrålar** faller ner från ytan på dagen och tonas ut mot 70 m. De kan stängas av i Inställningar.
- **Under vattnet:** varje område har sitt vatten. Östersjön är grönt och grumligt, fjorden grönbrun och Atlanten klar och blå. Det mörknar med djupet. Underifrån syns himlen bara genom **Snells fönster**, en ljus skiva rakt ovanför inom 48,6° från lodlinjen. Utanför den speglar ytan det mörka vattnet (totalreflektion).
- **Ljus och sikt:** dag (sikt ~15 km), skymning (mörkrött ljus, lanternorna tänds), natt (~5 km) eller dimma (~200 m). På natten syns fyrarna, som blinkar med sin egen karaktär, långt innan land syns.
- **Sjögång:** lugnt, måttlig sjö (Hs 1,25 m) eller grov sjö (Hs 3 m). Vågorna påverkar flytkraften i ytläge, periskopet och bryggan, och på periskopdjup suger de ubåten uppåt och flyttar den upp och ned. Djupare ner märks de knappt.

Terrängen ingår i fysiken. Ubåten kan gå på grund, och det man ser i 3D är det man kan krocka med, också vraken.

## Livet i havet och på land

- **Valar:** kaskeloter dyker djupt i 40 minuter och vilar vid ytan, knölvalar sjunger, vikvalar och späckhuggare (en flock följer sillen in i fjorden). De simmar sina rutter, dyker och blåser vid ytan, och sonaren hör dem.
- **Sillstim:** står i spridningsskiktet, djupt på dagen och nära ytan på natten. De ger starka ekon vid en ping.
- **Trålar:** trålarna drar en trål 350 m akter om sig, en flyttrål på 20–45 m i Västerhavet och en bottentrål längs Eggakantens sockel. Går ubåten in i trålen fastnar den: den kommer inte framåt, och trålaren stannar. Back i 12 s för att komma loss (besättningen gör det själv när den sköter farten). Trålen syns under vattnet bakom trålaren, där den verkligen är: efter en gir följer nätet trålarens spår och ligger inte rakt akterut.
- **Måsar** följer fiskebåtarna och flyger kring fyrarna på dagen. De lyfter när ett periskop bryter ytan nära dem.
- **Under ytan:** tång och tare som vajar på grund botten, maneter som pulserar, och mareld på natten där skrovet och propellern rör upp vattnet.
- **Botten:** färgen följer bottentypen: sand och grus på grunt vatten och på sockeln, lera på djupet och berg där det är brant.
- **Land:** röda stugor och sjöbodar i skärgården, vita och röda hus på norska kusten, tallskog på öarna, björk och tall upp till trädgränsen och snö på fjordens toppar. Husen har tända fönster på natten.
- **Farleder:** lysbojar (röda och gröna) i sunden blinkar i mörker.

## Ljud

Allt ljud syntetiseras i webbläsaren och följer simuleringen:

- **Ubåten:** elmotorn och propellern följer varvtalet, strömningsbruset farten och kavitationen hörs vid högt varv nära ytan. Rodren surrar när de rör sig, och skrovet knakar när trycket ändras.
- **System:** ventilering, vatten som strömmar in, blåsning, pumpar, masternas motor, lågtrycksblåsaren och dieslarna hörs medan de arbetar. En läcka väser, och länspumpen surrar.
- **Sonar:** ubåtens egen ping genom skrovet, med sina ekon.
- **Larm och signaler:** grundstötning, läckage, ekolodets pip när det är mindre än 10 m under kölen, krossdjupet, vatten över bryggan, nödblåsning och när ubåten går förlorad.
- **Omgivningen:** vind och vågor efter sjögången, måsar på dagen nära land och mistlur i dimma. Under vattnet låter ljudet utifrån dovt.
- **Livet i havet:** med ubåten under ytan hörs valarna genom skrovet: kaskelotens klickserier, knölvalens långa sång, vikvalens låga pulser och späckhuggarnas visslingar, och nära ett sillstim på natten dess tickande.
- **Röst:** spelarens order och larm kan läsas upp med en svensk röst. Det slås på i inställningarna.

- **Startsidan:** lugn musik, syntetiserad och utan loopar: en bottenton, långsamma ackord i moll, avlägsna sonarpingar, en mjuk puls som ett hjärtslag, en lång hornsignal och radio med morse. Musiken slås av och dess volym ändras under Inställningar.

Ljudet startar vid första tryck, eftersom webbläsare kräver det, och är tyst i paus. Musiken hörs på startsidan och under introduktionen. Mer om ljudet finns i [docs/ljud.md](docs/ljud.md).

## Fysik i korthet

- **Rörelser:** 6 frihetsgrader enligt Fossens rörelseekvationer för undervattensfarkoster. Orienteringen är en quaternion, och integrationen sker med RK4 och ett fast tidssteg på 100 Hz. Simuleringen är deterministisk.
- **Flytkraft:** skrovet är uppdelat i 80 cirkulära skivor, och den nedsänkta delen av varje skiva räknas exakt. Samma modell ger flytkraft, flytcentrum och rätande moment i ytläge, halvt nedsänkt och helt nedsänkt läge.
- **Vatten och skrov:** vattnets densitet beror på havsområdet, djupet och skikten. Trycket är den exakta integralen av densiteten. Skrovet trycks ihop med djupet.
- **Ström och vågor:** de hydrodynamiska krafterna räknas mot vattnet, inte mot botten. Vågorna är en summa av sju reguljära vågor, och varje skiva av skrovet räknas mot den lokala vattenytan. Under ytan verkar vågornas tröghetskraft på varje skiva (Morison), med sugeffekten mot ytan. I ytläge dämpas hiv och stamp av de vågor skrovet själv strålar ut.
- **Tankar som data:** två huvudballasttankar, två trimtankar och en kompenseringstank. Massa, tyngdpunkt och tröghet räknas om från tankarnas innehåll varje tidssteg. Vattnet i en delvis fylld tank eller en vattenfylld avdelning flyttar sig när ubåten lutar (fri vätskeyta) och minskar stabiliteten.
- **Tryckluft:** HP-luften följer Boyles lag. Luften i huvudballasten expanderar när ubåten stiger och trycks ihop när den dyker.
- **Periskop och snorkel:** masterna hissas på 8 och 10 s och ger motstånd i vattnet.
- **Batteri och dieslar:** batteriets laddning följer motorns, hotellastens och länspumpens förbrukning och dieselgeneratorernas laddning. Dieslarna behöver luft. Med tomt batteri får motorn bara det generatorerna ger.
- **Läckage:** vatten genom hål i tryckskrovets avdelningar efter trycket, länspumpen och besättningens tätning. Vattnet är punktmassor i avdelningarna.
- **Akustik:** sonarekvationen med källnivåer, spridning, absorption, skikten i vattnet och brus. Den styr den passiva sonaren och pingens ekon.
- **Hydrodynamik:** medsvängande vattenmassa (skrovet och tornet, som gör att ubåten rullar långsammare), Munk-momentet (som gör ubåten instabil akterut), linjär och kvadratisk dämpning, tvärströmsmotstånd, roder och djuproder med överstegring, tornets lyftkraft (ubåten krängar in i svängar) och en propeller med axeltröghet.
- **Grundstötning:** kontaktkrafter med fjäder, dämpare och friktion mot terrängen.
- **Kollision med fartyg:** samma kontaktkrafter mot fartygens skrov. Fartygen har massa, medsvängande massa och dämpning, knuffas undan efter stöten och backar och stannar, och hålet i ubåten växer med stötens energi.

Ubåten är en generisk modern dieselelektrisk ubåt: 60 m lång, 6,2 m bred, ~1 530 t i undervattensläge. Den gör ~19 knop neddykt vid 2,9 MW och 240 rpm, och ~11 knop i ytläge med samma effekt.

En utförlig beskrivning med ekvationer, källor och förenklingar finns i [docs/fysikmodell.md](docs/fysikmodell.md). Hur grafiken fungerar beskrivs i [docs/grafik.md](docs/grafik.md) och ljudet i [docs/ljud.md](docs/ljud.md). Alla parametrar finns samlade, med källa och enhet, i `src/sim/config/`.

## Utveckling

Projektet kräver Node.js 22 eller senare.

```bash
npm install
```

```bash
npm run dev
```

Öppna http://localhost:5173/ubatssim/ (sökvägen följer `base` i `vite.config.ts`; http://localhost:5173/ skickas dit).

```bash
npm test
```

```bash
npm run test:all
```

```bash
npm run lint
```

```bash
npm run build
```

```bash
npm run bench
```

- `npm test` kör de snabba testerna med Vitest (~30 s). `npm run test:all` kör också de långa simuleringstesterna i `tests/long/` (~2,5 min på 4 kärnor), som publiceringen alltid kör. Testerna är processorbundna och körs med en arbetare per kärna (`maxWorkers: '100%'`). Fysiken testas utan grafik.
- `npm run update-durations` mäter varje testfil och skriver tiderna till `tests/durations.json`, som publiceringen använder för att dela testerna jämnt på tre maskiner. Kör det när testfiler läggs till eller delas.
- `npm run lint` kör ESLint och kontrollerar bland annat att fysiklagret inte importerar Three.js eller DOM.
- `npm run build` gör typkontroll och produktionsbygge till `dist/`.
- `npm run test:e2e` bygger och kör spelet i Chromium med Playwright (`tests/e2e/`, ~5 min) mot en egen server på port 18801: paus, att panelerna inte överlappar på dator och mobil, att inget täcker periskopets hårkors, förlorad grafik, felrutan och två sidor i samma värld. Första gången: `npx playwright install chromium-headless-shell`.
- `npm run server` startar världens server lokalt (`server/`, `ws://127.0.0.1:8801/ubatssim`, hälsan på `/ubatssim/halsa`), som `npm run dev` ansluter till. Med botar: `UBATSSIM_BOTS=3 npm run server`. En annan server på den egna datorn väljs med `?server=ws://127.0.0.1:<port>/ubatssim` i adressen (bara 127.0.0.1 och localhost).
- `npm run bench` mäter fysikens tid per tidssteg. Lägg till `?perf` i adressen för att se tiden per bild i spelet. Budgeten finns i [docs/prestanda.md](docs/prestanda.md).

**Om något går fel** pausas spelet och en ruta visar felet med en felrapport (meddelandet, läget, simuleringstiden och webbläsaren, inget personligt) som kan kopieras. Därifrån går det att starta om, ladda om sidan eller gå till huvudmenyn. Tar webbläsaren tillbaka grafikkortet, till exempel när en flik på mobilen legat i bakgrunden, pausas spelet tills grafiken är tillbaka.

Testerna täcker bland annat:
- RK4:s konvergensordning, bevarad energi och rörelsemängdsmoment och determinism
- att en neutralt trimmad ubåt håller djupet, att en ubåt med tom huvudballast stiger och att energin inte växer utan drivkraft
- Boyles lag vid blåsning, toppfart, gir och roderhastighet
- kommandoparsern, orderkön och kvittona
- den fria vätskeytan (`tests/freeSurface.test.ts`): momentet ρ·g·i·sin φ i en halvfull låda, tomma och fulla tankar, gränsen vid stor lutning, ubåtens andel av BG och ytan efter ett läckage
- momenten från anfallsvinkeln (`tests/munk.test.ts`): Munk-delen ur Lambs faktorer, samma moment framåt som förut, att bara Munk-delen byter tecken akterut och att fendelen stabiliserar, och tornets medsvängande massa (~119 t i sidled, kopplingarna till rullning och gir, symmetrisk och positivt semidefinit)
- autopiloten (djup 120 m och kurs 270° utan stor översläng, stigning till periskopdjup vid 4 knop utan att bryta ytan), också back: kurs- och djupändring, omslag mellan framåt och back
- batteriet (förbrukning efter fart, energibalans, tomt batteri), dieslarna och snorkeln (luft, en våg över huvudet, laddning och avtagande laddning nära fullt)
- läckage (inflöde efter trycket, vattnets massa, länspumpen, tätning, grundstötning, kollision, krossdjup och kollaps)
- akustiken och sonaren (`tests/sonar.test.ts`: spridning och skikt, ubåtens ljud, kontakter, bäring och klassning, en val mellan sina läten och ett fartyg som hörs igen)
- skotten (vattnet rinner genom öppna dörrar och till den låga änden, besättningen stänger och öppnar, länsa först)
- den aktiva sonaren (ett eko ger avståndet till ett fartyg) och radarn (ett fartyg innanför radarhorisonten)
- propellern back (svagare dragkraft, varvtalsgräns, kontinuitet genom noll) och att skyddsnätet tittar akterut när ubåten backar
- besättningen: att besättningen dyker till 50 m och trimmar neutralt utan spelarens hjälp, att nödblåsningen löser ut, att övertagande och lämning sker utan ryck, att en order tar över rätt system, att låsningar vägras och att simuleringen fortfarande är deterministisk
- de tidigare scenarierna som testsituationer (`tests/scenarios.ts`): att varje situation går att klara och att den misslyckas när den ska, med besättningen och med spelaren
- determinismen: "Läckan" körs i 4 minuter med ett korsande lastfartyg, Atlantens valar och fasta order två gånger och ska ge exakt samma tillstånd, och samma som en sparad referens per plattform
- svävningen: djupbyten utan fart genom språngskiktet, uppåt och på djupt vatten, att djupet hålls efteråt, att svävningen slutar när farten kommer tillbaka och beskedet till en spelare som sköter trimmet
- startsidans musik: partiturets delar, att alla toner ligger i D aeolisk, att det inte finns några sjunkbomber, att pulsen är mjuk och att samma frö ger samma partitur; demon på 16 m i dagsljus
- frigörandet på grafikkortet (`disposeTree` och fartygen), felrutan och rutan för förlorad grafik
- terrängen, grundstötning och navigering genom sundet
- havsområdena: att trycket är integralen av densiteten, saltsprångskiktet, sötvattnet i fjorden, fjordens tröskel och att alla startlägen och fyrar ligger rätt
- strömmen (drift, fart genom vattnet och över grund) och vågorna (signifikant våghöjd, rörelser i ytläge, lågtrycksblåsaren, tröghetskraften och sugeffekten)
- sjökortets bottendjup
- periskopet, bryggan och vyerna
- genomskärningen: att all inredning ligger inom sin avdelning och tryckskrovet, att vattenytan i en lutande tank fyller rätt volym, att ett tryck hittar rätt utrymme och att informationsrutan har något att säga om varje utrymme
- ljudnivåerna från telemetrin, vilka händelser som ger larm och vad rösten läser upp
- fartygen, världen och kollisioner (fartygets skrov och massa, kontaktkraften, motkraften, skadan och loggen), att vågshadern ger fysikens yta och att genvägen i kontaktmodellen är exakt
- skärmkontrollerna (djupskala, Yta / Periskop / Djup, kompass, telegraf, planraden och detaljerna med panelen Manöver, expertläget med Auto / Hand, roder och djuproder, vyknapparna som ikoner), och att tangenterna följer Auto / Hand
- besättningens val (`tests/conn.test.ts`): att farten glider ned utan back och bromsar med grunt förut, fartgränsen och det mjukare rodret nära periskopdjup, att Yta från 30 m går rakt upp och blåser, trimmet före ett djupbyte och planraden, och att ett stort djupbyte i Sakta går i 8 knop
- periskopdjup i sjögång (`tests/long/seaway*.long.test.ts`): åtta kurser i grov sjö i 4 knop, Stopp på fyra kurser i måttlig sjö och Stopp mitt i en stigning
- djupbyten från provspelet (`tests/long/vertical*.long.test.ts`): Stopp med nytt djupmål går inte åt fel håll och skjuter inte över, skyddsnätet ger tillbaka djupmålet på djupare vatten, stigningen väntar på 35 m bara för fartyg inom 3 km och går upp när de passerat, "länsat" sägs en gång per avdelning, land förut (full back och gir mot djupare vatten, också i ytläge över 5 knop och vid kanjonens slut), en läcka utan fart (6 knop tills ubåten är torr), nödblåsning från 50 m (under 15° fören upp), Full fram från djupet utan lyssnande, trimmet på vägen, drivning mot grund och svävning uppåt från 200 m
- mobilvyn: telegrafreglaget, Auto / Hand-knappen, planraden med flikarna, Vyer ▾ och statusraden; stående rutorna, lådorna, flikraden, telegrafens rutnät och det fina draget på djupskalan
- loggboken: radernas livslängd, högst två rader, uttoning av raderna och fönstret, historiken och ☰ → Loggbok
- panelen El, sjökortet och sonarvyn, knapparna Karta och Sonar
- världen till sjöss (`tests/patrol.test.ts`): klockan, att bara depåfartyget läggs till för ankar, att det och farlederna ligger i djupt vatten, den nya trafiken och tipsen
- den gemensamma världen (`tests/sharedWorld.test.ts`): en ubåt i den räknar exakt som en ubåt i en egen värld, en ny ubåt startar tvärs om en annan i djupt vatten, högst fyra spelare, var och en hör från sin plats, klockan når alla, och fyra ubåtar som kom vid olika tider räknar likadant två gånger; ubåtarna hör varandra på sonaren (klassade som ubåt) och får eko av pingen, ser varandra på radarn bara med tornet eller en mast över vattnet, en ubåt som rammar en annan ger hål i båda och knuffar den, omröstningen om miljön (ensam, majoritet, nej, tiden går ut, för tidigt, en spelare går) och den andra ubåtens skrovform
- klienten (`tests/remote.test.ts`): sidan går med genom en påhittad förbindelse till en riktig `WorldHost`, visar ubåten som servern har den, orderna kvitteras, interpoleringen, återanslutningen, `full` och en ny miljö
- botarna (`tests/bots.test.ts`, `tests/long/bots.long.test.ts`): de finns bara medan någon spelar, lämnar plats åt spelare, röstar inte, följer med till en ny miljö, går i djupt vatten nära spelaren och räknar likadant två gånger
- världens server (`tests/server.test.ts`): protokollet släpper bara igenom kända order och meddelanden, namnen, fyra spelare och en femte som får `full`, kvittona med `seq`, ögonblicksbilderna, återanslutningen inom en minut, en förlorad ubåt, omröstningen genom servern, en annan ubåt under vattnet syns bara nära, och över WebSocket: hälsan, `Origin`, gränsen per adress och återanslutningen
- spelflödet (sessioner, omstart, tillåtna övergångar, tidsstegsloopen) och gränssnittet (menyskärmar, instrumentpanel och escaping, med happy-dom)
- i en riktig webbläsare (Playwright, `tests/e2e/`): paus, att panelerna inte överlappar på dator och mobil, att inget täcker periskopets hårkors, manöverrummet (platserna och ett klick på en skärm som öppnar panelen), förlorad och återställd grafik, felrutan, hela startsidans musik med ljudet igång och två sidor i samma värld (de ser varandra i menyn, ett förslag når den andra, och den som lämnar försvinner ur listan).
- manöverrummet (`tests/controlRoom.test.ts`): att varje plats står fritt i rummet och tittar på sin skärm, att ett tryck träffar rätt skärm, ljuset, larmet, skakningarna och vattnet

## Projektstruktur

```
src/
  sim/        Fysiken. Ren TypeScript utan Three.js eller DOM, deterministisk.
    config/   Parametrar för ubåt, vatten, havsområden, sjögång och terräng (SI-enheter, källa per värde).
    systems/  Ubåtens delsystem: ställdon, huvudballast och tryckluft, kompressorer, pumpar, master (periskop, snorkel och radar),
              el (batteri och dieslar), läckage och trålen (snag).
              world/vessel: världen med ubåtarna, andra farkoster och djuren. acoustics: sonarekvationen.
              life: valar och sillstim. seabed: bottentyp, bottenekot och terrängens skugga.
    math/     Vektorer, matriser (LU), quaternioner.
  control/    Order, orderkö, svensk kommandoparser, PID-autopilot, controller med orderregistret (orderRegistry) och maskinens händelser (plantWatch), besättningen (crew),
              trimassistent och skyddsnät, sonaren (passiv och aktiv), radarn,
              havsområdenas startlägen, fyrar och farleder, världen till sjöss (patrol: klockan, ny trafik, depåfartyget), den gemensamma världen för flera spelare (sharedWorld),
              botarna (bot) och vad gränssnittet läser av en ubåt (boatView).
  net/        Protokollet, ögonblicksbilderna och spegeln av ubåten i sidan (mirror).
  render/     Three.js: ubåtsmodell i lager, genomskärning med inredningen som data, manöverrummet inifrån
              (egen scen, skärmar på canvas), terräng, vågor,
              fyrar, ljus och dimma, vattnet per område, bubblor, kölvatten, plym, avgaser och mareld, kameravyer,
              valar, stim och måsar (life), tång och maneter (seaLife), hus och skog, bojar och vrak.
  audio/      Syntetiserat ljud (Web Audio) och uppläsning: nivåer från telemetrin, ljudmotor, röst.
  ui/         Meny, instrumentpanel, statusrad (mobil), logg, tangentbord, skärmkontroller (helm/) och knappar, inställningar,
              vyer och deras overlay (kompassband, periskop), sjökort och sonar. HTML byggs med mallar som escapar.
  game/       Demons session, anslutningen till världen (remoteGame), spelflödet (meny, ansluter, spel, paus, slut), tidsstegsloopen, vad manöverrummet visar
              (controlRoomFeed), besättningens tips (tips) och kopplingen till webbläsaren.
  main.ts     Uppstart.
server/       Världens server i Node: besökarna och ubåtarna (host), HTTP och WebSocket (app), namnen.
tests/        Vitest. scenarios.ts de tidigare scenarierna som testsituationer, tests/long/ de långa, tests/e2e/ Playwright i en riktig webbläsare. sequencer.ts och
              durations.json delar testerna efter tid på CI-maskinerna.
docs/         Fördjupande dokumentation: fysikmodellen, grafiken, ljudet, prestandan och idéer (ideer.md).
public/       Ikoner (SVG, PNG för iOS och Android, favicon.ico och en PNG på 32 px för Safaris flik) och webbmanifest.
scripts/      make-mac-launcher.sh – bygger en Mac-genväg till spelet. update-durations.mjs – mäter testfilernas tider.
assets/       Källfil för ikonen utan rundade hörn (används för att rendera PNG-filerna).
```

## Genväg på Mac

`scripts/make-mac-launcher.sh` bygger `Ubåtssim.app`, ett litet macOS-program med spelets ikon som öppnar https://thohig.github.io/ubatssim/ i standardwebbläsaren. Programmet kan läggas i Dock.

```bash
scripts/make-mac-launcher.sh
```

Utan argument hamnar appen i `~/Applications` (mappen skapas om den saknas). Ange en annan mapp som argument om du vill ha den någon annanstans:

```bash
scripts/make-mac-launcher.sh ~/Desktop
```

Skriptet använder bara verktyg som följer med macOS:
- `qlmanage` renderar ikonen från `assets/icon-square.svg`.
- `iconutil` bygger `.icns`-filen.
- `osacompile` bygger appen av en enrads-AppleScript.
- `codesign` signerar appen ad hoc.

Kör skriptet igen om ikonen eller adressen ändras. Det ersätter då den gamla appen.

## Publicering

En push till `main` kör `.github/workflows/deploy.yml`, som kör lint, alla tester (på tre maskiner), bygget och e2e-testerna (på två maskiner, mot bygget) parallellt och publicerar `dist/` till GitHub Pages när allt gått igenom. Före sidan skickar jobbet `server` världens server (`npm run server:build`, en fil) över SSH till den gemensamma servern, som byter version först när ingen spelar; utan hemligheterna hoppas jobbet över. Se [docs/gemensam-server.md](docs/gemensam-server.md). En push som bara ändrar dokumentationen (`*.md`, `docs/`) publicerar inget; kör då arbetsflödet för hand under Actions om det behövs. Playwrights webbläsare cachas mellan körningarna. En publicering tar 3,5–4,5 min (se `docs/prestanda.md`). Pages-källan är "GitHub Actions".

## Licens

[MIT](LICENSE).
