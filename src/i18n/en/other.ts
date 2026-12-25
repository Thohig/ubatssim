/** English for the menu, the log, the cutaway, the game's own lines, the shared screen and the drawn screens (see index.ts). */
export const OTHER: Readonly<Record<string, string>> = {
  // src/ui/menu.ts
  'Kopierad': 'Copied',
  'Markera och kopiera texten': 'Select and copy the text',

  // src/ui/menuScreens.ts: the start page
  'Övningsfärd i skärgården.': 'Training run in the archipelago.',
  'Gå under skiktet och lyssna.': 'Go below the layer and listen.',
  'Pejla fyren på periskopdjup.': 'Take a bearing on the lighthouse at periscope depth.',
  'Ladda batteriet vid snorkeldjup.': 'Charge the battery at snorkel depth.',
  'Följ farleden norrut, tyst.': 'Follow the fairway north, quietly.',
  'Mät djupet utanför sundet.': 'Sound the depth off the strait.',
  '‹ Tillbaka': '‹ Back',
  ' och ': ' and ',
  'Färdorder nr {}': 'Sailing order no. {}',
  'Övning': 'Exercise',
  'Simulering av en dieselelektrisk ubåt': 'A simulation of a diesel-electric submarine',
  'Du delar havet med högst tre andra ubåtar. Besättningen sköter din från start: ta över det du vill sköta själv, när du vill.':
    'You share the sea with up to three other submarines. The crew has yours from the start: take over what you want to handle yourself, whenever you like.',
  'Delad skärm {}: när du går till sjöss visas ubåten på den stora skärmen, och telefonen blir ditt kontrollbord.':
    'Shared screen {}: when you put to sea the boat is shown on the big screen, and the phone becomes your control desk.',
  'Till sjöss': 'Put to sea',
  'Delad skärm': 'Shared screen',
  'Inställningar': 'Settings',
  'Hjälp': 'Help',

  // src/ui/menuScreens.ts: the pause menu and the world
  'Meny': 'Menu',
  'Fortsätt': 'Continue',
  'Besättning': 'Crew',
  'Byt miljö': 'Change conditions',
  'Loggbok': 'Logbook',
  'Koppla från skärmen': 'Disconnect from the screen',
  'Lämna världen': 'Leave the world',
  'Ansluter till världen …': 'Connecting to the world …',
  'Avbryt': 'Cancel',
  'Världen är full': 'The world is full',
  'Fyra ubåtar är redan till sjöss. Försök igen om en stund.': 'Four submarines are already at sea. Try again in a while.',
  'Försök igen': 'Try again',
  'Huvudmeny': 'Main menu',
  'Ingen förbindelse': 'No connection',
  'Föreslå ett havsområde. Säger fler än hälften av spelarna ja, byts det för alla.':
    'Propose a sea area. If more than half of the players say yes, it changes for everyone.',
  'Ljus och sikt': 'Light and visibility',
  'Sjögång': 'Sea state',
  'Alla ubåtar börjar om i ytläge nära varandra 10 s efter att förslaget gått igenom.':
    'All submarines start again on the surface near each other 10 s after the proposal has passed.',
  'Föreslå': 'Propose',
  '(du)': '(you)',
  '(bot)': '(bot)',
  '(spelare)': '(player)',
  'Till sjöss:': 'At sea:',
  'föreslår {}. Ja {}, nej {}.': 'proposes {}. Yes {}, no {}.',
  'Förslaget gick igenom. Bytet kommer om några sekunder.': 'The proposal passed. The change comes in a few seconds.',
  'Du har röstat.': 'You have voted.',
  'Ja': 'Yes',
  'Nej': 'No',
  ' Skyddsnätet är av.': ' The safety net is off.',
  'Du sköter {}. Besättningen sköter resten.': 'You have {}. The crew has the rest.',
  'Besättningen sköter allt.': 'The crew has everything.',

  // src/ui/menuScreens.ts: settings
  'Ljud': 'Sound',
  'Volym': 'Volume',
  'Maskiner och larm': 'Machinery and alarms',
  'Hav, vind och måsar': 'Sea, wind and gulls',
  'Uppläsning av order': 'Spoken orders',
  Språk: 'Language',
  Webbläsarens: 'The browser’s',
  'Sidan laddas om när språket byts.': 'The page reloads when the language changes.',
  'Paus och meny (Esc)': 'Pause and menu (Esc)',
  'Paus och meny': 'Pause and menu',
  'Musik på startsidan': 'Music on the start page',
  'Musikvolym': 'Music volume',
  'M stänger av och sätter på ljudet, också på startsidan.': 'M turns the sound off and on, on the start page too.',
  'Tips': 'Tips',
  'Besättningen tipsar första gången något händer': 'The crew gives a tip the first time something happens',
  'Visa de {} tipsen igen': 'Show the {} tips again',
  'Grafik': 'Graphics',
  'Svävande partiklar': 'Drifting particles',
  'Ljusstrålar under ytan': 'Light rays under the surface',
  'Inställningarna sparas i den här webbläsaren.': 'The settings are saved in this browser.',

  // src/ui/menuScreens.ts: help
  'Du delar havet med högst tre andra ubåtar, spelare eller botar, och börjar i ytläge nära dem. De hörs på sonaren, syns på radarn och i vyerna nära, och en kollision ger hål i båda. Till sjöss finns annars bara civil trafik: lastfartyg, färjor, fiskebåtar med trål och segelbåtar. Världen går vidare medan menyn är öppen, tills du lämnar den (☰ → Lämna världen) eller ubåten går förlorad. Ingenting sparas mellan besök.':
    'You share the sea with up to three other submarines, players or bots, and start on the surface near them. They are heard on the sonar, seen on the radar and, when close, in the views, and a collision holes both. Otherwise there is only civilian traffic at sea: freighters, ferries, fishing boats with trawls and sailing boats. The world goes on while the menu is open, until you leave it (☰ → Leave the world) or the boat is lost. Nothing is saved between visits.',
  'Vill du byta område, ljus eller sjögång föreslår du det under ☰ → Byt miljö. Säger fler än hälften av spelarna ja i sin meny, börjar alla om i den nya miljön.':
    'To change the area, the light or the sea state, propose it under ☰ → Change conditions. If more than half of the players say yes in their menu, everyone starts again in the new conditions.',
  '<b>Klockan går:</b> två timmar dag, skymning, två timmar natt och gryning. Dimman står kvar. Nya lastfartyg kommer in på farlederna då och då.':
    '<b>The clock runs:</b> two hours of day, dusk, two hours of night, and dawn. Fog stays. New freighters come in along the fairways now and then.',
  '<b>Depåfartyget</b> ligger för ankar, och bojen visar var. <b>Mot bojen</b> styr dit.':
    '<b>The depot ship</b> lies at anchor, and the buoy shows where. <b>To the buoy</b> steers there.',
  '<b>Tips:</b> första gången något händer tipsar besättningen i loggen. Under Inställningar slår du av dem eller visar dem igen.':
    '<b>Tips:</b> the first time something happens the crew gives a tip in the log. Under Settings you turn them off or show them again.',
  'Besättningen och du': 'The crew and you',
  'Du väljer fart på telegrafen, kurs på kompassen och djup: <b>Yta</b>, <b>Periskop</b> eller <b>Djup</b> (vilket djup som helst på djupskalan). Besättningen bestämmer själv hur det ska gå till: roder, djuproder, ballast, trim, fart, inbromsning och back. Planraden säger vad den gör, och ett tryck på den visar varför.':
    'You choose the speed on the telegraph, the course on the compass and the depth: <b>Surface</b>, <b>Periscope</b> or <b>Depth</b> (any depth on the depth scale). The crew decides how it is done: rudder, stern planes, ballast, trim, speed, braking and going astern. The plan line says what the crew is doing, and a tap on it shows why.',
  '<b>Djupbyten</b>: med fart på djuprodren, utan fart med kompenseringstanken (ubåten svävar). Går djuprodren inte att använda vid din fart, ökar maskinen till 4 knop tills djupet är nått. Före ett djupbyte pumpar trimassistenten för vattnet där nere, till exempel under ett språngskikt.':
    '<b>Depth changes</b>: with way on, on the stern planes; without way, on the compensating tank (the boat hovers). If the stern planes cannot be used at your speed, the engine goes up to 4 knots until the depth is reached. Before a depth change the trim assistant pumps for the water down there, for example below a thermocline.',
  '<b>Från djupet</b> stiger besättningen till 35 m, lyssnar runt och går sedan upp. <b>Yta</b> blåser huvudballasten på 15 m.':
    '<b>From deep</b> the crew rises to 35 m, listens all round and then goes up. <b>Surface</b> blows the main ballast at 15 m.',
  '<b>Nära periskopdjup</b> håller besättningen farten under 6 knop (inte på Full fram) och lägger högst 15° roder, så att tornet inte bryter ytan.':
    '<b>Near periscope depth</b> the crew keeps the speed below 6 knots (not at Full ahead) and uses at most 15° of rudder, so that the sail does not break the surface.',
  '<b>Lägre fart</b>: ubåten glider ned i fart utan att backa. Stopp, och grunt vatten förut, backar för fullt.':
    '<b>Lower speed</b>: the boat coasts down without going astern. Stop, and shoal water ahead, go full astern.',
  '<b>Expertläge</b> (☰ → Besättning): du kan ta över djup och kurs (<b>Auto / Hand</b> vid djupskalan och kompassen), farten (propellervarvet i panelen Fart), ballasten, trimmet och skyddsnätet. Panelens övre knapp lämnar det tillbaka.':
    '<b>Expert mode</b> (☰ → Crew): you can take over depth and course (<b>Auto / Hand</b> at the depth scale and the compass), the speed (the propeller revolutions in the Speed panel), the ballast, the trim and the safety net. The button at the top of the panel hands it back.',
  '<b>Skott:</b> vid en läcka stänger besättningen de vattentäta dörrarna, så att vattnet stannar i en avdelning. I panelen El stänger och öppnar du dem och väljer vilken avdelning länspumpen tar först. Står dörrarna öppna rinner vattnet till den låga änden när ubåten lutar.':
    '<b>Bulkheads:</b> at a leak the crew shuts the watertight doors, so that the water stays in one compartment. In the Power panel you shut and open them and choose which compartment the bilge pump takes first. With the doors open the water runs to the low end when the boat has an angle on.',
  '<b>Laddning</b>: maskinisten startar dieslarna när snorkeln är uppe eller ubåten ligger i ytläge. I panelen <b>El</b> startar och stoppar du dem själv. Snorkeln hissar alltid du.':
    '<b>Charging</b>: the engineer starts the diesels when the snorkel is up or the boat is on the surface. In the <b>Power</b> panel you start and stop them yourself. Raising the snorkel is always yours to do.',
  '<b>Skyddsnät</b>: nödblåsning nära krossdjupet och när ubåten tagit in mycket vatten, djupgräns över botten och varning för grunt vatten. Slås av under ☰ → Besättning.':
    '<b>Safety net</b>: an emergency blow near crush depth and when the boat has taken in a lot of water, a depth limit above the bottom and a warning for shoal water. Turned off under ☰ → Crew.',
  'Planraden öppnar detaljerna: <b>Manöver</b> (vad besättningen gör, varför, och roder, djuproder och varv) och panelerna Ballast, Trim, Fart och El. Flikarna överst byter panel. I El kan du ta över laddningen, och i expertläge också ballasten, trimmet och farten. ☰ → Besättning visar allt på ett ställe.':
    'The plan line opens the details: <b>Manoeuvre</b> (what the crew is doing, why, and rudder, stern planes and revolutions) and the panels Ballast, Trim, Speed and Power. The tabs at the top change panel. In Power you can take over the charging, and in expert mode also the ballast, the trim and the speed. ☰ → Crew shows it all in one place.',
  'Kontrollerna': 'The controls',
  '<b>Djup</b> (vänster; på en upprätt mobil rutan Djup): <b>Yta</b>, <b>Periskop</b> (13 m, i ytläge dyker ubåten dit) och <b>Djup</b> (tillbaka till ditt senaste djupa djupmål, först 50 m). Djupskalan visar djupet (vit linje), djupmålet (blå pil), periskopdjupet, botten (brun) och skyddsnätets gräns (röd streckad). Tryck eller dra för att välja djup. Målet sätts när du släpper; Esc eller ett släpp långt åt sidan ångrar. Den vita pilen är djupet om 45 s. I expertläge på Hand visar den djuprodret: tryck eller dra, eller Upp / Ned 5° och Noll.':
    '<b>Depth</b> (left; on an upright phone the Depth box): <b>Surface</b>, <b>Periscope</b> (13 m; from the surface the boat dives there) and <b>Depth</b> (back to your latest deep target, at first 50 m). The depth scale shows the depth (white line), the depth target (blue arrow), periscope depth, the bottom (brown) and the safety net’s limit (red dashes). Tap or drag to choose a depth. The target is set when you let go; Esc, or letting go far to the side, undoes it. The white arrow is the depth in 45 s. In expert mode on Hand it shows the stern planes: tap or drag, or Up / Down 5° and Zero.',
  '<b>Kompassen</b> (höger; på en upprätt mobil rutan Kurs) visar 60° åt varje håll från kursen (röd linje). Tryck eller dra för att välja kurs. Bojen (depåfartyget) syns som en gul prick, och <b>Mot bojen</b> styr mot den. I expertläge på Hand visar den rodret: tryck eller dra, eller BB / SB 5° och Mitt.':
    '<b>The compass</b> (right; on an upright phone the Course box) shows 60° to each side of the course (red line). Tap or drag to choose a course. The buoy (the depot ship) shows as a yellow dot, and <b>To the buoy</b> steers for it. In expert mode on Hand it shows the rudder: tap or drag, or Port / Stbd 5° and Mid.',
  '<b>Planraden</b> (ovanför telegrafen, på en upprätt mobil ovanför rutorna Djup, Kurs och Fart) säger vad besättningen gör just nu. Tryck på den för detaljerna.':
    '<b>The plan line</b> (above the telegraph, on an upright phone above the Depth, Course and Speed boxes) says what the crew is doing right now. Tap it for the details.',
  '<b>Telegrafen</b> (mitten; på en mobil på tvären längst ner, på en upprätt rutan Fart): Full, Halv och Sakta back, Stopp, och Sakta, Halv, Marsch och Full fram (2 och 4 knop back, 4, 8 och 12 knop fram, och Full back och Full fram är toppfarterna, 7 och 19 knop; i ytläge når ubåten ~11). På en mobil på tvären är den ett reglage: tryck eller dra längs det.':
    '<b>The telegraph</b> (middle; at the bottom on a phone held sideways, the Speed box on an upright one): Full, Half and Slow astern, Stop, and Slow, Half, Cruise and Full ahead (2 and 4 knots astern, 4, 8 and 12 knots ahead, and Full astern and Full ahead are the top speeds, 7 and 19 knots; on the surface the submarine makes ~11). On a phone held sideways it is a slider: tap or drag along it.',
  '<b>Nödblåsning</b> i panelen Ballast (eller Shift + S): är ubåten för tung för att stiga, blåses båda tankarna på vilket djup som helst, med full fart och ytan som mål.':
    '<b>Emergency blow</b> in the Ballast panel (or Shift + S): if the boat is too heavy to rise, both tanks are blown at any depth, at full speed and with the surface as the target.',
  '<b>Vyknapparna</b> (på dator i högerkanten, i låga fönster mellan telegrafen och kompassen): ögat byter vy (också till genomskärningen), sjökortet och sonarbågarna öppnar sjökortet och sonaren, och periskopet, snorkeln och radarn hissar och sänker masterna. Masterna syns när ubåten är grundare än 25 m eller en mast är uppe. På en mobil på tvären ligger de under <b>Vyer ▾</b>, på en upprätt under fliken <b>Vyer</b>.':
    '<b>The view buttons</b> (on a computer at the right edge, in low windows between the telegraph and the compass): the eye changes view (to the cutaway too), the chart and the sonar arcs open the chart and the sonar, and the periscope, the snorkel and the radar raise and lower the masts. The masts show when the boat is shallower than 25 m or a mast is up. On a phone held sideways they are under <b>Views ▾</b>, on an upright one under the <b>Views</b> tab.',
  '<b>Upprätt mobil eller platta</b>: längst ner ligger flikarna <b>Styr</b>, <b>Karta</b>, <b>Sonar</b> och <b>Vyer</b>. Ovanför dem visar rutorna <b>Djup</b>, <b>Kurs</b> och <b>Fart</b> läget och målet. Tryck på en ruta för att öppna reglaget ovanför den: djupskalan med Yta, Periskop och Djup, kompassen med Mot bojen, eller telegrafen med en knapp per läge. Ett tryck på djupskalan väljer djupet där, och ett drag därifrån flyttar målet i fina steg (ett långt drag slutar på djupet under fingret). Tryck på rutan igen, på bilden eller Esc för att stänga. Karta och Sonar öppnar sjökortet och sonaren över skärmens nedre del, och Vyer har Vy och masterna.':
    '<b>An upright phone or tablet</b>: at the bottom are the tabs <b>Steer</b>, <b>Chart</b>, <b>Sonar</b> and <b>Views</b>. Above them the boxes <b>Depth</b>, <b>Course</b> and <b>Speed</b> show the reading and the target. Tap a box to open its control above it: the depth scale with Surface, Periscope and Deep, the compass with To the buoy, or the telegraph with a button for each position. A tap on the depth scale chooses the depth there, and a drag from there moves the target in fine steps (a long drag ends at the depth under the finger). Tap the box again, the picture, or Esc to close it. Chart and Sonar open the chart and the sonar over the lower part of the screen, and Views has View and the masts.',
  '<b>På mobil</b> visar statusraden överst tid, vatten under kölen, trim och batteri (på tvären också farten). Tryck på den för hela instrumentpanelen.':
    '<b>On a phone</b> the status line at the top shows time, water under the keel, trim and battery (sideways the speed too). Tap it for the whole instrument panel.',
  '<b>Loggboken</b> ligger överst i mitten och visar högst två rader. Varje rad tonas bort efter några sekunder (fel efter 6 s), och fönstret med den. Tryck på den för de senaste raderna, och tryck igen eller Esc för att stänga.':
    '<b>The logbook</b> is at the top in the middle and shows at most two lines. Each line fades after a few seconds (errors after 6 s), and the window with it. Tap it for the latest lines, and tap again or press Esc to close.',
  'Tangentbord': 'Keyboard',
  'Besättningen': 'The crew',
  'Hand (expertläge)': 'Hand (expert mode)',
  'Kurs 10° babord / styrbord': 'Course 10° to port / starboard',
  'Roder 5° babord / styrbord': 'Rudder 5° to port / starboard',
  'Djup 5 m grundare / djupare': 'Depth 5 m shallower / deeper',
  'Djuproder 5° upp / ned': 'Stern planes 5° up / down',
  'Mellanslag': 'Space',
  'Håll kurs och djup': 'Hold course and depth',
  'Roder midskepps': 'Rudder amidships',
  'Telegrafen ett läge fram / back': 'The telegraph one step ahead / astern',
  'Varv ±10 rpm': 'Revolutions ±10 rpm',
  'Dyk (till periskopdjup, 13 m, om inget djupare mål finns) / Yta (stigning, huvudballasten blåses på 15 m)':
    'Dive (to periscope depth, 13 m, if there is no deeper target) / Surface (an ascent; the main ballast is blown at 15 m)',
  'Nödblåsning: blås på vilket djup som helst, full fart och ytan som mål': 'Emergency blow: blow at any depth, full speed and the surface as the target',
  'Byt vy: yttre, bryggan (i ytläge) och periskopet (när det är uppe)': 'Change view: outside, the bridge (on the surface) and the periscope (when it is up)',
  'Periskop upp / ned. Vyn öppnas när masten är uppe.': 'Periscope up / down. The view opens when the mast is up.',
  'Periskopets förstoring, 1,5× eller 6× (i genomskärningen: ovanifrån eller från sidan)':
    'The periscope’s magnification, 1.5× or 6× (in the cutaway: from above or from the side)',
  'Genomskärning på / av, och zoom': 'Cutaway on / off, and zoom',
  '← / → i periskopet': '← / → in the periscope',
  'Vrid periskopet. Shift + ← / → styr.': 'Train the periscope. Shift + ← / → steers.',
  'Rapportera bäringen dit periskopet eller blicken från bryggan pekar': 'Report the bearing the periscope, or your look from the bridge, points along',
  'Stäng loggens historik, en öppen panel, sjökortet eller sonaren, lämna en vy, eller pausa':
    'Close the log’s history, an open panel, the chart or the sonar, leave a view, or pause',
  'Snorkel upp / ned': 'Snorkel up / down',
  'Radarmast upp / ned, radarn sänd / tyst': 'Radar mast up / down, the radar transmitting / silent',
  'En ping med den aktiva sonaren': 'One ping with the active sonar',
  'Dieslarna start / stopp (du tar över laddningen)': 'Diesels start / stop (you take over the charging)',
  'Sjökortet / sonaren': 'The chart / the sonar',
  'Ljud av / på': 'Sound off / on',
  'Vyer': 'Views',
  '<b>Bryggan:</b> i ytläge står du överst i tornet. Dra för att titta runt. Bryggan måste utrymmas innan ubåten dyker. Det gör besättningen, eller du med Klart bryggan i panelen Ballast.':
    '<b>The bridge:</b> on the surface you stand at the top of the sail. Drag to look round. The bridge must be cleared before the boat dives. The crew does that, or you with Clear the bridge in the Ballast panel.',
  '<b>Periskopet:</b> hissa med P eller periskopknappen. Det tar 8 s. Huvudet når över vattnet ner till ungefär 14 m djup. Över 6 knop vibrerar bilden.':
    '<b>The periscope:</b> raise it with P or the periscope button. It takes 8 s. The head reaches above the water down to a depth of about 14 m. Above 6 knots the picture shakes.',
  '<b>Genomskärningen</b> (Vy eller C) visar ubåten uppskuren med alla avdelningar, tankarna med vattnet, pumparna och maskinerna. Dra för att vrida, scrolla eller nyp för att zooma, och tryck på ett rum eller en tank för att se vad som finns där. Ovan byter till snittet ovanifrån, Glas gör hela ubåten genomskinlig så att du kan vrida den hela varvet, och Hela visar hela ubåten.':
    '<b>The cutaway</b> (View or C) shows the boat cut open, with all the compartments, the tanks with their water, the pumps and the machinery. Drag to turn, scroll or pinch to zoom, and tap a room or a tank to see what is there. Top changes to the section from above, Glass makes the whole boat transparent so that you can turn it all the way round, and Whole shows the whole boat.',
  'Vyknapparna och Zoom och Brg uppe till höger (på en mobil på tvären under Vyer ▾; på en upprätt ligger Vy och masterna under fliken Vyer) gör samma sak som tangenterna. Esc går tillbaka till den yttre vyn.':
    'The view buttons, and Zoom and Brg at the top right (on a phone held sideways under Views ▾; on an upright one View and the masts are under the Views tab), do the same as the keys. Esc goes back to the outside view.',
  'Batteri och snorkling': 'Battery and snorkelling',
  'Under vattnet går ubåten på batteriet (6 MWh). Vid 4 knop räcker det i ungefär två dygn, vid full fart under två timmar. Dieslarna laddar det, men de behöver luft: i ytläge, eller på periskopdjup med snorkeln uppe (snorkelknappen eller N). Sköljer en våg över snorkelns huvud stannar de efter några sekunder. Med tomt batteri får motorn bara det dieslarna ger.':
    'Under water the boat runs on the battery (6 MWh). At 4 knots it lasts about two days, at full speed less than two hours. The diesels charge it, but they need air: on the surface, or at periscope depth with the snorkel up (the snorkel button or N). If a wave washes over the snorkel head they stop after a few seconds. With a flat battery the motor gets only what the diesels give.',
  'Läckage': 'Leaks',
  'En hård grundstötning, en kollision eller ett djup under krossdjupet (300 m) ger en läcka i en avdelning. Vattnet strömmar in fortare ju djupare ubåten är. Besättningen tätar hålet och länspumpen länsar, men pumpen orkar mindre på djupet. Gå alltså grundare. Statusraden och panelen El visar vattnet. På 360 m kollapsar skrovet.':
    'A hard grounding, a collision or a depth below crush depth (300 m) gives a leak in a compartment. The water comes in faster the deeper the boat is. The crew plugs the hole and the bilge pump pumps it out, but the pump manages less at depth. So go shallower. The status line and the Power panel show the water. At 360 m the hull collapses.',
  'Sonar och sjökort': 'Sonar and chart',
  '<b>Sonaren</b> (H) hör fartyg och visar deras bäring som ett vattenfall: bäringen från fören tvärs över, tiden nedåt. Efter 20 s klassar operatören kontakten efter propellern. <b>Sjökortet</b> (K) visar djupet, spåret, bojen, fyrarna och sonarens bäringar, och framåt läget om 1, 2 och 3 minuter och stoppsträckan (rött). Ett tryck på kortet ger kursen dit.':
    '<b>The sonar</b> (H) hears ships and shows their bearing as a waterfall: the bearing from the bow across, time downwards. After 20 s the operator classifies the contact by its propeller. <b>The chart</b> (K) shows the depth, the track, the buoy, the lighthouses and the sonar’s bearings, and ahead the position in 1, 2 and 3 minutes and the stopping distance (red). A tap on the chart orders the course there.',
  'Sonaren hör sämre ju fortare du går, och språngskiktet mellan ubåten och fartyget dämpar ljudet. Valar och sillstim hörs också: de klassas som biologiska.':
    'The sonar hears less the faster you go, and a thermocline between the boat and the ship dampens the sound. Whales and herring shoals are heard too: they are classified as biological.',
  'Aktiv sonar och radar': 'Active sonar and radar',
  '<b>Ping</b> i sonaren (A) sänder en ping med den aktiva sonaren. Ekona ger avstånd och bäring till fartygen och vraken inom räckhåll och syns som ringar på sjökortet. Mellan två pingar går minst 10 s.':
    '<b>Ping</b> in the sonar (A) sends one ping with the active sonar. The echoes give range and bearing to the ships and the wrecks within reach, and show as rings on the chart. At least 10 s pass between two pings.',
  '<b>Radarn</b> sitter på en egen mast (radarknappen eller Y). På periskopdjup når antennen nätt och jämnt över vattnet. <b>Radar</b> på sjökortet (X) sänder: varje svep (3 s) ger avstånd och bäring till fartygen innanför radarhorisonten, också i dimma och mörker, och de syns som gröna kryss på kortet.':
    '<b>The radar</b> has a mast of its own (the radar button or Y). At periscope depth the antenna only just reaches above the water. <b>Radar</b> on the chart (X) transmits: each sweep (3 s) gives range and bearing to the ships inside the radar horizon, in fog and darkness too, and they show as green crosses on the chart.',
  'Motorn, propellern, strömningen, ballasten och skrovet låter efter vad ubåten gör. Larm hörs vid grundstötning, grunt vatten, krossdjup och vatten över bryggan. M stänger av ljudet. Uppläsning av order slås på under Inställningar. På startsidan spelar mörk musik, som slås av eller sänks under Inställningar.':
    'The motor, the propeller, the flow, the ballast and the hull sound according to what the boat is doing. Alarms sound at a grounding, in shoal water, near crush depth and with water over the bridge. M turns the sound off. Spoken orders are turned on under Settings. On the start page dark music plays; turn it off or down under Settings.',
  'Om något går fel': 'If something goes wrong',
  'Vid ett fel pausas spelet och en ruta visar en felrapport som går att kopiera. Starta om går till startsidan, därifrån till sjöss igen, eller ladda om sidan. Tar webbläsaren tillbaka grafiken, till exempel när fliken legat i bakgrunden, väntar spelet tills den är tillbaka.':
    'At an error the game pauses and a box shows an error report that can be copied. Start again goes to the start page, and from there to sea again, or reload the page. If the browser takes the graphics back, for example when the tab has been in the background, the game waits until they are back.',
  'Havsområden och väder': 'Sea areas and weather',
  'Du väljer havsområde, ljus och sikt (dag, skymning, natt, dimma) och sjögång. Ljuset ändras sedan med klockan. Ubåtens fasta barlast är anpassad för området, men skikten i vattnet skiljer sig:':
    'You choose the sea area, the light and visibility (day, dusk, night, fog) and the sea state. The light then changes with the clock. The boat’s fixed ballast is adapted to the area, but the layers in the water differ:',
  '<b>Västerhavet:</b> språngskikt på 40–70 m. Ström norrut längs kusten.': '<b>The West Coast:</b> a thermocline at 40–70 m. A current north along the coast.',
  '<b>Östersjön:</b> bräckt vatten och ett saltsprångskikt på 60–80 m. Under det blir ubåten flera ton lättare.':
    '<b>The Baltic:</b> brackish water and a halocline at 60–80 m. Below it the boat becomes several tonnes lighter.',
  '<b>Fjorden:</b> sötvatten i ytan som strömmar ut ur fjorden, en grund tröskel vid mynningen och 380 m djupt innanför.':
    '<b>The Fjord:</b> fresh water at the surface flowing out of the fjord, a shallow sill at the mouth and 380 m of depth inside.',
  '<b>Atlanten:</b> ingen botten inom räckhåll. Krossdjupet 300 m är gränsen.': '<b>The Atlantic:</b> no bottom within reach. The crush depth, 300 m, is the limit.',
  'Fartyg går i varje område. De följer sina rutter, har lanternor i mörker och hörs genom skrovet när de är nära. Kom inte i vägen: en kollision ger läckor.':
    'Ships sail in every area. They follow their routes, carry lights in the dark and are heard through the hull when they are near. Keep out of their way: a collision gives leaks.',
  'Instrumentpanelen visar farten genom vattnet, och längre ner fart och kurs över grund och strömmen (på mobil: tryck på statusraden). I grov sjö rör sig ubåten i ytläge, och vågtopparna kan skölja över ett lågt periskop.':
    'The instrument panel shows the speed through the water, and further down the speed and course over the ground and the current (on a phone: tap the status line). In a rough sea the boat moves about on the surface, and the wave crests can wash over a low periscope.',
  'Att tänka på': 'Worth knowing',
  'Djuprodren verkar bara när ubåten har fart: lyftkraften växer med farten i kvadrat. Stillastående <b>svävar</b> besättningen i stället: den gör ubåten lite tung eller lätt med kompenseringen och neutral igen vid djupmålet. Det går långsamt, några meter i minuten, men tyst.':
    'The stern planes only work when the boat has way on: the lift grows with the square of the speed. Stopped, the crew <b>hovers</b> instead: it makes the boat a little heavy or light with the compensating tank, and neutral again at the depth target. It is slow, a few metres a minute, but quiet.',
  '<b>Flytkraft</b> (i panelen Trim) visar om ubåten är lätt (+) eller tung (−). Ta in eller pumpa ut vatten med In och Ut.':
    '<b>Buoyancy</b> (in the Trim panel) shows whether the boat is light (+) or heavy (−). Take in or pump out water with In and Out.',
  'Under språngskiktet (40–70 m) är vattnet tätare. Ubåten blir då lättare och behöver ta in vatten.':
    'Below the thermocline (40–70 m) the water is denser. The boat then becomes lighter and needs to take in water.',
  'Skrovet trycks ihop mer än vattnet på djupet, så ubåten blir långsamt tyngre ju djupare den går.':
    'At depth the hull is compressed more than the water, so the boat slowly becomes heavier the deeper it goes.',
  'Tryckluften räcker inte till hur många blåsningar som helst. Håll koll på HP-luften.':
    'The compressed air does not last for any number of blows. Keep an eye on the HP air.',
  '<b>Back</b> (telegrafen: Sakta, Halv eller Full back): propellern ger mindre kraft bakåt, och farten blir högst ungefär 6,5 knop (Full back). Rodren verkar omvänt: roder styrbord vrider fören åt babord, och djuprodren likaså. Djupstyraren och rorsmannen tar hänsyn till det. Ubåten glider länge, så slå stopp i god tid.':
    '<b>Astern</b> (the telegraph: Slow, Half or Full astern): the propeller gives less thrust astern, and the speed is at most about 6.5 knots (Full astern). The rudders work the other way round: starboard rudder turns the bow to port, and the stern planes likewise. The planesman and the helmsman allow for it. The boat carries her way a long time, so ring Stop in good time.',

  // src/ui/menuScreens.ts: the introduction
  'Besättningen sköter ubåten': 'The crew sails the boat',
  'Du väljer fart, kurs och djup. Besättningen bestämmer hur: roder, ballast, trim, inbromsning och back.':
    'You choose speed, course and depth. The crew decides how: rudder, ballast, trim, braking and going astern.',
  '<b>Yta</b>, <b>Periskop</b> och <b>Djup</b> till vänster, och djupskalan: tryck eller dra för att välja djup.':
    '<b>Surface</b>, <b>Periscope</b> and <b>Depth</b> on the left, and the depth scale: tap or drag to choose a depth.',
  '<b>Kompassen</b> till höger: tryck eller dra för att välja kurs.': '<b>The compass</b> on the right: tap or drag to choose a course.',
  '<b>Telegrafen</b> väljer fart, från Full back till Full fram. På mobil drar du längs reglaget.':
    '<b>The telegraph</b> chooses the speed, from Full astern to Full ahead. On a phone you drag along the slider.',
  '<b>Planraden</b> ovanför telegrafen säger vad besättningen gör. Tryck på den för detaljer, ballast, trim och el.':
    '<b>The plan line</b> above the telegraph says what the crew is doing. Tap it for details, ballast, trim and power.',
  'Rutorna <b>Djup</b>, <b>Kurs</b> och <b>Fart</b> längst ner visar läget och målet. Tryck på en ruta för att öppna reglaget, och på den igen för att stänga.':
    'The boxes <b>Depth</b>, <b>Course</b> and <b>Speed</b> at the bottom show the reading and the target. Tap a box to open its control, and tap it again to close it.',
  '<b>Planraden</b> ovanför rutorna säger vad besättningen gör. Tryck på den för detaljer, ballast, trim och el.':
    '<b>The plan line</b> above the boxes says what the crew is doing. Tap it for details, ballast, trim and power.',
  'Flikarna längst ner: <b>Karta</b>, <b>Sonar</b> och <b>Vyer</b> (periskopet och masterna).':
    'The tabs at the bottom: <b>Chart</b>, <b>Sonar</b> and <b>Views</b> (the periscope and the masts).',
  'Vill du styra själv? Slå på <b>Expertläge</b> under ☰ → Besättning.': 'Want to steer yourself? Turn on <b>Expert mode</b> under ☰ → Crew.',
  'På dator fungerar också tangenterna: ↑ / ↓ djup, ← / → kurs, Shift + ↑ / ↓ fart, D dyk och S yta.':
    'On a computer the keys work too: ↑ / ↓ depth, ← / → course, Shift + ↑ / ↓ speed, D dive and S surface.',
  'Kör': 'Go',

  // src/ui/menuScreens.ts: the crew
  'På': 'On',
  'Av': 'Off',
  'Du': 'You',
  'Manövern': 'The manoeuvre',
  'Expertläge: du kan ta över roder, djuproder, varvtal, ballast, trim och skyddsnät.':
    'Expert mode: you can take over rudder, stern planes, revolutions, ballast, trim and safety net.',
  'Du väljer fart, kurs och djup. Besättningen sköter roder, ballast, trim och fart och väljer själv hur.':
    'You choose speed, course and depth. The crew has rudder, ballast, trim and speed, and decides how.',
  'Expert': 'Expert',
  'Vem sköter vad? Ändringen gäller när du fortsätter.': 'Who has what? The change applies when you continue.',
  'Besättningen sköter allt': 'The crew has everything',
  'Du sköter allt': 'You have everything',

  // src/ui/menuScreens.ts: the logbook, lost graphics, errors, a lost boat
  'Inget loggat än.': 'Nothing logged yet.',
  'Grafiken försvann': 'The graphics were lost',
  'Grafiken är tillbaka.': 'The graphics are back.',
  'Webbläsaren tog tillbaka grafikkortet, till exempel när fliken låg i bakgrunden. Spelet står i paus och fortsätter när grafiken kommer tillbaka.':
    'The browser took the graphics card back, for example while the tab was in the background. The game is paused and goes on when the graphics come back.',
  'Ladda om sidan': 'Reload the page',
  'Något gick fel': 'Something went wrong',
  'Spelet stötte på ett fel. Starta om går till startsidan, eller ladda om sidan om felet kommer tillbaka.':
    'The game ran into an error. Start again goes to the start page, or reload the page if the error comes back.',
  'Felrapport': 'Error report',
  'Starta om': 'Start again',
  'Kopiera felrapport': 'Copy the error report',
  'Ubåten förlorad': 'The boat is lost',
  'Gå med igen': 'Join again',

  // src/ui/log.ts
  'tgb': 'kbd',
  'pek': 'touch',

  // src/ui/cutawayInfo.ts
  'Fylld {} %: {}': 'Filled {} %: {}',
  'av': 'of',
  'Ventilerna är öppna: vatten strömmar in, luften går ut.': 'The vents are open: water flows in, the air goes out.',
  'Blåses med tryckluft.': 'Being blown with compressed air.',
  'Trimpumpen går: {} kvar {}.': 'The trim pump is running: {} left to go {}.',
  'förut': 'forward',
  'akterut': 'aft',
  'Kompenseringspumpen går: {} kvar {}.': 'The compensating pump is running: {} left to go {}.',
  'in': 'in',
  'ut': 'out',
  'Tryck på skrovet: {} bar ({} m djup).': 'Pressure on the hull: {} bar (depth {} m).',
  'Läckage: {} l/s strömmar in. Besättningen tätar.': 'Leak: {} l/s flowing in. The crew is plugging it.',
  'Vatten i rummet: {} m³ ({} %).{}': 'Water in the room: {} m³ ({} %).{}',
  ' Länspumpen går.': ' The bilge pump is running.',
  'HP-luft: {} bar.': 'HP air: {} bar.',
  'Pumparna går.': 'The pumps are running.',
  'Batteriet: {} %, {}.': 'The battery: {} %, {}.',
  'laddas med {} kW': 'charging at {} kW',
  '{} kW ut': '{} kW out',
  'Dieslarna går: {} kW till batteriet och motorn.': 'The diesels are running: {} kW to the battery and the motor.',
  'Dieslarna väntar på luft: hissa snorkeln eller gå till ytläge.': 'The diesels are waiting for air: raise the snorkel or go to the surface.',
  'Dieslarna står still.': 'The diesels are stopped.',
  'Snorkeln: uppe, luft kommer in.': 'The snorkel: up, air coming in.',
  'Snorkeln: uppe, huvudventilen stängd.': 'The snorkel: up, the head valve shut.',
  'Snorkeln: nere.': 'The snorkel: down.',
  'Snorkeln: {} % uppe.': 'The snorkel: {} % up.',
  'Snorkeln: uppe.': 'The snorkel: up.',
  'Huvudmotorn: {} rpm, {} kW.': 'The main motor: {} rpm, {} kW.',
  'Periskopet: uppe.': 'The periscope: up.',
  'Periskopet: nere.': 'The periscope: down.',
  'Periskopet: {} % uppe.': 'The periscope: {} % up.',
  'Bryggan: bemannad.': 'The bridge: manned.',
  'Bryggan: utrymd.': 'The bridge: cleared.',
  'Roder: {}°, djuproder: {}°.': 'Rudder: {}°, stern planes: {}°.',
  'Propellern: {} rpm.': 'The propeller: {} rpm.',
  'Fritt flödande: fylls med vatten när ubåten dyker.': 'Free-flooding: fills with water when the boat dives.',

  // src/ui/perfMeter.ts
  '{} bilder/s · fysik {} ms ({} µs/steg) · grafik {} ms (max {}) · UI {} ms': '{} frames/s · physics {} ms ({} µs/step) · graphics {} ms (max {}) · UI {} ms',

  // src/game/app.ts
  'Besättningen sköter ubåten. Välj fart, kurs och djup med kontrollerna längst ner, så väljer besättningen hur. Planraden säger vad den gör. ☰ → Hjälp förklarar.':
    'The crew sails the boat. Choose speed, course and depth with the controls at the bottom, and the crew decides how. The plan line says what it is doing. ☰ → Help explains.',
  'Gå till sjöss: bilden visas på den delade skärmen.': 'Put to sea: the picture is shown on the shared screen.',
  'Bilden visas på den delade skärmen, {} halva.': 'The picture is shown on the shared screen, {} half.',
  'vänster': 'left',
  'höger': 'right',
  'Ubåten visas inte längre på den delade skärmen.': 'The boat is no longer shown on the shared screen.',
  'Du är {}.': 'You are {}.',
  'Förbindelsen bröts. Ansluter igen …': 'The connection was lost. Connecting again …',
  'Förbindelsen är tillbaka.': 'The connection is back.',
  '{} Skanna koden i en ledig halva igen, eller ta tillbaka bilden med ☰ → Koppla från skärmen.':
    '{} Scan the code in a free half again, or take the picture back with ☰ → Disconnect from the screen.',
  'Kopplar ubåten till den delade skärmen …': 'Putting the boat on the shared screen …',
  'menyn': 'the menu',
  'världen': 'the world',
  'Fel:': 'Error:',
  'Läge:': 'State:',
  'simuleringstid': 'simulation time',
  'Webbläsare:': 'Browser:',
  'Adress:': 'Address:',
  'Tryck på ett rum, en tank eller tornet för att se vad som finns där.': 'Tap a room, a tank or the sail to see what is there.',
  'Ljudet är avstängt (M).': 'The sound is off (M).',
  'Ljudet är på (M).': 'The sound is on (M).',
  'Bryggan är utrymd. Yttre vy.': 'The bridge is cleared. Outside view.',

  // src/game/remoteGame.ts
  'Servern svarar inte. Försök igen om en stund.': 'The server does not answer. Try again in a while.',

  // src/game/screenApp.ts
  'Ansluter …': 'Connecting …',
  'Helskärm': 'Full screen',
  '← Startsidan': '← Start page',
  'Spelare {}': 'Player {}',
  'Ubåten är inte till sjöss just nu. Den visas här när spelaren går till sjöss igen.':
    'The boat is not at sea right now. It is shown here when the player puts to sea again.',
  'QR-kod till': 'QR code for',
  ': skanna med telefonen': ': scan with your phone',
  'Gå till sjöss på telefonen: den blir ditt kontrollbord, och bilden visas här.':
    'Put to sea on the phone: it becomes your control desk, and the picture is shown here.',
  'Väntar.': 'Waiting.',
  'Två ubåtar': 'Two submarines',
  'Förbindelsen är tillbaka. Skanna den nya koden.': 'The connection is back. Scan the new code.',

  // src/game/tips.ts
  'Periskopet är uppe. Dra i bilden för att vrida det, och tryck Z eller Zoom för att förstora. Sänk det innan ubåten går djupare eller fortare.':
    'The periscope is up. Drag in the picture to train it, and press Z or Zoom to magnify. Lower it before the boat goes deeper or faster.',
  'Sonaren hör ett fartyg. Öppna sonaren (H) för bäringen, och håll undan från dess kurs. En ping (A) ger avståndet.':
    'The sonar hears a ship. Open the sonar (H) for the bearing, and keep clear of her course. A ping (A) gives the range.',
  'Batteriet är under hälften. På periskopdjup med snorkeln uppe (N) startar maskinisten dieslarna. Låg fart laddar fortare.':
    'The battery is below half. At periscope depth with the snorkel up (N) the engineer starts the diesels. Low speed charges faster.',
  'Under språngskiktet är vattnet kallare och tätare, och ubåten blir lättare. Besättningen trimmar för det.':
    'Below the thermocline the water is colder and denser, and the boat becomes lighter. The crew trims for it.',
  'Det är natt. Periskopet ser lite, men fyrarna och fartygens ljus syns. Sonaren och radarn ser i mörker.':
    'It is night. The periscope sees little, but the lighthouses and the ships’ lights show. The sonar and the radar see in the dark.',
  'Tips: {}': 'Tip: {}',

  // src/game/wiring.ts
  'back': 'astern',

  // src/render/controlRoom.data.ts
  'Periskopet': 'The periscope',
  'Pulpeten': 'The helm',
  'Ballastpanelen': 'The ballast panel',
  'Plottbordet': 'The plot table',
  'Sonarhytten': 'The sonar room',
  'Pumparna': 'The pumps',
  'Mässen': 'The mess',
  'Dieslarna': 'The diesels',
  'Huvudmotorn': 'The main motor',
  'Förrådet': 'The fore room',

  // src/render/controlScreens.ts
  'DJUP m': 'DEPTH m',
  'FART kn': 'SPEED kn',
  'varv': 'revs',
  'KURS °': 'COURSE °',
  'RODER': 'RUDDER',
  'DJUPRODER': 'PLANES',
  'STAMP': 'PITCH',
  'KRÄNG': 'ROLL',
  'UNDER KÖL': 'UNDER KEEL',
  'HP-LUFT': 'HP AIR',
  'BATTERI': 'BATTERY',
  'DÖRRAR ÖPPNA': 'DOORS OPEN',
  'DÖRRAR STÄNGDA': 'DOORS SHUT',
  'AKTER': 'AFT',
  'FÖR': 'BOW',
  // The tanks' short names on the ballast screen (`shortName` of the names in sim/config/submarine.ts).
  'HB för': 'MBT fwd',
  'HB akter': 'MBT aft',
  'Trim för': 'Trim fwd',
  'Trim akter': 'Trim aft',
  'Komp.': 'Comp.',

  // src/render/interior.ts
  'Sonardom': 'Sonar dome',
  'Fritt flödande för. Bogsonarens hydrofoner lyssnar efter fartyg.': 'Free-flooding bow. The bow sonar’s hydrophones listen for ships.',
  'Tornet': 'The sail',
  'Fritt flödande torn med periskopmast, snorkel- och antennmaster och den öppna bryggan överst.':
    'Free-flooding sail with the periscope mast, the snorkel and antenna masts and the open bridge at the top.',
  'Akterpik': 'Aft peak',
  'Fritt flödande akter med styrmaskinerna för roder och djuproder och axelgenomföringen.':
    'Free-flooding stern with the steering gear for the rudder and the stern planes, and the shaft seal.',
  'Bogsonarens elektronik i skåp längs sidorna, förråd och lastlucka. Trimtanken för ligger under durken.':
    'The bow sonar’s electronics in cabinets along the sides, stores and the loading hatch. The forward trim tank lies under the deck.',
  'Övre däck: periskopbrunn, roder- och djuproderpulpet, ballastpanel, plottbord, sonar- och radiohytt. Nedre däck, genom luckan i durken: pumprummet, HP-luftflaskorna och kompressorerna.':
    'Upper deck: the periscope well, the helm and planes console, the ballast panel, the plot table, the sonar and radio rooms. Lower deck, through the hatch in the deck: the pump room, the HP air bottles and the compressors.',
  'Övre däck: mäss, kabyss, gunrum, tvättrum och kojer. Nedre däck: batterirummet med cellerna som driver huvudmotorn. Kompenseringstanken ligger under.':
    'Upper deck: mess, galley, wardroom, washroom and bunks. Lower deck: the battery room with the cells that drive the main motor. The compensating tank lies below.',
  'Två dieselmotorer med generatorer som laddar batteriet vid snorkling.': 'Two diesel engines with generators that charge the battery when snorkelling.',
  'Huvudmotorn (elmotor), ställverket och axeln akterut. Trimtanken akter ligger under durken.':
    'The main motor (electric), the switchboard and the shaft aft. The aft trim tank lies under the deck.',
  'Huvudballasttank utanför tryckskrovet. Fylls genom att ventilerna öppnas och blåses tom med tryckluft.':
    'Main ballast tank outside the pressure hull. Flooded by opening the vents, and blown empty with compressed air.',
  'Trimtank under durken. Vatten pumpas mellan för och akter för att trimma stampvinkeln.':
    'Trim tank under the deck. Water is pumped between forward and aft to trim the pitch.',
  'Kompenseringstank. Vatten pumpas in från havet eller ut för att göra ubåten neutral.':
    'Compensating tank. Water is pumped in from the sea, or out, to make the boat neutral.',
  // The tanks' and compartments' names (sim/config/submarine.ts), shown by the cutaway's information box.
  'Huvudballast för': 'Main ballast forward',
  'Huvudballast akter': 'Main ballast aft',
  'Trimtank för': 'Trim tank forward',
  'Trimtank akter': 'Trim tank aft',
  'Kompenseringstank': 'Compensating tank',
  'Förrum': 'Forward compartment',
  'Manöverrum': 'Control room',
  'Bostäder och batterier': 'Accommodation and batteries',
  'Maskinrum': 'Engine room',
  'Elmotorrum': 'Motor room',
};
