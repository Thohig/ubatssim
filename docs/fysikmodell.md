# Fysikmodellen

[English](physics.md) · **Svenska**

Det här dokumentet beskriver hur simuleringen i `src/sim/` fungerar: ekvationer, data, källor och vilka förenklingar som gjorts. Alla parametrar finns i `src/sim/config/` med kommentar om källa och enhet. Värden som inte är kontrollerade mot den angivna källan är märkta `// APPROX`.

## Källor

| Kortnamn | Källa |
|---|---|
| [F21] | T. I. Fossen, *Handbook of Marine Craft Hydrodynamics and Motion Control*, 2:a uppl., Wiley 2021. Rörelseekvationer, Coriolis, medsvängande massa för sfäroider, tvärströmsmotstånd. |
| [R90] | R. F. Roddy, *Investigation of the Stability and Control Characteristics of Several Configurations of the DARPA SUBOFF Model*, DTRC/SHD-1298-08, 1990. Storleksordningen på de linjära manöverkoefficienterna. |
| [P01] | T. Prestero, *Verification of a Six-Degree of Freedom Simulation Model for the REMUS AUV*, MIT 2001. Upplägget av fen- och propellermodellen. |
| [WB] | Wageningen B-serien, öppenvattendiagram. Linjäriserade K_T och K_Q. |
| [C12] | J. Carlton, *Marine Propellers and Propulsion*, 3:e uppl., Butterworth-Heinemann 2012, kap. 6. Propellern back (fyrkvadrantdata). |
| EOS-80 | UNESCO:s tillståndsekvation för havsvatten. Densitet och kompressibilitet. |
| [U83] | R. J. Urick, *Principles of Underwater Sound*, 3:e uppl., 1983. Sonarekvationen, sfärisk spridning, omgivningsbrus efter sjögång. |
| [R04] | D. Ross, *Mechanics of Underwater Noise*, 1987/2004. Fartygs utstrålade buller och hur det växer med farten. |
| [Morison m.fl. 1950] | J. R. Morison, M. P. O'Brien, J. W. Johnson och S. A. Schaaf, "The force exerted by surface waves on piles", *Petroleum Transactions* 189 (1950). Vågornas tröghetskraft. |
| DNV-RP-C205 | DNV, *Environmental Conditions and Environmental Loads*, 2021. Medsvängande massa för plattor (tornet) och Morisons ekvation (§6). |
| [Clarke 1983] | D. Clarke, P. Gedling och G. Hine, "The application of manoeuvring criteria in hull design using linear theory", *Trans. RINA* 125 (1983). Fartygens Y_v̇, N_ṙ, Y_v och N_r. |
| [Söding 1982] | H. Söding, "Prediction of ship steering capabilities", *Schiffstechnik* 29 (1982). Fartygens X_u̇. |
| [Barrass 2004] | C. B. Barrass, *Ship Design and Performance for Masters and Mates*, Elsevier 2004. Blockkoefficienter per fartygstyp. |

## Koordinatsystem och tillstånd

- **Världen:** NED (x norr, y öster, z nedåt).
- **Kroppen:** FRD (x föröver, y styrbord, z nedåt). Origo ligger midskepps på skrovets centrumlinje.
- **Tillstånd:** 14 element.
  - position η₁ = (x, y, z)
  - quaternion q = (w, x, y, z), kropp → värld
  - kroppshastigheter ν = (u, v, w, p, q, r)
  - propelleraxelns varvtal n [varv/s].
- **Övrigt tillstånd** uppdateras explicit en gång per tidssteg: rodrens och djuprodrens utslag, masternas läge, tankarnas vatten- och luftinnehåll, HP-luften, kvarvarande pumpmängder, vattnet och hålen i avdelningarna, batteriets laddning och generatorernas effekt. Ordningen är fast: ställdon, huvudballast, pumpar, läckage, kompressorer, el.

## Rörelseekvationer

Enligt [F21] kap. 3 och 6:

```
η̇₁ = R(q) ν₁
q̇  = ½ q ⊗ (0, ν₂)
(M_RB + M_A) ν̇ + C_RB(ν) ν = τ
τ  = g(η) + τ_dämpning + τ_fenor + τ_propeller + τ_kontakt
```

- **M_RB** byggs från total massa, tyngdpunkt r_g och tröghet kring tyngdpunkten, med Steiners sats ([F21] ekv. 3.44).
- **C_RB(ν)ν** räknas med Kirchhoffs form ([F21] sats 3.2), som är skevsymmetrisk och därför varken tillför eller tar bort energi.
- **Tornets medsvängande massa** (`sailAddedMassMatrix`): tornet är en tunn platta som bara trycker vatten i sidled. Med spegelbilden i skrovet är det en platta 2·4,6 × 7 m, och m = C_A·ρ·(π/4)·c²·2h / 2 med C_A = 0,654 (`hydro.sailAddedMass`, DNV-RP-C205 tabell D-2, APPROX), ~119 t. Massan verkar i tornets punkt, vars fart i sidled är v + r·x − p·z, så M_A får m·JᵀJ med J = (0, 1, 0, −z, 0, x): kopplingarna Y_ṗ, Y_ṙ och K_ṙ, och större K_ṗ och N_ṙ. Trycket över höjden är elliptiskt, så tyngdpunkten ligger 4h/(3π) över skrovet. K_ṗ går från 0,74·10⁶ till 3,9·10⁶ kg·m², så ubåten rullar långsammare. M_A är inte längre diagonal: strömmens term M_A·ν̇_c tar hela kolumnerna, så tornet ger också moment. Munk-momentet räknas på skrovet ensamt. Från Swift-porten (milstolpe 9). Bara den del av tornet som är under vatten räknas (`sailWetness`, med vågen där tornet står): höjden h blir den våta höjden, både här och för tornets lyftkraft, som verkar mitt på den våta delen. I ytläge är båda noll. Förut räknades hela tornet vått också i ytläge: 119 t höll emot rullningen (1–1,6° i grov sjö), och lyftkraften krängde ubåten 9,5° inåt i en gir i 15 knop.
- **C_A** tas inte med separat. De linjära manöverkoefficienterna kommer från försök med fasthållen modell och innehåller redan den medsvängande massans Coriolis- och Munk-bidrag. Att lägga till C_A skulle räkna dem två gånger.
- **Integration:** klassisk RK4 med dt = 0,01 s (100 Hz). Quaternionen normaliseras efter varje steg. Massegenskaperna fryses under steget. Simuleringen är deterministisk.

## Skrov och massa

- **Skrovet** är en rotationskropp, 60 m lång med radien 3,1 m: elliptisk för (9 m), cylindrisk mittdel och parabolisk akter (16 m). Volymen blir ~1 496 m³, alltså ~1 530 t deplacement i undervattensläge.
- **Tankar** är data (`TankDef`): id, typ, position, form, volym och fyllnadsgrad.

  | Tank | Volym | Läge (x) |
  |---|---|---|
  | Huvudballast för | 110 m³ | +24 m |
  | Huvudballast akter | 110 m³ | −23,5 m |
  | Trimtank för | 7,5 m³ | +18 m |
  | Trimtank akter | 7,5 m³ | −17 m |
  | Kompenseringstank | 20 m³ | midskepps |

  Vattnets tyngdpunkt i en tank flyttas med fyllnadsgraden (tanken fylls nerifrån).
- **Avdelningar** (förrum, manöverrum, bostäder och batterier, maskinrum, elmotorrum) finns som data för den framtida genomskärningsvyn.
- **Torrvikt och torr tyngdpunkt** härleds ur konstruktionsläget. Ubåten ska vara neutral och plan på 25 m med full huvudballast och övriga tankar på konstruktionsfyllnaden, med tyngdpunkten BG = 0,35 m under flytcentrum. Det ger ~1 290 t torrvikt och ~14 % reservdeplacement i ytläge.
- **Massegenskaper** räknas om varje tidssteg: massa, tyngdpunkt och tröghet (tankvattnet som punktmassor, med Steiners sats).

## Hydrostatik

- **Skivmodell:** skrovet delas i 80 skivor. För varje skiva beräknas den nedsänkta arean av cirkeln och dess tyngdpunkt exakt, för en rak vattenlinje i skivans plan som tar hänsyn till krängning och stamp. Summan ger flytkraft, flytcentrum och rätande moment i alla lägen, från ytläge till helt nedsänkt.
- **Tornet** är fritt vattenfyllt och ger ingen flytkraft.
- **Vattnets densitet:** ρ(z) = ρ₀(1 + κ_w ρ₀ g z) + Σ Δρᵢ·s((z − topᵢ)/(bottenᵢ − topᵢ)), där s är en mjuk steg­funktion (smoothstep) och κ_w = 4,4·10⁻¹⁰ Pa⁻¹. Ytdensiteten ρ₀ och skikten beror på havsområdet (`config/waters.ts`, EOS-80):

  | Område | ρ₀ (kg/m³) | Skikt |
  |---|---|---|
  | Västerhavet | 1 025,0 | +0,8 kg/m³ på 40–70 m (termoklin) |
  | Östersjön | 1 005,4 | +0,6 på 20–40 m (termoklin), +2,4 på 60–80 m (haloklin) |
  | Fjorden | 1 012,0 | +14,5 på 3–9 m (botten av sötvattenskiktet) |
  | Atlanten | 1 026,6 | +0,6 på 50–150 m |

- **Trycket** är den exakta integralen av densitetsprofilen: p(z) = p_atm + g[ρ₀z + ρ₀²κ_w g z²/2 + Σ Δρᵢ·Iᵢ(z)], där Iᵢ är integralen av smoothstep (t³ − t⁴/2 inom skiktet).
- **Fast barlast per område:** torrvikten härleds med områdets vattenprofil, som när en marin justerar barlasten i hamn inför ett nytt hav. Ubåten är därför neutral på konstruktionsdjupet i alla områden, och skillnaderna märks i skikten. Kompenseringstanken (20 m³) skulle inte räcka för skillnaden mellan Västerhavets och Östersjöns ytvatten (~30 t).
- **Neutral start:** startläget `neutral` justerar kompenseringstanken så att flytkraften är lika med vikten på startdjupet.
- **Skrovets kompression:** V = V₀(1 − κ_h Δp) med κ_h = 6·10⁻¹⁰ Pa⁻¹ (APPROX). Eftersom κ_h > κ_w blir ubåten långsamt tyngre ju djupare den går, som riktiga stålskrov.
- **Tyngdkraften** angriper i tyngdpunkten.

- **Fri vätskeyta** (`src/sim/freeSurface.ts`): vattnet i en delvis fylld tank eller en vattenfylld avdelning står vågrätt i världen, så när ubåten kränger eller stampar flyttar det sig mot den låga sidan och ger ett moment åt samma håll. Den rätande armen minskar med ρ·i/Δ per fri yta, där i är ytans yttröghetsmoment kring sin egen axel [F21 §4.1]. Tyngdpunkten flyttas δ = (i_y·n_x, i_x·n_y)/(V·n_z), med n tyngdens riktning i kroppen, högst en sjättedel av ytans längd och bredd (en halvfull låda som lutar tills vattnet är en kil), och tyngden i den punkten ger momentet δ × m·g·n. För små vinklar är det ρ·g·i·sin φ. Lådformade tankar har samma yta på alla höjder och tonas in inom 2 % från tom och full (`FREE_SURFACE.edge`, APPROX); i cylindrar och avdelningar är ytans bredd kordan på vattnets höjd. Trimtankarna och kompenseringstanken tar ~4 % av BG i krängning och ~12 % i stamp; ett halvfullt manöverrum nästan hela den rätande armen i stamp. Ytorna räknas om med massegenskaperna. När besättningen stoppar en grund blåsning och ventilerar för ett djupmål nollställs djupslingorna: med den fria ytan höll stampintegralen annars ubåten nära ytan i minuter. Från Swift-porten (milstolpe 9).

## Ström och sjögång

