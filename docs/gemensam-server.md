# Den gemensamma servern

Ubåtssims värld körs på samma server som Midsommarnattens tjuv, Kille och Ormtornet. Servern beskrivs
i serverns eget repo, **`thohig-server-hetzner`** (privat), i `docs/gemensam-server.md`: där står
`cloud-init.yaml`, hela Caddyfile, portlistan och de gemensamma reglerna.

**Gränsen:** serverrepot äger Ubuntu-grunden, Node, Caddy med alla vägar, `ufw`, portlistan och
trafikvakten för hela servern. Ubåtssim äger bara sin tjänst, sina skript och sin kod:
`deploy/ubatssim.service`, `deploy/ubatssim-byt.service`, `deploy/ubatssim-byt.timer`,
`deploy/ubatssim-deploy`, `deploy/ubatssim-byt`, `deploy/installera.sh` och `server/`.

| | |
|---|---|
| Tjänst i systemd | `ubatssim` |
| Lyssnar på | 127.0.0.1:8801 |
| Väg genom Caddy | `/ubatssim*` |
| Hälsa | `/ubatssim/halsa`: `{"ok":true,"rum":<spelarnas ubåtar>,"anslutningar":<n>}`, utan `Origin` |
| Minnesgräns | 256 MB (`MemoryMax`); uppmätt ~80 MB med fyra ubåtar |
| Processorgräns | 100 % (`CPUQuota`); en minut med fyra ubåtar tar 3,3 s processortid |
| Sparar på disk | Inget. Världen finns bara i minnet. |
| Överlever en omstart | Nej, världen börjar om. |
| Om servern ligger nere | Startsidan och demon fungerar; Till sjöss säger att servern inte svarar. |

- **Tjänsten följer de gemensamma reglerna:** bara `Origin` `https://thohig.github.io`, gränser per
  IP-adress (IPv6 per /64), `X-Forwarded-For` bara från 127.0.0.1, slumpade namn, ingen fritext,
  adresserna bara i minnet, `DynamicUser`, systemds skydd, en minnesgräns, en processorgräns och
  `IPAccounting=yes` för trafikvakten.
- **Caddy rörs aldrig härifrån.** Vägen `/ubatssim*` och porten 8801 läggs in i serverrepot, och
  Caddy laddas om därifrån när ingen spelar.
- **Bygget:** `npm run server:build` gör `dist-server/main.mjs`, en fil med `ws` och simuleringen
  i, för Node 22 utan `node_modules`.
- **Utläggningen:** jobbet `server` i `.github/workflows/deploy.yml` skickar filen över SSH till
  användaren `ubatssim-deploy`, vars nyckel bara får köra `ubatssim-deploy`. Den kontrollerar filen
  och lägger den som nästa version. **Servern byts bara när ingen spelar** (hälsan visar `"rum":0`, eller tjänsten svarar inte alls;
  botarna räknas inte, en tappad spelares ubåt som väntar gör det): `ubatssim-byt` försöker direkt
  och sedan varje minut (`ubatssim-byt.timer`). Svarar den nya versionen inte inom 15 s läggs den
  förra tillbaka. Läget står i `/opt/ubatssim/lage`. Ändras protokollet säger en sida med en annan
  version det när den ansluter, tills servern har bytts.
- **Botar:** `Environment=UBATSSIM_BOTS=` i `deploy/ubatssim.service` (0–3; tjänsten har 3).
- **Inställningar** ur miljön (`server/main.ts`): `UBATSSIM_PORT`, `UBATSSIM_HOST`, `UBATSSIM_PATH`,
  `UBATSSIM_ORIGINS`, `UBATSSIM_AREA` (`westCoast`), `UBATSSIM_SEA` (`moderate`) och `UBATSSIM_BOTS`; bara för
  e2e-testerna `UBATSSIM_MAX_PLAYERS`, `UBATSSIM_BOATS_PER_IP` och `UBATSSIM_RECONNECT_S`.
- **Installeras** när grunden från serverrepot finns, med
  `sh deploy/installera.sh "<publik nyckel>"` som root. Skriptet rör inte Caddy, `ufw` eller de
  andra spelen.
- **Hemligheterna** i GitHub Actions: `UBATSSIM_SERVER` (adressen i sidan, `wss://<namn>/ubatssim`),
  `UBATSSIM_SSH_HOST`, `UBATSSIM_SSH_KEY` och `UBATSSIM_SSH_KNOWN_HOSTS`. Ingen av dem står i repot.