- **Ström:** varje område har en ytström v_c = U·e^(−d/d₀) i en fast riktning: Västerhavet 0,25 m/s norrut (d₀ = 20 m), Östersjön 0,1 m/s (15 m), fjorden 0,4 m/s söderut (6 m) och Atlanten 0,3 m/s mot nordost (150 m). APPROX.
- **Relativ hastighet:** dämpning, fenor, propeller (anströmningen V_a) och periskopmasten räknas på ν_r = ν − ν_c [F21 §10.3]. Rörelsen mot botten ges av ν. För en ström som är konstant i NED är ν̇_c = −ω × v_c i kroppsaxlar, och (M_RB + M_A)ν̇ får tillägget M_A·ν̇_c.
- **Loggen** visar farten genom vattnet, och autopiloten reglerar på den. Fart och kurs över grund visas separat. Startfarten gäller genom vattnet, så ubåten driver med strömmen från början.
- **Vågor:** en deterministisk summa av sju reguljära djupvattenvågor (ω² = gk) med amplituder från ett Pierson–Moskowitz-spektrum, spridda ±0,5 rad i riktning och 0,75–1,7·ω_p i frekvens. Σa² = Hs²/8 ger rätt signifikant våghöjd. Faserna är fasta.

  | Sjögång | Hs | Tp |
  |---|---|---|
  | Lugnt | 0 | – |
  | Måttlig sjö | 1,25 m | 6 s |
  | Grov sjö | 3 m | 8,5 s |

- **Vågorna i fysiken:**
  - Varje skiva i hydrostatiken räknas mot den lokala vattenytan η(x, y, t) (Froude–Krylov i hydrostatisk form).
  - Vågornas banhastighet (linjär teori, avtar som e^(−kd)) läggs till strömmen i den relativa hastigheten.
  - Periskophuvudets och bryggans djup räknas mot vågytan.
  - **Tröghetskraften** (`src/sim/waveForces.ts`): Morisons tröghetsterm per skiva, ρ·(C_FK + C_a)·A·dx·a_n, där a_n är vattnets totala acceleration Du/Dt (lokal plus konvektiv, `waveTotalAcceleration`) vinkelrätt mot skrovets axel [Morison m.fl. 1950; DNV-RP-C205 §6]. C_FK = 1 är tryckgradienten i den ostörda vågen, och C_a = k₂ ur Lambs faktorer, samma som i M_A, så att en neutral ubåt utan fart följer vattnet. Förut kände ett neddykt skrov ingen våg. I ytan verkar båda delarna på skivans neddykta area fullt ut: hydrostatiken tar vågens tryck som om det nådde oförminskat ned till kölen (ρ·g·b·η på en skiva med vattenlinjebredden b), och det som avtagandet med djupet tar bort är till första ordningen ρ·A·a_z (Smith-effekten), alltså Froude–Krylov-delen; i sidled ger hydrostatiken ingenting. Förut tonades Froude–Krylov-delen in från halvt till helt neddykt skiva, och en koefficient som växte när vågen steg på skrovet gav en egen medelkraft och ett eget girmoment: uppmätt i måttlig sjö (Hs 1,25 m) 16–29 kN i sidled (45 % av vad en vägg som speglar varje våg skulle känna, ρ·g·L·Hs²/16 = 59 kN) och upp till 280 kN·m kring lodlinjen, mot de 220–350 kN·m rodret ger i 3 knop. I ytläge kunde ubåten inte hålla en kurs tvärs sjön under 5–6 knop (i 3 knop låg rodret dikt 30° från kursen, och 000 → 070 med vågorna mot 070 gick aldrig). Nu 5–8 kN och högst 130 kN·m; i 3 knop hålls kursen inom ~4° och giren på 70° tar ~170 s (123 s i stiltje). Det som återstår är en gräns hos ubåten: i grov sjö (Hs 3 m) behöver den ~6 knop för att hålla en kurs tvärs sjön, i måttlig sjö 3. APPROX.
  - **Sugeffekten** (`waveSuction`, `Simulation.seaSuction`): andra ordningens medelkraft mot ytan, (1 + C_a)·ρ·V·Σ k·a²·ω²·e^(−2kd). Med skrovets axel på 13 m (periskopdjup) ~2,3 t i grov sjö och ~0,3 t i måttlig, på 25 m ~0,5 t och ~0,03 t, på 40 m ~0,1 t i grov sjö (uppmätt med `seaSuction`). Den kommer ur tröghetskraften (den konvektiva delen) och ingår i fysiken; `seaSuction` är medelvärdet för besättningen. Testet jämför medlet av den simulerade kraften med formeln inom 5 %.
  - Från Swift-porten (milstolpe 9).
- **Nedsänkt andel** (`submergedFraction`, ytläge i instrumenten och trimassistenten) räknas från skrovets form utan kompressibiliteten. Med den inräknad sjönk andelen under 0,999 vid ~166 m, och djupt vatten visades som ytläge.
- **Ytläget:**
  - **Strålningsdämpning:** där skrovet skär vattenlinjen verkar en vertikal kraft −c·b·dx·w per skiva, där b är vattenlinjens bredd och w skivans vertikalfart mot vattnet. c = 4 000 N s/m³ ger ζ ≈ 0,2 i hiv vid fart noll. APPROX. Utan den saknade det dämpning i hiv, och hivresonansen (~6 s) gav orimliga rörelser i grov sjö.
  - **Lågtrycksblåsare:** när bryggan är bemannad blåser den in 1,5 m³/s luft (fri luft) i huvudballasten, upp till 0,7 bar övertryck. Annars pumpar vågorna ut luften genom bottenöppningarna. APPROX.

## Huvudballast och tryckluft

- **Ideal gas vid konstant temperatur (Boyles lag):** p·V är proportionellt mot luftmängden, och tillståndet är p·V för luften i varje tank.
- **Jämvikt:** tanken är öppen mot havet i botten, så luftens tryck är det hydrostatiska trycket vid den inre vattenytan:

  ```
  p_luft = p(z_botten) − ρ g H f,    V_luft = (1 − f) V_tank,    p_luft · V_luft = PV
  ```

  Fyllnadsgraden f löses ur en andragradsekvation. Luften trycks ihop när ubåten dyker och expanderar när den stiger. Luft som inte får plats bubblar ut genom bottenöppningarna.
- **Ventilering:** när ventilen är öppen strömmar luft ut genom en öppning med C_d A √(2Δp/ρ_luft), högst ljudhastigheten. Det ger en fyllningstid på ~50 s från ytläge.
- **Blåsning:** PV-flödet är k·√(p_flaska² − p_tank²). Flaskorna rymmer 6 m³ vid 250 bar, och flasktrycket sjunker enligt Boyle. En nivåvakt stänger blåsningen när tanken är tom. En nödblåsning från 255 m tömmer flaskorna till ~15 bar.
- **Kompressorer** (`systems/compressor.ts`): när luft når intaget (ytläge, eller snorkelns huvud över vattnet) och flaskorna har under 250 bar, ökar p·V i flaskorna med 0,1 MPa·m³/s (tomt till fullt på 25 min), och elen belastas med 60 kW. Med fulla flaskor står de still, så en ubåt som aldrig blåser räknas exakt som förut.
- **Trim- och kompenseringstank:** pumpas med 5 respektive 6 l/s. Trimtankarna pumpas mellan för och akter, kompenseringstanken mot havet.

## Hydrodynamik

**Medsvängande massa:** diagonal, från en prolat sfäroid med samma längd och bredd, med Lambs k-faktorer ([F21] §6.3), skalad till verkligt deplacement:
- X_u̇ = −k₁ m_f
- Y_v̇ = Z_ẇ = −k₂ m_f
- M_q̇ = N_ṙ = −k′ I_f
- K_ṗ = 10 % av rulltrögheten (APPROX).

**Dämpning** i prime-systemet [F21], skalad med L = 60 m. Linjära termer skalas med U = |ν₁|:
```
X = ½ρL² X′uu u|u|
Y = ½ρL² Y′v U v + ½ρL³ Y′r U r        N = ½ρL³ N′v U v + ½ρL⁴ N′r U r
Z = ½ρL² Z′w U w + ½ρL³ Z′q U q        M = ½ρL³ M′w u w + ½ρL⁴ M′q U q
K = ½ρL⁴ K′p U p + K_pp p|p|
```
- **Momenten från anfallsvinkeln** (`angleOfAttackMoments` i hydrodynamics.ts): M′w och N′v är hela momentet framåt, och delas i Munk-momentet och fendelen. Munk-delen är Kirchhoffs term ur skrovets medsvängande massa, (m₃₃ − m₁₁) i stamp och (m₂₂ − m₁₁) i gir ur `addedMassMatrix` vid ytdensiteten (`hullMunk`, `Simulation.munk`; skrovet utan tornet), M′ ≈ 0,013. Den går med u·w och −u·v. Resten, fenorna och skrovets viskösa lyftkraft (M′w − Munk ≈ −0,0075, stabiliserande; N′v + Munk ≈ +0,005), går med |u|·w och |u|·v. Framåt blir stampmomentet detsamma som förut, ½ρL³M′w·u·w, och girmomentet ½ρL³N′v·u·v, inom 2 % av det tidigare U·v. Akterut byter bara Munk-delen tecken: förut bytte också fenornas del tecken i stamp, och Munk-delen bytte inte i gir. Utan fart framåt eller back försvinner båda, så en ubåt som stiger rakt upp får inget moment (med U·w fick en ubåt som blåste med lite fart ett moment fören ned hur den än rörde sig). Akterut är ubåten därför instabil i stamp och gir, och fortare än ~3 knop också utan stampfart, eftersom Munk-momentet växer med u² och den rätande armen inte gör det. Från Swift-porten (milstolpe 9).
- **Tillägg:**
  - tvärströmsmotstånd integrerat längs skrovet (C_D = 0,8)
  - små linjära termer i fysikaliska enheter, så att rörelser dämpas även vid fart noll. I sid- och höjdled är de 1·10⁴ N/(m/s) utan fart och 4·10⁴ med fart (`hydro.way`: tillägget 3·10⁴ växer som (u/1 m/s)² och är fullt från 1 m/s fram eller back). Med fart står de för en del av skrovets normalkraft, och autopiloterna är inställda med dem. Utan fart var 4·10⁴ fyra gånger tvärströmsmotståndet vid svävningens farter (~1,3·10⁵·w² N) och halverade dem. Från 1 m/s räknas det exakt som förut.
- **Koefficienterna** är storleksmässigt hämtade från SUBOFF [R90] men är märkta APPROX. Testerna kontrollerar att de ger:
  - rak-kurs-stabilitet i horisontal- och vertikalplanet (C_H > 0, C_V > 0)
  - passivitet (den symmetriska delen av den linjära dämpningen är positivt definit).

## Roder, djuproder och torn

Lyftkraften är ½ρU²·A·C_L(α) med en linjär lyftkurva, överstegring vid ~22° och en platå på 70 % efter överstegringen. Inducerat motstånd är C_L²/(πΛ).

| Yta | Area | Läge |
|---|---|---|
| Roder (vertikalt) | 10 m² | −27 m |
| Djuproder (horisontellt) | 10 m² | −26,5 m |
| Tornet | 30 m² | +8 m, 5,4 m över centrumlinjen |

- **Lokal anströmning:** fenans hastighet är ν₁ + ν₂ × r_fena, vilket ger den lokala anfallsvinkeln.
- **Rörliga fenor:** skrovkoefficienterna innehåller redan fasta fenors bidrag, så bara ökningen från utslaget läggs till: ΔC_L = C_L(δ + α_f) − C_L(α_f).
- **Vågmotståndet** (`waveResistance`, `hydro.waves`): en ubåt nära ytan gör egna vågor, och de kostar kraft. X = ½ρL²·X′ww·x⁶/(1 + x⁶)·f·u|u| med X′ww = −0,0066 (6 gånger skrovets X′uu) och x = Fr/0,257, Fr = u/√(gL). f är 1 tills skrovets rygg är under vattnet och därefter e^(−2gz/u²) på djupet z under det, som vågornas höjd i kvadrat, och tonas ut så att motståndet är exakt noll från 18,6 m (tre diametrar). Kurvan är anpassad (APPROX) till toppfarten i ytläge för båtar i samma storlek: Type 209/1200 11–11,5, Gotland 11 och Type 212 12 knop, mot 20–22 neddykt (uppgifter ur uppslagsverk). Farterna i ytläge blir 8 knop vid 0,37 MW, 10 vid 1,3 MW och högst 11,4 vid 2,9 MW; förut var toppfarten 18,9 också där. På 13 m djup når Full 17,2 knop, och i periskopfart (högst 6 knop) märks inget. `rpsForSpeed` räknar med motståndet på ubåtens djup. Djupet räknas från stilla vatten, och vattnet framför och bakom ubåten ändras inte.
- **Rullningen i ytläge:** perioden är ~8 s. Den linjära rulldämpningen utan fart är 6·10⁵ Nm/(rad/s) med torrt torn (`lowSpeed.KpSurfaced`), 5 % av kritisk dämpning, och 2·10⁶ helt nedsänkt, däremellan efter tornets våta del. 5 % är den viskösa rulldämpning som Hermanski och Kim (2010) använde för en ubåt i ytläge, enligt Journal of Ocean Engineering and Technology (2022); originalet är inte läst (APPROX). I grov sjö (H_s 3 m) från sidan rullar ubåten som mest ~20°, eftersom vågornas period (8,5 s) ligger nära rullningens. I måttlig sjö ~5°.
- **Girdämpningen utan fart** (`lowSpeed.Nr`, 4·10⁷ Nm/(rad/s), APPROX) tonas bort framåt med (u/1 m/s)² och är borta från 1 m/s; därefter dämpar N′r. Den gällde förut i alla farter, och 180° i 4 knop tog 334 s. Akterut finns den kvar: utan den tål ubåten i ytläge bara 0,1–0,2°/s innan den svänger runt.
- **Tornet** finns inte i skrovkoefficienterna och bidrar med hela sin lyftkraft. Det ger den typiska krängningen in i svängen.
- **Back:** när vattnet kommer bakifrån räknas utslaget med omvänt tecken (−δ), eftersom fenans bakkant då möter vattnet först. Ett roderutslag åt styrbord vrider då fören åt babord, och djuproder ned lyfter fören. Utslaget räknas i den mån vattnet kommer längs fenan (`axialShare`): fullt upp till 45° anströmningsvinkel (`FIN_FLOW.fullAngle`, APPROX; över vinklarna i alla girar, så manöverprovet är oförändrat) och därifrån mjukt ned till noll med vattnet rakt tvärs fenan. En ubåt utan fart som stiger rakt upp eller driver i sidled får alltså ingen kraft av roder och djuproder, och ingenting hoppar när farten byter tecken (förut gav 30° djuproder 67 kN längs rörelsen i 3 m/s rakt upp, och kraften bytte värde vid u = 0). Tornets inducerade motstånd följer den axiella strömningen på samma sätt.
- **Utslagen** följer börvärdet med högst 4°/s, och max är ±30°.
- **Tecken:** positivt roder = styrbord, positivt djuproder = dyk.

## Propeller

```
2π J_axel ṅ = Q_motor − Q_prop
T = ρD⁴(a n|n| − b V_a|n|/D),   Q = ρD⁵(c n|n| − d V_a|n|/D),   V_a = u(1 − w)
```
- **Propellern:** D = 3,0 m, w = 0,25 och t = 0,15. Formen ovan är linjära K_T(J) och K_Q(J) [WB] skrivna så att de är jämna genom n = 0.
- **Back (n < 0):** alla fyra koefficienterna multipliceras med 0,6. Bladen möter vattnet med baksidan, och en fast propeller ger ungefär 55–70 % av dragkraften framåt vid samma varvtal [C12] (APPROX). Båda termerna är noll vid n = 0, så kraft och moment är kontinuerliga. Formen gäller också när axeln går mot fartriktningen, alltså vid inbromsning.
- **Motorn:** varvtalsreglerad, med momentframkoppling och P-återkoppling, begränsad till 160 kNm och 2,9 MW. Back tillåter drivningen högst 1,8 varv/s (108 rpm) (APPROX). Ubåten är kursinstabil med aktern först, och back används bara för att manövrera.
- **Reaktionsmomentet** −Q verkar på skrovet och ger en liten krängning.
- **Inbromsning:** medan ubåten går framåt genom vattnet (u > 0,3 m/s) tillåter drivningen backvarv till 3,0 varv/s (180 rpm), eftersom stabilitetsskälet bakom 108 rpm gäller gång med aktern först. Motorns moment och effekt begränsar. Stopp (fartmål 0) backar för fullt tills u < 0,5 m/s. Därifrån minskar besättningen backvarvet med farten som är kvar, ∛(u ÷ 0,0274) varv/s (från back ∛(|u| ÷ 0,046) fram; `CONN.stopEase`, APPROX), och lämnar till fartautopiloten, som nollställs, först under 0,05 m/s. Varvtalskommandot går tillbaka till noll med 0,15 varv/s², och farten axeln tar av på vägen dit går med kuben på varvtalet (dragkraften med kvadraten): 1,8 varv/s tar 0,16 m/s. Kommandot följer också axelns gräns när den går från 180 till 108 rpm vid 0,3 m/s. Förut låg det kvar på 180 rpm och var 8 s efter, så att ubåten fick 0,1 m/s back (0,18 i ytläge) och låg 8–10 m akter om stoppet tre minuter senare, och ett Stopp beordrat i 1 knop, med axeln knappt i back, gled 25 m på 90 s (nu 9 m på 28 s). Från 8 knop: stilla efter ~58 s och 147 m (före full back 205 s och 293 m). Från 2 knop tar stoppet 22 m, och det mesta är tiden det tar att vända axeln.
- **Resultat:** ~19 knop vid 240 rpm framåt neddykt, ~11,4 knop i ytläge (vågmotståndet, 2,9 MW vid 223 rpm) och ~6,5 knop vid 108 rpm back.
- **Skrovet back:** samma koefficienter som framåt. Termerna som beror på u byter tecken med farten, och fenorna får vattnet bakifrån (se Roder, djuproder och torn). Hur väl en fartygsmodell för framåtfart beskriver gång med aktern först är inte kontrollerat (APPROX).

## Periskop, snorkel och brygga

- **Snorkeln** är en grövre mast (D = 0,5 m) bredvid periskopet, med foten på x = 6,4 m. Den hissas 7,2 m på 10 s, och huvudet når över stilla vatten ner till ~14 m djup. Masten ger motstånd på samma sätt som periskopet (`systems/masts.ts`, en klass för båda). Huvudventilen är öppen så länge huvudet ligger minst 0,15 m över den lokala vågytan.
- **Periskopet** är en teleskopmast med foten överst i tornet (x = 8,6 m, 7,7 m över centrumlinjen). Den hissas 7,5 m på 8 s. Uppe sitter huvudet 15,2 m över centrumlinjen, så det når över stilla vatten ner till ~14 m djup (CO), med kölen på ~17 m. Periskopdjupet i spelet är 13 m.
- **Mastens motstånd:** den våta delen av masten ger tvärströmsmotstånd ½ρC_D·D·L·u|u| (C_D = 1,0, D = 0,35 m) i fram- och sidled, med moment kring dess mitt. Vid 8 knop blir det några kN.
- **Bryggan:** ögonpunkten sitter 8,6 m över centrumlinjen, durken på 7,4 m och brygglisten 1,1 m över durken. Når vattnet över listan utryms bryggan.

## Batteri och dieslar (`systems/electrics.ts`)

Ett delsystem som uppdateras en gång per tidssteg, efter läckaget.

```
last        = P_axel / η + P_hotell + P_läns          η = 0,92,  P_hotell = 60 kW,  P_läns = 25 kW
generatorer = min(P_gen, last + P_gen · a(SoC))        P_gen = 1,2 MW (två dieslar), rampar upp 80 kW/s
batteri     = last − generatorer                       (positivt = urladdning)
SoC        ← SoC − batteri · dt / E                    E = 6 MWh (21,6 GJ)
a(SoC)      = 1 under 80 %, sedan linjärt ned till 0,1 vid 100 %   (blybatteriets laddningsacceptans)
```

- **Axeleffekten** är motorns moment gånger axelns vinkelhastighet i det aktuella tillståndet (`propellerForces`). En motor som bromsar återvinner inget.
- **Dieslarna** går när de är beordrade och får luft: i ytläge (bryggdurken minst 0,3 m över vattnet) eller med snorkelns huvud över vattnet. Dieslar som redan går klarar 4 s utan luft, när en våg sköljer över huvudet. Sedan stannar de. Stillastående dieslar startar bara med luft.
- **Motorns effektgräns** är 2,9 MW så länge batteriet har mer än 2 %. Under det minskar gränsen linjärt mot det generatorerna ger utöver hotellasten och länspumpen (gånger η). Ett tomt batteri utan dieslar ger ingen effekt alls. Gränsen går in i `propellerForces` och i telemetrins cache.
- **Ett vattenfyllt maskinrum** (över 30 %) stoppar dieslarna, och ett vattenfyllt elmotorrum stoppar motorn.
- **Värdena** (APPROX) är typiska för klassen: 4–8 MWh blyceller och två generatorer på 0,5–0,8 MW. Batteriet räcker ~50 h vid 4 knop, ~16 h vid 8 knop och under 2 h vid full fart. Snorkling laddar ~1,1 MW.
- **Besättningen** (src/control) startar dieslarna under 95 % och stoppar dem vid 99 %, men bara spelaren hissar snorkeln.

## Läckage (`systems/flooding.ts`)

Tryckskrovets fem avdelningar kan ta in vatten genom hål.

```
Q = C_d · A · √(2 Δp / ρ)        C_d = 0,6,  Δp = trycket vid avdelningens mitt − atmosfärstrycket
A ← A · e^(−dt/τ)                τ = 150 s (besättningen tätar), utom under krossdjupet
länspump = 20 l/s · max(0, 1 − djup/250 m)    den blötaste avdelningen först
```

- **Volymen** som kan fyllas är 75 % av π·R²·L för avdelningen (maskiner och däck tar resten, APPROX).
- **Massan:** vattnet är en punktmassa mitt i avdelningen, på höjden R·(1 − f), där f är fyllnadsgraden. Det läggs till massegenskaperna (`computeMassProperties`, `extra`). Flytkraften ändras inte, eftersom skrovets volym är densamma. Fri vätskeyta försummas.
- **Hål:**
  - Hård grundstötning, över 1 m/s: A = 4 cm² · (v / 1 m/s)². I fören om ubåten gick framåt, i aktern om den backade, under bostäderna om den sjönk rakare än den gick. Beröringar av botten med mindre än 5 s emellan är en och samma grundstötning och ger ett hål, efter den hårdaste av dem (`damage.groundingEpisode`): en köl som går upp på en långgrund botten i 3–5 m/s lyfter och slår i igen efter 1–4 s, och varje beröring över 1 m/s slog förut upp sitt eget hål (med den gamla dämpningen fem beröringar på 20 s, 155 cm² mot 36 cm² för en; med dämpningen nära kritisk två beröringar och dubbla hålet).
  - Kollision med ett fartyg: efter stötens energi, i avdelningen där stöten tar (se Kollision med fartyg).
  - Under krossdjupet 300 m växer ett hål i maskinrummet med 10⁻⁵ m² per sekund och meter under krossdjupet.
  - På 360 m kollapsar skrovet: alla avdelningar får stora hål, och spelet slutar.
- **Händelser** (läcka, tätad, länsad, kollaps) samlas i delsystemet och skrivs i loggen av kontrollern. Skyddsnätet blåser huvudballasten när det kommit in mer än 15 m³.

## Akustik (`acoustics.ts`, `config/acoustics.ts`, src/control/sonar.ts)

Sonarekvationen för bredbandsljud, i dB re 1 µPa [U83]:

```
SE = SL − TL − NL + AG − DT          (> 0: hörs)
TL = 20·log₁₀ r + α·r + 20 dB per skikt mellan källa och mottagare        α = 1 dB/km
```

- **Fartygens källnivå** (SL): lastfartyg 172, färja 168 och fiskebåt 150 dB vid 12 knop, plus 50·log₁₀(v/v₀) [R04] (APPROX).
- **Ubåtens källnivå:** 112 dB vid 4 knop, plus 30·log₁₀(v/4 knop). Över 6 knop + 1 knop per 10 m djup kaviterar propellern (+18 dB). Dieslarna ger +24 dB (APPROX).
- **Skikten:** varje skikt i vattenprofilen (termoklin, haloklin, sötvattnets botten) vars mitt ligger mellan källans och mottagarens djup ger 20 dB extra förlust (för ett eko alltså två gånger). Det är en grov bild av hur skiktet böjer av ljudet.
- **Brus:** havet 55 dB + 4 dB per meter våghöjd, och ubåtens eget strömningsbrus 48 dB vid 4 knop, plus 40·log₁₀(v/4 knop), adderat som effekter. Ubåtens bogsonar har AG = 18 och DT = 6 dB.
- **Segelbåtar** har ingen propeller: 118 dB vid 12 knop, målstyrka 5 dB, masthöjd 14 m för radarn (APPROX).
- **Terrängens skugga** (`seabed.ts`, `terrainBlocks`): ljudet mellan två punkter är skuggat när marken på en rak linje mellan dem når mer än 2 m ovanför linjen. Linjen provas var 60:e meter mot ett grovt rutnät med 50 m rutor (`areaAcousticGround`, eftersom kontaktmodellens 4 m-rutnät skulle fylla tusentals rutor längs en ljudväg), och sökningen hoppas över när det grundaste i rutorna ligger djupare än båda ändarna. En skuggad väg får 35 dB extra förlust (det som tar sig runt genom diffraktion och bottenstudsar, APPROX [U83]), ett eko två gånger. Det gäller den passiva sonaren och pingens ekon. Djuphavet skuggar aldrig, så Atlantens testsituationer räknar exakt som förut.
- **Bottentyp** (`seabed.ts`, `bottomType`): berg där lutningen är över 0,3 (1 − n_upp) eller ovan vattnet, berg eller grus mellan 0,12 och 0,3, och annars efter terrängen: i skärgården sand och grus till 18 m och lera djupare, i fjorden grus och sand till 90 m, på sockeln sand och grus till 260 m (sanddyner) och lera djupare, i djuphavet lera (slam).
- **Bottenekot:** en ping mot något som är mindre än 50 m över botten drunknar i bottnens efterklang. Ekot minskar med (S_b + 45)·(1 − h/50) dB, där S_b är bottnens spridningsstyrka: lera −40, sand −31, grus −27 och berg −21 dB (Lamberts lag vid 10–20° infallsvinkel, APPROX [U83 kap. 8]). Över berg nära botten blir det 24 dB, över lera 5 dB. Högre upp är det exakt 0.
- **Spridningsskiktet** (DSL): djurplankton och småfisk i ett skikt som står på 400 m på dagen och 50 m på natten (natt och skymning), ±35 m, där vattnet är djupare än 300 m. Ubåtens egen ping får ett diffust eko från skiktet. Ljuset (natt, skymning) påverkar alltså simuleringen här och i sillens djup och ljud: `World.night` sätts av sessionen och av testernas `ScenarioRunner`.
- **Liv** (`sim/life.ts`): valar och sillstim är kinematiska som fartygen och följer en rutt i slinga. En val dyker till sitt djup (kaskelot 500 m, knölval 60 m, vikval 40 m, späckhuggare 30 m) med 1,5 m/s, stannar och kommer upp i tid till att andas vid ytan (kaskelot 40 min nere, 8 min uppe). Ett stim står på sitt dagdjup eller nattdjup och håller sig minst halva sin storlek + 5 m över botten. Källnivåer medan de låter (APPROX): kaskelotens klick 175 dB (bara nere), knölvalens sång 168, vikvalens pulståg 158, späckhuggarnas visslingar 160 och sillens tickande (FRT) 118 dB, bara på natten [Møhl 2003, Wilson 2004]. Valarna låter en del av varje period. Målstyrka: val 12 dB, stim 22 dB. Sonaren klassar dem som biologiska efter 20 s, och tappar dem först efter 320 s utan ljud, så att en val mellan sina läten inte blir en ny kontakt varje gång.
- **Vrak** ligger i terrängen (`SHELF_TERRAIN.wrecks`): skrovets form läggs på höjdfunktionen, så att ubåten kan gå på grund mot det. Målstyrka 20 dB vid en ping.
- **Bäringen** till en kontakt avviker med 4/(1 + SE/4) grader gånger en deterministisk sinus. Inget slumptal används.

## Trålar

- **Trålen** (`systems/snag.ts`, `config/hazards.ts`): en trålare drar sin trål `distance` m akter om sig, `width` bred, mellan `top` och `bottom` m djup. Trålens öppning dras efter trålaren i en lina med den längden (`Vessel.mouth`): den följer trålarens spår, genar på insidan av en gir och går aldrig fortare än trålaren. Förut satt den på en stel arm längs kursen och svepte runt girens utsida i 12 m/s. Öppningen ligger i fartygets tillstånd (`VesselState.mouth`), så att ögonblicksbilden bär den till sidan och nätet ritas där det fångar (`trawlPose`, `VesselView.placeTrawl`): förut ritades det rakt akterut, och efter en gir var det ritade nätet inte det som fångade. Är en punkt på ubåtens axel (var 4:e meter, plus skrovradien) inne i trålens 40 m långa öppning fastnar ubåten. Då verkar F = 4·10⁵·u² + 1,5·10⁵·u N mot fart framåt (u > 0 över grund, relativt trålaren: nätet sitter i trålaren och inte i vattnet, så en ström för inte i väg en fasthållen ubåt förut), och trålaren stannar. Har ubåten flyttat sig mer än 150 m från där den låg i nätet när den fastnade (`SNAG.slip`; driven tvärs eller akteröver av strömmen, eller sliten igenom) släpper trålen också. Back fortare än 0,2 m/s i 12 s får trålen att släppa, och samma trål kan inte fånga ubåten igen på 600 s. Kraften är med i telemetrins cache (`snag`).

## Aktiv sonar och radar (src/control/sonar.ts, src/control/radar.ts, `config/sensors.ts`)

- **Pingen:** ekot från ett fartyg hörs om SE = 215 − 2·TL + TS − NL + 18 − 10 > 0, med TL mellan ubåtens djup och fartygets halva djupgående och NL ubåtens eget brus. Målstyrkan TS är 25 dB för lastfartyg och färjor, 10 för fiskebåtar och 5 för segelbåtar (APPROX [U83]). Ekon kommer från högst 12 km. Avståndet har felet 0,4 % och bäringen 1° (fasta funktioner av tiden). Mellan två pingar går minst 10 s.
- **Radarhorisonten:** d = 4,12·(√h₁ + √h₂) km för antennhöjderna i meter (standardrefraktion, k = 4/3). Antennen sitter på radarmasten (`config/submarine.ts`, `radar`, 7,0 m utskjutning), och dess höjd över den lokala vågytan är `−Simulation.bodyPointDepth(radarHead())`. Fartygens masthöjd är 25 m (lastfartyg), 28 m (färja), 6 m (fiskebåt) och 14 m (segelbåt). Radarn visar högst 24 km. I sjö med Hs > 1,5 m döljer sjöklottret fiskebåtar inom 2,5 km. Ett svep var 3:e s ger avstånd (0,3 %) och bäring (0,5°).
- **Andra ubåtar** (i en gemensam värld): den passiva sonaren hör dem med `subSourceLevel` (fart, djup, dieslar) och klassar dem som ubåt med 7 propellerblad (APPROX) och axelns varvtal. Pingen ger eko med målstyrkan 15 dB (10–25 dB från för till tvärs, APPROX [U83]), med bottenekots maskning. Radarn ser tornet i ytläge och masterna som är uppe (lägst 0,5 m över vattnet), och sjöklottret döljer dem nära som små båtar. En stigning från djupet håller för en ubåt nära som för ett fartyg.
- **Radarmasten** ger motstånd i vattnet som periskopet och snorkeln (`systems/masts.ts`): en cylinder med diametern 0,4 m och Cd = 1,0.

## Skott och världen till sjöss

- **Vattentäta dörrar** (`systems/flooding.ts`): en per skott, 0,6 m², 10 s att stänga eller öppna, tröskel 0,4 m. Vattenytan i en avdelning tas som vågrät, på höjden 2R·fyllnad över avdelningens botten mitt i den. Genom en öppen dörr rinner Q = Cd·A·(1 − stängd)·√(2g·Δh) från den avdelning där ytan står högre, över tröskeln, till grannen (Δh till grannens yta eller tröskeln, det som är högst). Det räknas bara när någon avdelning har vatten. Länspumpen tar `drainTarget` först om den är blöt, annars den blötaste.
- **Världen till sjöss** (src/control/patrol.ts, en gång per sekund): utöver områdets civila trafik finns depåfartyget, som ligger för ankar (90 m, ingen propeller) där bojen står (`patrolShips`). Klockan (`conditionsAt`) går 7 200 s dag, 1 200 s skymning, 7 200 s natt och 1 200 s gryning från det valda ljuset; natt och skymning sätter `World.night`. Ny trafik: ett lastfartyg på 110–150 m i 9–13 knop var 1 200:e s, högst 3, på områdets farleder (`AreaInfo.patrol.lanes`). Spelet har inga uppdrag och mäter inga resultat.

## Grundstötning

- **Terrängen** är en deterministisk höjdfunktion (`terrain.ts`, parametrar i `config/terrain.ts`). Den beskriver övergången från öppet hav (280–375 m) till en skärgård i Bohusläns stil, med rundade granithällar, kobbar och sund längs nord–sydliga sprickdalar. Simuleringen läser den via ett cachat rutnät med 4 m upplösning och bilinjär interpolation.
- **Kontaktpunkter:** ~80 punkter runt skrovet, plus tornets topp, för och akter.
- **Kontaktkraft:** en punkt under markytan får en kraft längs markens normal, beräknad ur höjdfältets gradient, plus Coulombfriktion:

  ```
  F_n = max(0, k·inträngning − c·v_n),   k = 2·10⁷ N/m,   c = 10⁷ Ns/m,   μ = 0,4
  ```

  Friktionen är utjämnad med tanh vid låg glidhastighet. Dämpningen är nära kritisk för en punkt mot ubåtens massa (2·√(k·m) ≈ 1,1·10⁷), som i kollisionen med fartyg: med det tidigare värdet 2·10⁶ studsade en ubåt som gick rakt in i en brant bergvägg (brantare än 2:1) tillbaka med 55 % av farten, nu med ~15 %. Inträngningen i vila beror bara på k.
- **Ekolodet** visar bottendjup minus kölens djup.

## Kollision med fartyg (`src/sim/vesselHull.ts`, `systems/shipContact.ts`, `config/collision.ts`)

Förut körde ett fartyg rakt igenom ubåten och slog ett fast hål på 15 cm² i manöverrummet. Nu är det en kontakt mellan skroven, från Swift-porten (milstolpe 10).

- **Fartygets skrov** är ett prisma: en låda L × B från fribordet (0,8·T, minst 1,5 m) ned till djupgåendet, med en kilformad för (de främre 15 % av längden) där bredden går från B till 0. Formen är konvex, så en punkts inträngning är det minsta avståndet till ett av planen, och normalen är det planets.
- **Kontaktkraften** är grundstötningens: ubåtens kontaktpunkter, fjäder och dämpare längs fartygsskrovets normal och utjämnad Coulombfriktion mot den relativa glidhastigheten, där fartygets hastighet i punkten räknas med. Dämpningen är nära kritisk (10⁷ N s/m per punkt, plastisk stöt), som grundstötningens. Styvhet och dämpning skalas per fartyg med m_v/(m_s + m_v): mot ett stort fartyg som mot botten, mot en segelbåt mjukare, så att fartygets explicita steg är stabilt med 1/100 s. Fartygens lägen och hastigheter fryses under ett tidssteg, som massegenskaperna (`World.obstacles`).
- **Åt båda håll:** ubåten känner också, med omvänt tecken, fartygets egna punkter inne i sitt skrov och torn (`vesselContactPoints`: stäven, bogarna, låringarna och akterspegeln, högst 1,5 m isär från vattenlinjen till kölen; `subPenetration` som mellan två ubåtar). Ubåtens punktringar ligger 4,75 m isär, och en segelbåt på 3,6 m gick förut rakt igenom skrovet mellan dem i vart fjärde möte. En stäv som träffar tvärs trycker därmed längs ubåtens egen normal, inte längs bogkilens sneda. Ett sjunkande fartyg bromsar mot stillastående från båda håll och hålls inte på plats mot stöten.
- **Motkraften:** kraften på varje fartyg summeras med RK4:s vikter (1, 2, 2, 1)/6 över stegets fyra kraftberäkningar, alltså impulsen som ändrade ubåtens rörelsemängd, och läggs med motsatt tecken på fartyget (`Vessel.push`). Fartyget har massa och medsvängande massa i fart, sidled och gir: ∇ = L·B·T·C_B (C_B per fartygstyp [Barrass 2004]), −X_u̇ = 2,7·ρ·∇^(5/3)/L² [Söding 1982], Y_v̇, N_ṙ, Y_v och N_r ur Clarkes formler [Clarke 1983], I_z = m·(0,25·L)². Sidfarten och girhastigheten dör ut med dämpningen, och fartyget följer sedan sin rutt igen. Rörelsemängden (ubåten plus fartyget) bevaras under stöten inom 5 %.
- **Skadan:** en ny stöt (ingen kontakt de senaste 2 s) har som energi det arbete normalkrafterna tar ur den slutande rörelsen, E = ∫ Σ f_n·max(0, −v_n) dt över alla punkter i kontakt (`ShipContactResult.work`, summerat med RK4:s vikter). Det räknas från första beröringen tills det har stått still i 0,2 s, högst 1 s (`COLLISION.blowQuiet`, `blowTime`): skroven går ihop på 0,1–0,5 s, och händelsen, hålet och loggraden kommer när energin är räknad. Fartygets besättning stoppar redan vid första beröringen. Arbetet är den rörelseenergi stöten faktiskt kostar, hur många punkter som än delar på den, och aldrig mer än ½·m_red·v² för den slutande rörelsen, med de medsvängande massorna i m_red (`tests/collisionEnergy.test.ts`), utom det som en kraft som fortsätter driva ihop skroven lägger till medan de går ihop (en blåst ubåt som stiger under en köl i 2,5 m/s: ungefär en tiondel till). Förut var energin ½·m_red·v_n² med den snabbaste punktens fart i kontaktens första tidssteg och massorna utan medsvängande massa. Det räknade ingenting två gånger, men det var fel åt båda håll: en beröring utan fart längs normalen (kölen som stryker tornets topp) gav 0 J också när stöten kom en tiondels sekund senare, en stöt långt från tyngdpunkten räknades som en mitt på, och en ubåt som träffas tvärs räknades utan sin medsvängande massa i sidled (lika stor som deplacementet). Under 60 kJ håller skrovet ("Skrovet höll. Ingen läcka."), därefter blir hålet 15 cm² per MJ, högst 500 cm², ett hål per stöt, i avdelningen där stöten tar (arbetets tyngdpunkt längs ubåten: fören i förrummet, tornet i manöverrummet, aktern i elmotorrummet). Ett fartyg lättare än 500 t sjunker när energin per kilo av dess massa är över 5 J/kg: fiskebåten sjunker när ubåten rammar den i ~3 m/s, segelbåten i ~2,5 m/s.
- **Uppmätt** (lastfartyg 120 m och 12 700 t i 10 knop mot en ubåt som ligger still; inom parentes energin när bara ubåtens punkter provades mot fartygets prisma, och sedan med fartygets egna punkter men den gamla formeln): tvärs midskepps i ytläge 26 MJ och 390 cm² (3,1 och 15,5 MJ; ½·m_red·v² är 30 MJ med ubåtens medsvängande massa, 15,7 MJ utan), tvärs mot fören 8,4 MJ (ubåten girar undan; 3,1 och 14,5 MJ), akterifrån längs ubåten 1,7 MJ (3,1 och 3,1 MJ), kölen tvärs över tornet på 14 m 1,0 MJ (ubåten rullar undan; 3,6 MJ och 0 J), stäven mot tornet längs ubåten på 14 m 15 MJ (3,6 och 18 MJ). Ubåtens för i 3 m/s mot lastfartygets sida: 6,2 MJ och 92 cm² (5,7 MJ). Bogkilens sneda normal tog förut fyra femtedelar av en tvär stöts energi, så att samma hål på ~50 cm² kom ur nästan vilken påkörning som helst.
- **Fartygets besättning** backar med 0,3 m/s² tills fartyget ligger still, ligger still i 2 minuter och går sedan vidare (`Vessel.collided`), men inte så länge en ubåt som skrovet skulle träffa ligger i vägen (`Vessel.blocked`, `World.inTheWay`): tornets topp högst 1 m under kölen, och skrovet, som det ligger, inne i den led fartygets bredd sveper från aktern till 150 m för om stäven, 3 m bredare på var sida från bogarna och framåt (`COLLISION.clearBelow`, `clearAhead`, `clearAbeam`). En ubåt under kölen, bredvid leden eller långsides håller inte fartyget; den första ledens bredd var ubåtens halva längd + 15 m på var sida hur ubåten än låg, och den nådde 15 m under kölen, så att en ubåt på periskopdjup bredvid en fiskebåt höll den för gott. Dessförinnan körde fartyget på samma ubåt igen varannan minut. Kommer det i gång medan skroven ännu ligger mot varandra stannar det igen. Ligger ubåten kvar i vägen 5 minuter efter väntan (`blockedWait`) backar fartyget 100 m i 1,5 m/s och går runt den: i högst 3 m/s mot en punkt tvärs om ubåten, 40 m fritt från den på den sida som är längst från dess mitt, och sedan vidare längs rutten (`Vessel.detour`, `World.wayRound`). Medan det backar ser det 100 m längre fram i leden, så att en ubåt som ligger 50–150 m för om stäven fortfarande är den det går runt; annars kom den utanför leden under backningen, och fartyget tog upp rutten och körde på den igen i full fart. Vägen runt provas som det spår fartyget skulle följa (`Vessel.track`: det girar som det kan mot punkten och går 300 m vidare längs rutten): punkten ska gå att nå, botten (ubåtens 4 m-rutnät, `World.waterAt`) ska ligga djupare än djupgåendet + 3 m under fartygets mitt och 10 m utanför var sida i varje punkt av spåret, och spåret ska gå fritt från ubåten och från varje annan ubåt fartyget ser. Duger den sidan inte tas den andra, och duger ingen backar fartyget inte utan väntar kvar (`Vessel.hemmed`); förut gick det runt över land.
- **Fartygens utkik** (`World.lookout`, var tionde steg, `COLLISION.lookEvery`, för ett fartyg under gång): en ubåt med tornet över vattnet ses, och en som fartyget har stött emot minns det i 2 timmar (`Vessel.wary`, `COLLISION.remember`), då också på periskopdjup så länge skrovet kan träffa den. Ligger en sådan ubåt längs den väg fartyget kommer att gå (`World.sighted`: spåret ur `Vessel.track`, alltså rutten med dess girar och vägen runt en ubåt det redan går runt) inom 300 m för om stäven plus stoppsträckan (leden 10 m bredare på var sida, `lookAhead`, `lookAbeam`; den närmaste av flera) går fartyget runt den som efter en kollision, om det har minst 120 m till den (`detourRoom`) och en väg runt som duger; annars stannar det och väntar som efter en stöt (`Vessel.giveWay`), så länge utkiken har ubåten i vägen (`Vessel.gaveWay`), och efter `blockedWait` backar det undan och går runt. Förut var leden rak för om stäven också där rutten girar (en ubåt bortom en ruttpunkt drog fartyget av rutten i en hel cirkel), ett fartyg som stannat för en ubåt 3–10 m bredvid leden stannade om och om igen, och vägen runt en ubåt kunde gå in i en annan. En ruttpunkt närmare än 200 m när fartyget är runt räknas som passerad (ubåten kan ligga på den). En ubåt under ytan som fartyget inte har stött emot ses inte, och utan ubåt i leden rörs fartyget inte: dess rörelse är då exakt som förut (determinismtestets referens är oförändrad). Testerna av själva stöten har fartyg utan utkik (`VesselDef.lookout: false`). Ubåtens fart räknas inte in, så en ubåt som korsar i hög fart kan ändå bli påkörd (APPROX). Förut såg fartygen ingenting: en ubåt i ytläge i leden blev påkörd i full fart (25 MJ), och på nästa varv igen. Test: `tests/long/shipLookout.long.test.ts`, `shipLookoutRoute.long.test.ts`, `shipDetourLand.long.test.ts`.
- **Manöverrummet** skakar efter energin, √(E / 5 MJ), från 0,08 för en lätt beröring till 1 (`collisionShake`).
- Ett fartyg som kör över ubåten på periskopdjup trycker den nedåt och drar den med sig, och en lätt ubåt under ett fartyg som ligger still trycks in några centimeter och ligger an utan att studsa.

## Kollision mellan ubåtar (`systems/subContact.ts`, `src/sim/world.ts`)

I en gemensam värld (`SharedWorld`, se `docs/multiplayer.md`) kan ubåtarna stöta i varandra.

- **Den andra ubåtens skrov** är rotationskroppen ur `hullRadius` (det yttre skrovet) och tornet som en låda. Normalen lutar med radiens lutning r′(x), så att en stöt mot fören eller aktern trycker längs ubåten också; inträngningen är (r − d)/√(1 + r′²). Tornets fot ligger inne i skrovet och har ingen yta.
- **Kontaktkraften** är fartygskontaktens (fjäder, nära kritisk dämpare och friktion), med den andra ubåtens hastighet i punkten. Båda ubåtarna har samma massa, så styvhet och dämpning skalas med ½.
- **Ingen impuls lämnas över:** den andra ubåten är en hel simulering, inte ett kinematiskt fartyg. Varje ubåt ser de andra frusna som de var före tidssteget (`World.frozenSub`) och känner sin egen kontaktkraft. Krafterna är lika och motriktade så när som på formerna (punkter mot en rotationskropp), alltså Newtons tredje lag tillräckligt nära för en stöt, och RK4 och determinismen håller.
- **Skadan** räknas för varje ubåt för sig, som mot ett fartyg: arbetet normalkrafterna tar ur den slutande rörelsen (`SubContactResult.work`), hålet ur `collisionHole` i avdelningen där stöten tar, och en ny stöt efter 2 s utan kontakt. Båda ubåtarna räknar samma punktpar och därmed hela stötens arbete, och varje skrov tar hälften: förut fick båda ett hål efter hela energin, tillsammans mer än rörelseenergin i stöten. En ubåt som rammar en annan tvärs i 6 knop förlorar 4,0 MJ av de 4,3 MJ som finns i den slutande rörelsen: 1,9–2,1 MJ och ~30 cm² i var och en (förut 3,4–3,7 MJ var), och den knuffar den andra ~10 m.
- **Med en ubåt** sätts ingen kontakt alls (`subContact.obstacles` är tom och `version` står still), så räkningen är exakt som förut.

## Autopilot (src/control)

- **Djup:** kaskad. En djup-PID ger ett börvärde för stampvinkeln (högst ±12°), och en stamp-PID styr djuprodren. Djupslingan har kp = 0,02 rad/m, ki = 0,0001 rad/(m·s) och kd = 0,3 rad/(m/s): 40 → 13 m vid 4 knop tar ~4,5 min med under 1 m överskjutning. Integralen arbetar inom 1,5 m från målet, och utanför det bara när djupet står stilla (under 0,005 m/s), annars blir en ubåt som vilar 2 m från målet kvar där. Med en zon på 8 m samlade den ett börvärde med fören uppåt under inflygningen, och en stigning från 40 m till periskopdjup vid 4 knop svängde över ~6 m och bröt ytan. Med de tidigare värdena (kp 0,012, ki 0,0004, kd 0,45, stilla under 0,02 m/s) tog de sista 5 m 2–3 minuter, och integralen, snabbare än slingan, fick ubåten att pendla ±2–3 m kring periskopdjupet efter en stigning, så att snorkeln doppades. Integralen står still medan djuprodret ligger i (nästan) fullt utslag, så att den inte vrids upp. Nedåt begränsar besättningen stampvinkeln till asin(1,0 m/s ÷ u), mellan 5° och 12° (`Conn.diveLimit`): 12 knop ger 9,3° och ~0,9 m/s, och 13 → 100 m tar ~146 s i stället för ~128 s. Full fram är undantaget (12°, ~1,9 m/s). Närmare botten än 30 m eller 30 s sjunkande, och djupare än 250 m (skrovet kollapsar på 360 m), gäller 5°, också i Full fram. Uppmätt före gränsen överskjutning 0,6–2,6 m (8–19 knop), så den är till för sjunkfarten mot botten och djupet, inte för överskjutningen. Framåt under 1,42 m/s (~2,8 knop) har stampvinkelns börvärde omvänt tecken, och mellan 1,42 och 1,48 m/s går det genom noll (`AUTOPILOT_TUNING.slowPlanes`, APPROX; uppmätt omslagsfart 1,44 m/s på 30 m och 1,47 på 100 m, och mellan 1,3 och 1,55 m/s ger 10° djuproder under 1 cm/s. Med bandet 1,3–1,5 var börvärdet nästan noll i hela 2,6–2,9 knop, och i 2,75 knop låg ubåten 0,3–1 m från djupet i minuter; nu är det bara vid själva omslagsfarten, ~2,8 knop, som kompenseringen ensam bär djupet, se Låg fart nedan. Bandet läses med farten utjämnad över 20 s, `slowPlanesFilter`: i sjögång svänger farten genom vattnet ±0,2 m/s med varje våg, och i 2,8 knop på 16 m i måttlig sjö bytte börvärdet tecken med varje våg, så att rodren gick 298° i minuten mot 114° i 3,2 knop; nu ~80°. Den utjämnade farten är aldrig mer än 0,2 m/s från den verkliga, `slowPlanesSwing`, så att en ubåt som tar fart från stillastående inte styr åt fel håll): under djuprodrens omslagsfart flyttar deras lyftkraft hela ubåten mer än stampvinkeln de ger (vinkeln de orkar hålla går med u², sjunkfarten den ger med u³). Med det vanliga tecknet matade loopen sitt eget fel: från en neutral, plan ubåt i 2 knop gick rodret till 24° dyk medan ubåten steg 2,3 m, och besättningen slutade i 4 knop för gott. Nu håller 1,5–2,5 knop djupet inom 0,2 m, och ett djupbyte i 2 knop lånar 4 knop en gång och går sedan tillbaka.
- **Stampslingan i hög fart:** förstärkningen från stampfel till djuproder växer med farten över 4 m/s, utöver skalningen med 1/U², högst två gånger (`maxPitchBoost`). Utan det låg ubåten några grader från stampbörvärdet, och 50 → 80 m tog 165 s i 12 knop och 384 s i 19; nu 82 och 83 s med under 0,4 m översläng.
- **Kurs:** PID med kortaste vägen runt 360°. Nära helt om (över 170°) behåller giren sitt håll när felet byter tecken, men en ny kurs börjar alltid en ny gir den kortaste vägen (förut avgjorde den förra girens översläng sidan, och ubåten gick upp till 190° åt andra hållet). Neddykt är rodret högst 25° upp till 5 m/s och däröver 25°·(5/u)² (`Conn.rudderLimit`, `CONN.fullRudderSpeed`), samma sidkraft vid alla farter: i en hård gir kränger tornet ubåten, och krängd för rodret och girrörelsen den mot djupet. 175° i 19 knop sänkte den 23 m, på 250 m in i skyddsnätets nödblåsning; nu 1,9 m, och giren tar 120 s.
- **Fart:** PI på varvtalet, med framkoppling från jämviktsvarvtalet (också back). Korrektionen får nå fullt varvtal, så att propellern bromsar vid stopp och vid byte mellan framåt och back. Varvtalet begränsas till axelns gränser inne i regulatorn, så integralen slutar växa där. Ett mål som inte går att nå, som Full fram (19 knop, strax över toppfarten), lämnar då inget kvar som stör nästa, lägre mål.
- **Back:** med vattnet bakifrån vänder ett roderutslag ubåten åt andra hållet, och en ubåt med fören nedåt stiger. Djup- och kursregulatorn vänder därför tecknet på sina utslag och på stampvinkelns börvärde, som begränsas till ±5°. Riktningen byts med hysteres när farten genom vattnet passerat ±0,2 m/s, och regulatorerna nollställs vid bytet, eftersom integralerna håller utslag för den gamla riktningen. Kursregulatorns förstärkning är dubbel akterut (`headingAsternGain`), eftersom Munk-momentet då gör ubåten instabil i gir. Neddykt går besättningen högst 3 knop back (`CONN.asternSubmerged`, skälet "back neddykt"): fortare orkar djuprodren inte hålla djupet. I ytläge är tornet torrt, och då finns inget som håller kursen akterut. Rodret sitter dessutom i den ände som går först, ungefär där ubåten vrider sig: skrovets sidkraft vid avdrift tar akterut 27–34 m akter om midskepps (Munk-momentet och fenorna i den ledande änden), och rodret sitter 27 m akterut. Ett litet roderutslag ger därför avdrift men nästan ingen gir. Uppmätt med fast roder i stiltje: 20° ger 0,03°/s i 2 knop back. I 4 knop och mer svänger ubåten i stället runt av sig själv när den väl har börjat (0,6°/s med rodret midskepps i 4 knop, 1,1°/s i full back), och fullt motroder stoppar inte svängen (0,35°/s kvar i 4 knop). En linjär modell av v, r och kursen (uppmätt ur simuleringen vid varje fart) har en snabb, stabil rörelse som rodret når, och en långsam (stabil under ~2,3 knop, instabil däröver med tidskonstanten 125 s vid 3 knop och 20 s vid 6,5) som det knappt når: fullt roder rår på en gir på högst 0,02–0,18°/s, och roderverkan på den byter tecken vid ~1,65 m/s (3,2 knop). Det är modellens svar och rimligt för ett slankt skrov med rodret först, så modellen är oförändrad och besättningen gör det som fungerar: **kursen hålls** med tillståndsåterkoppling ur den modellen (`Autopilot.asternRudder`, `asternSurface`): rodret = förstärkning · (v + 8–9 m · r, utjämnat över 4 s) + en svag kursterm, med polerna för den långsamma rörelsen vid 100–200 s. Under 1,65 m/s är avdriftens förstärkning −45 rad per m/s och kursens 1–8 rad/rad, däröver 13,5/(|u| − 1,63), högst 50, och kursens 0,0085 gånger den. Förut var kursens förstärkning 2 rad/rad, tio gånger för stor, och den drev själv upp avdriften tills rodret låg i botten och ubåten gick runt i en cirkel: från rak kurs i stiltje lämnade ubåten kursen med 30° inom 25 minuter i 3–5 knop. Nu håller Sakta, Halv och Full back kursen inom 1° i stiltje, och 2° fel rättas på några minuter. Runt 3 knop (2,4–3,8) rår rodret inte på den långsamma rörelsen. **En beordrad gir** på mer än 5° gör besättningen framåt (`Conn.asternKick`, skälet "fram för giren", en loggrad): fram 3 knop, gir till kursen, och när ubåten ligger stadigt på den (inom 3°, under 0,02°/s och 0,02 m/s avdrift) back igen i den beordrade farten. 30° tar ~2 min och 90° ~3,5 min tills ubåten backar igen, och den ligger sedan inom 3° från kursen. Har ubåten i stiltje vandrat 10° från kursen (farter runt 3 knop) rättas den på samma sätt. Land förut om fören avbryter giren (en loggrad), och besättningen försöker igen när ubåten har backat 250 m från platsen där den gav upp (`CONN.asternKickRoom`; dubbelt så långt varje gång land avbryter igen på samma kurs); förut gjordes ingen ny gir förrän kursen ändrades, och ubåten backade vidare med rodret dikt och kom runt med 0,03°/s. **Runt 3 knop** backar besättningen inte i den beordrade farten: mellan 2,4 och 3,5 knop backar den i den närmaste av de två (`Conn.asternBand`, skälet "för rodret", en loggrad; den beordrade farten står kvar). Bara i stiltje: i sjögång avgör vågorna, och höjd till 3,5 knop gick en beordrad 3 knop back förbi de 3 knop som giren akterut i sjögång håller (uppmätt i måttlig sjö med sjön akterifrån: 23–28° från kursen, mot 11° i beordrad fart). Uppmätt från rak kurs i stiltje: 2,4 och 3,5 knop håller inom 0,2° i 25 minuter (och 2° fel rättas på ~10 minuter), medan 2,8, 3,0 och 3,2 knop är 5–9° fel inom 10–20 minuter med rodret från sida till sida, och rätades upp med en gir framåt ungefär var 15:e minut. Andra förstärkningar gör bandet smalare (dubbel förstärkning på avdriften håller 2,8 knop) men stänger det inte: vid ~3,0 knop håller ingetdera tecknet på återkopplingen. I sjögång girar besättningen som förut i högst 3 knop back ("gir akterut", `Conn.asternTurn`), och i tvärsjö från måttlig sjögång räcker inte rodret: fören viker av tills aktern pekar mot sjön, och besättningen säger det.
- **Styrfart i sjögång** (`Conn.watchSteerage`, `CONN.steerTime`): i ytläge vrider vågorna ubåten med ett girmoment i medel och med avdriften de ger den (Munk-momentet av avdriftsvinkeln), och inget av dem växer med ubåtens fart, medan rodrets moment går med farten i kvadrat. Uppmätt efter rättelsen av vågornas kraft (se Tröghetskraften): i måttlig sjö (Hs 1,25 m) håller 3 knop en kurs tvärs sjön inom ~4° och 2 knop kommer inte runt 70° på fem minuter; i grov sjö (Hs 3 m) ligger 3 knop 27° fel med rodret dikt och 6 knop håller inom 4° (70° på ~70 s). Går ubåten framåt i ytläge i sjögång med rodret dikt i 30 s, mer än 15° från kursen och närmar sig den långsammare än 0,1°/s, går besättningen (om den sköter farten och ordern är över 1 knop och under 6) 6 knop tills ubåten har legat inom 3° från kursen i 20 s (skälet "styrfart", en loggrad; spelarens fartmål ändras inte). Ligger rodret sedan dikt igen på samma kurs och fart behåller den 6 knop tills kursen eller farten ändras; en ny kurs giras till i den farten. En gir tvärs måttlig sjö i 3 knop kan också hänga en halv minut, och görs då klar i 6 knop. Inte med land inom stoppsträckan för 6 knop. Sköter besättningen inte farten skrivs ett besked i loggen, högst varannan minut.
- **Djuprodren behöver fart:** när djupautopiloten har haft djuprodret i (nästan) fullt utslag (minst 85 % av 25°; djupintegralen stannar vid 90 %, så en ubåt som fastnat vilar där) i 30 s, mer än 1 m från målet och med en djupändring under 0,05 m/s (och inte medan huvudballasten fylls vid dykning från ytan, då det är luften som håller ubåten uppe), ökar besättningen farten till minst 4 knop (om den sköter farten) tills djupet har legat inom 0,5 m i 30 s eller spelaren beordrar en ny fart (en ny fartorder gäller i stället, så att Stopp efter Full fram blir full back). Orkar rodren inte heller därefter, på samma djupmål och fart, behåller besättningen 4 knop tills spelaren ändrar djup eller fart. Ett exempel är periskopdjup vid 3 knop med periskopet uppe, där mastens motstånd lyfter fören. Spelarens fartmål ändras inte. Djup- och stampintegralerna nollställs när farten ändras, och trimassistenten trimmar inte under fartökningen eller de första 120 s efter den, eftersom rodervinkeln då beror på farten och inte på trimmet. Om besättningen inte sköter farten skrivs ett besked i loggen, högst varannan minut. Stopps inbromsning (full back över 0,5 m/s) gäller inte under fartökningen.
- **Stigning från djupet** (src/control/ascent.ts): mot ett mål grundare än 35 m från djupare än 40 m kör besättningen minst 8 knop med högst 10° stampvinkel (~0,6 m/s stigning), planar ut på 35 m i 4 knop, svänger 60° och lyssnar i 60 s (stannar vid en kontakt med SE > 25 dB) och går upp sista biten i 6 knop. Huvudballasten blåses bara vid ytläge, på 15 m. Från 200 m till periskopdjup tar det ~11 min. En ny fart framåt under stigningen behåller lägena: den är ett golv under stigningen till 35 m och gäller när ubåten är uppe. Stopp, back och Full fram avbryter, och loggen säger "Stigningen avbruten." Med Stopp på 150 m svävar besättningen sedan upp till 13 m på ~18 min. Med back beordrad, eller utan ström till motorn (tomt batteri), startar ingen stigning; tar strömmen slut på vägen avbryts den, och besättningen svävar upp.
- **Blåsning:** en blåsning djupare än 20 m fullföljs till ytan (djuporder vägras). En grund blåsning stoppas och ventileras vid en djuporder.
- **Kompenseringspumpen:** 6 l/s vid ytan; ut gånger max(0,25, 1 − d/400), in gånger min(1,5, 1 + d/400) (APPROX, centrifugalpumpens flöde faller med uppfordringshöjden). Svävningen sänker sin önskade sjunkfart i samma proportion, så att pumpen hinner stoppa ubåten.
- **Sväva utan fart** (`src/control/hover.ts`): med fartmål högst 1 knop ökar besättningen inte farten. Den ändrar i stället djupet med kompenseringstanken. Utan fart bestäms den vertikala farten av skrovets motstånd tvärs strömmen. Uppmätt i modellen ger 500 kg övervikt ungefär 0,13 m/s och 700 kg 0,17 m/s, alltså tyngd ≈ 3,3·10^4 kg·s²/m² · w·|w| kring svävningens farter. Det stämmer med tvärströmsmotståndet för ett 60 m långt skrov med 6,2 m diameter (C_D 0,8). Regleringen har två loopar. Djupfelet delat med 120 s ger önskad vertikal fart nedåt (högst 0,12 m/s, ~7 m i minuten; djupare långsammare, eftersom pumpen tar ut tyngden mot havstrycket), och delat med 150 s uppåt (högst 0,2 m/s och 1000 kg lätt: på väg upp bromsar ubåten genom att pumpa in, vilket havstrycket hjälper, så 200 → 100 m tar ~13 minuter mot ~17 förut; samma tak nedåt sköt 13 → 60 m över med 15 m), och den önskade farten ger önskad tyngd (motståndet plus 6000 kg per m/s fartfel, plus integralen av fartfelet, 110 kg per m/s och sekund, de sista 3 m och bara när ubåten hänger still: medelvärdet av den vertikala farten över 20 s under 0,02 m/s). Skillnaden mot den uppmätta flytkraften pumpas in eller ut, högst 500 kg tung eller lätt (med 100 s och 700 kg sköt 13 → 30 m över med 7 m: pumpen hann inte ta tillbaka tyngden). Medan farten tas av håller djuprodret djupet där inbromsningen började. Under omslagsfarten flyttar djuprodrets lyftkraft hela ubåten, och ett fullt roder mot målet tog den först 7 m åt fel håll. Pumpen tar 6 l/s, så ubåten görs neutral medan den fortfarande rör sig, och den yttre loopen ber om mindre fart de sista metrarna. Vattnets skikt (tätare under språngskiktet, där en tung ubåt blir neutral efter ~10 m) och skrovets kompression (tyngre på djupet) behöver ingen egen modell, eftersom båda looparna arbetar på den uppmätta flytkraften och farten. Integralen tar hand om vertikala krafter som flytkraften inte visar, som vågornas sugeffekt. Utan integralen hängde ubåten 1,5–2,5 m ovanför målet, så tung som fartfelet bad om. Längre från målet än 3 m klingar integralen av (tidskonstant 60 s, `HOVER.biasDecay`): det en läcka lärt den höll annars ubåten 3,5 m ovanför målet för gott. **Sjögången:** är sugeffekten på djupmålet större än 200 kg (`HOVER.maxSuction`; måttlig och grov sjö på periskopdjup) kan besättningen inte stoppa. Den håller 4 knop (`CONN.seawaySpeed`, `Conn.seawayHeld`), och loggen säger det och från vilket djup det går. Gränsen var 1 t: vid Stopp i måttlig sjö steg ubåten då i flera av proven till 3,5 m eller sjönk till 19 m. På väg upp svävar ubåten med högst 500 kg lätt när målet är grundare än 20 m (`HOVER.maxLightShallow`, `HOVER.nearSurface`): Stopp vid 78 m på väg till 13 m gick förut upp till 5–7 m, nu som grundast 12 m. Djuprodret hålls i noll medan ubåten svävar. Stampvinkeln håller sig under 0,3°, så trimmet behöver inte ändras.
- **Dykning från ytan till stillastående:** ubåten är trimmad tung för dykning (kompenseringstanken 0,6 m³ över konstruktionsläget), vilket djuprodren tar hand om med fart. Utan fart sjönk den med ~600 kg övervikt, och svävningen tog över först på 8 m med ubåten redan på väg nedåt i 0,12 m/s. Pumpen behöver ~100 s för 600 l, så i Östersjön gick ubåten till 25 m innan den vände, och den var på periskopdjup först efter ~11 min. Nu sker två saker:
  - Sköter besättningen farten och fartmålet är under 6 knop, går maskinen 6 knop under dykningen (`Conn.onDive`, `CONN.diveSpeed`; samma fartökning som när djuprodren inte orkar, men där räcker 4 knop). När djupet har legat inom 0,5 m i 30 s går maskinen tillbaka till den beordrade farten. Med 4 knop tog de sista metrarna till periskopdjupet ~2 min i stiltje och ~4 min i grov sjö; med 6 knop är ubåten inom 0,5 m efter ~2,3 min i stiltje och ~3 min i grov sjö.
  - Ska ubåten stå still på djupet (fartmål högst 1 knop, eller propellern stoppad av spelaren) beräknar besättningen medan huvudballasten fylls hur tung ubåten blir på måldjupet: neddykt, med full huvudballast och med skrovets kompression och vattnets densitet där (`Simulation.heavinessAt`, en ren funktion). Det pumpas ut, utom 250 kg (`ASSIST.diveHeavy`), som får ubåten att sjunka ~0,09 m/s ned till 8 m där svävningen tar över (`TrimAssist.watchDive`, en gång per dykning). Från 2 m signifikant våghöjd pumpar besättningen inte ut de 250 kg på vägen ned utan behåller dem tills svävningen tar över (`TrimAssist.divingToStop`): trimmad neutral steg ubåten i grov sjö från 12,9 till 10,6 m när farten gick av, fortare än pumpen hann göra den tung. I stiltje sjönk den med övervikten 2 m förbi målet, så där trimmas den neutral som förut.
  
  I Östersjön är ubåten nu som djupast 13,7 m och inom 1 m från periskopdjupet efter 3,5–4 min. Står spelaren still med besättningen på trimmet säger djupstyraren inte att djuprodren inte orkar, eftersom ubåten då sjunker långsamt med avsikt.
- **Periskopdjup i sjögång** (`TrimAssist.compensateSea`, `Conn.watchSeaLift`): vågornas sugeffekt syns inte i flytkraften, och hur stor den är beror på kursen mot vågorna. I grov sjö och 4 knop låg ubåten därför i medel på 3,8 m i stället för 13 på de sämsta kurserna. Från 100 kg beräknad sugeffekt tar besättningen in vatten efter det som märks: det utjämnade djupfelet (30 s) och djuprodrets medelutslag, integrerade långsamt, högst 1,2 gånger den beräknade sugeffekten. Att lägga på hela den beräknade effekten gjorde ubåten för tung på de kurser där den höll djupet ändå. Ligger ubåten mer än 2 m för grunt går maskinen 8 knop (`CONN.seaLift`, `seaLiftSpeed`) tills djupet har varit rätt i 60 s, och loggen säger "Sjögången lyfter ubåten …"; sköter spelaren farten får den ett råd. Uppmätt i grov sjö och 4 knop: i medel 11,7–13,1 m på nio kurser, utan att bryta ytan. Test: `tests/long/seaway*.long.test.ts` (åtta kurser i grov sjö, fyra i måttlig).
- **Ytläge:** med tom huvudballast, djupmål grundare än 5 m och centrumlinjen grundare än 6 m flyter ubåten. Djupautopiloten håller då djuprodret i noll i stället för att försöka trycka ner ~200 t reservflytkraft.
- **Vakthavande officer** (`src/control/conn.ts`): ensam om att ge djuprodret, rodret och varvtalet sina kommandon, och väljer mellan lägena ovan. Utöver dem:
  - **Inbromsning utan back:** till ett lägre fartmål framåt glider ubåten ned i fart med propellern som lägst stilla (fartregulatorns undre gräns 0) medan den går mer än 0,5 m/s för fort. Från 12 till 4 knop på 60 m tar det runt en minut till under 9 knop. Stopp backar fortfarande för fullt, och med grunt förut (skyddsnätets varning) får propellern backa också vid ett lägre fartmål.
  - **Nära periskopdjup:** med periskopdjupet (5–16 m) som djupmål, de sista 25 m upp och med periskopet uppe, kör besättningen högst 6 knop (inte på Full fram). Grundare än 20 m, neddykt, får rodret högst 15° (regulatorns egen gräns, så integralen stannar där).
  - **Trim före djupbytet:** vid en djuporder från under 8 m, med fart, full huvudballast och besättningen på trimmet, räknas hur mycket tyngre ubåten blir på det nya djupet (`Simulation.heavinessChange`: skillnaden i hydrostatisk flytkraft med skrovets kompression och vattnets täthet, minus huvudballastens vatten med tätheten där). 80 % av det pumpas direkt (högst 2 000 l, inte under 150 kg). Från 40 till 90 m i Östersjön blir ubåten flera ton lättare under saltsprångskiktet: besättningen tar in vattnet medan den dyker i stället för att hänga över skiktet. Resten kompenseras som förut när djupet är stilla.
- **Gemensamt:** alla regulatorer har villkorlig integration (anti-windup) och en integrationszon. Förstärkningen för roder och djuproder skalas med 1/U², eftersom fenornas lyftkraft växer med U².

## Trimassistent och skyddsnät (besättningen, src/control)

Båda arbetar bara medan besättningen sköter trimmet respektive skyddsnätet (se `crew.ts` och README, Besättningen och du).

Assistenten ändrar inget i fysiken. Den ger samma order som spelaren kan ge, och pumparnas kapacitet begränsar den.

- **Kompensering:** när ubåten är helt nedsänkt under 8 m, huvudballasten är full och djupet har varit stilla i 15 s (vertikalfart under 0,15 m/s), filtreras flytkraftsöverskottet med tidskonstanten 10 s. Avviker det mer än 50 kg, pumpas skillnaden i portioner om högst 200 l, och 500 l när felet är över 1 000 kg (under saltsprångskiktet tog flera ton annars många minuter). Assistenten väntar 10 s efter varje pumpning. Kravet på stilla djup finns eftersom luftresten i huvudballasten och skrovet trycks ihop medan ubåten byter djup. En ubåt som hänger stilla ovanför sitt djupmål, för att den är för lätt för djuprodren, räknas som stilla. Det är just då den behöver vatten.
- **Låg fart:** under 1,9 m/s (~3,7 knop) och mer än 1 m från djupmålet siktar kompenseringen på 150 kg tung eller lätt per meter djupfel, högst 450 kg, i stället för neutral (`slowDepthBias`). Nära omslagsfarten flyttar djuprodret inte ubåten: i 3 knop på periskopdjup stod rodret 20° nedåt med −4° stamp medan ubåten låg kvar 3 m för grunt. Runt själva omslagsfarten, 1,25–1,65 m/s (tonat över 0,1 m/s i var ände), bär vikten djupet också inom 1 m (`fineDepthBias`): 150 kg per meter av djupfelet som det blir om 20 s med dagens vertikalfart, högst 75 kg, och kompenseringen går då till inom 15 kg i stället för 50. Förut låg en ubåt i 1,44–1,46 m/s som var 0,8 m från djupet kvar 0,7–1,0 m från det efter 15 minuter; nu är den inom 0,2 m efter drygt tre minuter, med ett tiotal pumporder. Djupet om 20 s och farten utjämnas över 20 s, och dödbandet växer med 40 kg per meter som hävningen flyttar det djupet från det utjämnade: läst rakt av i måttlig sjö svängde den önskade vikten med varje våg, och pumpen gick in och ut var 15:e sekund (38 order på tio minuter på 30 m i 1,45 m/s; nu 3).
- **Trim:** djuprodrets medelutslag över 20 s, medan djupautopiloten håller djupet (inom 1 m och med en vertikalfart under 0,05 m/s; medan djupet svänger följer rodret svängningen och inte trimmet), ger det stampmoment som rodret står för: ½ρU²·A·C_Lα·δ·|x_fena|. Halva den vattenmängd som ger samma moment flyttas mellan trimtankarna, högst 200 l per gång.
- **Ytläge och nödblåsning:** djupare än 20 m blåser besättningen huvudballasten för först (och spelarens Blås på båda grupperna likaså; djupstyraren tar då ytan som mål) och akter 0,075 s per meter djup senare (3–15 s). Med 15 s från 50 m i Östersjön var förtankarna tomma medan aktertankarna ännu var 84 % fulla, eftersom luften expanderar fort nära ytan, och fören reste sig 31–36°; nu 11°. Att stänga förens blåsning när fören stod högt hjälpte inte, för luften som redan är i tanken expanderar ändå. Blåstes båda samtidigt tömdes den akterliga fortare när fören väl dök (den låg då grundare), skrovets lyftkraft framför tyngdpunkten förstärkte det, och ubåten tippade fören ned 40–60° och steg aktern först. För först ger den stigning med fören upp (+10…+25°) som en verklig nödblåsning har, och ytläge efter ~1 min från 100 m i 4–19 knop. En egen order på huvudballasten eller Dyk avbryter den stegvisa blåsningen. Spelaren som sköter ballasten själv blåser som den vill.
- **Skyddsnät:** nödblåsning när ubåten tagit in mer än 15 m³ vatten (läckage), och under 255 m, eller om ubåten sjunker fortare än 2 m/s under 250 m. Djupbörvärdet begränsas till bottendjupet minus skrovradien minus 10 m, under ubåten och upp till 150 m i färdriktningen (akterut när ubåten backar). Når gränsen ytan medan ubåten är neddykt säger loggen det. Ligger ubåten sedan still under ytan med ytan som djupmål och full huvudballast (stoppad för land, där besättningen inte ökar farten för djuprodren), blåser besättningen huvudballasten efter 20 s, från högst 15 m (`Controller.watchStoppedBelow`); djupare svävar den först upp dit. Förut sjönk en ubåt som stoppats för land efter en dykning från 8 till 18 m med djupmålet 0 m. Sjunker ubåten förbi sitt djupmål (10 m, fortare än 0,1 m/s i 10 s) och land förut hindrar de 6 knop som annars bär den, blåser besättningen huvudballasten (`Conn.watchSinking`), när ubåten är mer än 1,5 t tung och går långsammare än 4 knop (en frisk ubåt på väg ned när djupmålet lyfts för landet blåses inte): med en läcka nådde den förut botten på 240 m innan nödblåsningen på 255 m kom. Under en sådan blåsning backar besättningen vidare för landet, fast maskinen annars står still i den snabba stigningen.
- **Drivning:** står ubåten nästan still (under 0,3 m/s genom vattnet) och driver mot grund, går besättningen fram eller back 2 knop i 60 s, men bara åt ett håll som är fritt: från änden som leder, längs mittlinjen och 8 m åt sidorna, med 40 m marginal (`clearDistance`). Varje sekund stoppar den när under 30 m är fritt. Är det grunt både för och akter blir det en varning, och den provar igen var 10:e s. I Kanjonen backade besättningen förut in i väggen den drev bort från. Djupet som går fri från grundet den driver mot blir djupgräns (`driftLimit`, i steg om 10 m, kvar 120 s), så att ubåten stiger undan medan den arbetar sig loss, och ingen fartökning startar under tiden. Stopp från back bromsar med maskinen fram tills farten är under 0,5 m/s: förut gled ubåten 60–100 m vidare akterut.
- **Land rätt förut i låg fart** (`TrimAssist.watchLandClose`, `landHolds`): i högst 5 knop i ytläge, back, och från stillastående på alla djup, ser besättningen efter land längs ubåtens bana inom stoppsträckan för farten den har, minst 3 knop (50 s · (u − 1 m/s) + 60 m: 87 m från stillastående, 113 m i 4 knop; uppmätt stopp från 4 knop 55 m, plus fören och marginal). Med land längre bort än så men inom 113 m går besättningen dit i högst 2 knop (`landSlows`) och stoppar på 87 m: med 113 m från stillastående kunde en ubåt tvärs i ett 200 m brett sund gå varken fram eller back. Är det land inom 87 m åt båda hållen hålls bara det håll som har mindre plats, om det andra har mer än 60 m, och inget håll i 120 s efter en grundstötning (annars låg en ubåt som strömmen satt på en klippa kvar för gott). Banan är kursen ubåten går, böjd med girhastigheten den har nu (minst 100 m radie); girar besättningen själv mot en beordrad kurs avtar giren mot den (exponentiellt, med dagens girhastighet som start) och banan är rak därefter. Den provas var 10:e m på mittlinjen och 7 och 14 m åt sidorna, mot botten som kölen inte går över med 3 m (och som är grundare än under ubåten). Finns land där slår besättningen Stopp, och från stillastående håller `Conn.runSpeed` farten på noll åt det hållet (`crewSpeed()` säger "land förut" eller "land akterut") och en fartorder dit vägras med en loggrad. Förut varnade besättningen bara ("grunt förut") och gick på grund i 4 knop där den från 8 knop stannade. Neddykt med mer än 1 m/s gäller den vanliga vakten nedan. Drivningsvakten ser nu från mitten, fören och aktern var 10:e m längs drivningen (förut en linje från mitten var 25:e m, som missade en klippa 20 m bort).
- **Land förut:** giren mot djupare vatten görs inte åt det håll där aktern svänger in mot grund inom 15 m från skrovet, och står ubåten still innan giren är klar läggs rodret midskepps: utan fart flyttar rodret bara aktern i sidled. Medan ubåten bromsar för land räknas bara grund inom stoppsträckan, och en djupgräns för grund längre fram ges tillbaka direkt (`wallStopping`): förut stod målet kvar vid ytan i 20 s och tornet kom upp ur vattnet.

## Manöverprov

Prov som ett varv gör dem, i djupt lugnt vatten utan ström (`tests/manoeuvres.ts`, `tests/long/manoeuvres.long.test.ts` och `crewManoeuvres.long.test.ts`). Testerna har breda gränser för vad en ubåt i den här storleken kan göra och kontrollerar dessutom att värdena är de uppmätta nedan (inom 5 %), så att varje ändring av fysiken eller besättningen syns. Mätvärdena är inga krav: flyttas de med avsikt skrivs de in här, i `physics.md` och i testerna.

**Svängprov**, 25° roder styrbord med fast propellervarv (4, 10 och 18 knop på 100 m, 6, 8 och 11 knop i ytläge). Längder i skrovlängder (60 m), fartförlusten i den stadiga cirkeln, krängningen inåt som störst och djupförlusten under de första 180° med besättningen vid djuprodren. Inom parentes värdet innan tornet räknades torrt i ytläge och girdämpningen för stillaliggande tonades bort med farten.

| Prov | Framåt vid 90° | Taktisk diameter | Stadig diameter | Fartförlust | 180° | Krängning | Djupförlust |
|---|---|---|---|---|---|---|---|
| 4 knop | 2,8 | 3,8 | 3,8 (6,4) | 17 % | 211 s (334) | 0,6° | 0,1 m |
| 10 knop | 2,9 | 3,6 | 3,6 (4,6) | 21 % | 84 s (103) | 4,7° | 1,9 m |
| 18 knop | 3,1 | 3,5 | 3,5 (4,2) | 24 % | 48 s (53) | 15,6° | 20,5 m |
| Ytläge 6 knop | 2,8 | 3,9 | 3,9 | 15 % | 142 s | 0,3° | |
| Ytläge 8 knop | 2,9 | 3,9 | 3,8 | 11 % | 105 s | 0,4° | |
| Ytläge 11 knop | 3,0 | 3,8 | 3,8 | 5 % | 74 s | 0,3° | |

**Stopp** (besättningens fulla back tills farten är under 0,1 m/s), på 100 m:

| Från | Sträcka | Tid |
|---|---|---|
| 4 knop | 55 m | 40 s |
| 8 knop | 147 m | 58 s |
| 12 knop | 256 m | 72 s |
| 19 knop | 461 m | 90 s |

**Besättningen girar 175°** på 100 m, och **byter djup från 50 till 80 m** (tiden tills djupet står inom 0,5 m). Inom parentes värdet innan rodret begränsades och stampslingan skärptes i hög fart:

| Fart | Girens djupförlust | Girens tid | Djupbytets tid | Översläng |
|---|---|---|---|---|
| 8 knop | 1,0 m | 112 s | 111 s | 0,3 m |
| 12 knop | 2,0 m (4,8) | 105 s (110) | 82 s (165) | 0,4 m (1,3) |
| 16 knop | 1,8 m (15,0) | 115 s (106) | 92 s (261) | 0,3 m (1,9) |
| 19 knop | 1,9 m (22,8) | 120 s (106) | 83 s (384) | 0,4 m (1,0) |

## Förenklingar och kända begränsningar

- **Hydrodynamiska koefficienter:** skrovkoefficienterna, rulldämpningen, fenornas lyftlutning och motorns data är uppskattningar (APPROX). De är inte kontrollerade mot publicerade tabeller.
- **Tankarna:** impulsflödet från in- och utströmmande vatten försummas. Tankarnas vatten är punktmassor; den fria ytan ger bara momentet från förskjutningen (se Hydrostatik).
- **Tryckluften** behandlas som isoterm. En verklig blåsning är närmare adiabatisk och kyler luften.
- **Ytläget och vågorna:**
  - Vågorna verkar hydrostatiskt (skiva för skiva), genom banhastigheten och genom Morisons tröghetskraft. Diffraktion modelleras inte, vågmotståndet är en anpassad kurva, och tröghetskraften räknar skrovet som slankt (skivor utan inbördes påverkan).
  - Strålningsdämpningen är en enkel linjär modell.
  - De hydrodynamiska koefficienterna minskas inte när ubåten går i ytläge.
- **Strömmen** är konstant i tiden och har samma riktning överallt. Den följer inte sunden och fjordens form.
- **Medsvängande massa** är konstant och diagonal och beror inte på djup eller närhet till ytan eller botten.
- **Batteriet** har ingen inre resistans, temperatur eller spänningskurva, och laddningen följer bara en enkel acceptanskurva. Dieslarnas bränsle tar inte slut.
- **Akustiken** är bredbandig och utan frekvenser, riktverkan, bottenstuds eller ytkanaler. Skikten ger en fast förlust i stället för strålgång.
- **Djuproder:** bara akterdjuproder. Ubåten har inga för- eller tornroder.
- **Kollision mellan ubåtar:** ingen impuls lämnas över mellan ubåtarna (var och en känner sin egen kraft mot den andra frusen), och tornet är en låda utan rundning.
- **Kollision med fartyg:** fartygen har ingen hiv, rullning eller stamp, och skrovet är ett prisma utan rundad botten. Ubåten skadar inte fartyget utom att ett litet fartyg kan sjunka.
- **Grundstötning:** kontaktmodellen är en straffmetod. Den är avsedd för att ubåten ska stanna och vila realistiskt, inte för att beräkna skador.
