#!/bin/sh
# Ställer in servern för Ubåtssims värld. Körs en gång som root, och går att köra igen:
#
#   sh installera.sh "<publik nyckel för utläggningen>"
#
# Filerna ubatssim.service, ubatssim-byt.service, ubatssim-byt.timer, ubatssim-deploy och
# ubatssim-byt ska ligga i samma mapp som skriptet. Servern ska redan vara uppsatt med
# cloud-init.yaml från serverrepot (thohig-server-hetzner), där Caddy skickar /ubatssim* till
# 127.0.0.1:8801. Skriptet rör inte Caddy, ufw eller de andra spelen. Själva tjänsten (main.mjs)
# kommer med första utläggningen från GitHub Actions. docs/gemensam-server.md.
set -eu
cd "$(dirname "$0")"

KEY="${1:-}"
case "$KEY" in
  ssh-ed25519\ *) ;;
  *) echo "Ange den publika nyckeln (ssh-ed25519 …) som första argument." >&2; exit 1 ;;
esac
[ "$(id -u)" -eq 0 ] || { echo "Kör som root." >&2; exit 1; }
command -v node > /dev/null || { echo "Node saknas." >&2; exit 1; }
command -v curl > /dev/null || { echo "curl saknas." >&2; exit 1; }
for f in ubatssim.service ubatssim-byt.service ubatssim-byt.timer ubatssim-deploy ubatssim-byt; do
  [ -f "$f" ] || { echo "$f saknas bredvid skriptet." >&2; exit 1; }
done
sh -n ubatssim-deploy
sh -n ubatssim-byt

# 1. Användaren som lägger ut. Får bara köra ubatssim-deploy och starta bytet.
if ! id ubatssim-deploy > /dev/null 2>&1; then
  useradd --system --create-home --shell /bin/sh ubatssim-deploy
fi
passwd -l ubatssim-deploy > /dev/null
install -d -m 700 -o ubatssim-deploy -g ubatssim-deploy /home/ubatssim-deploy/.ssh
printf 'restrict,command="/usr/local/bin/ubatssim-deploy" %s\n' "$KEY" > /home/ubatssim-deploy/.ssh/authorized_keys
chown ubatssim-deploy:ubatssim-deploy /home/ubatssim-deploy/.ssh/authorized_keys
chmod 600 /home/ubatssim-deploy/.ssh/authorized_keys

install -m 755 ubatssim-deploy /usr/local/bin/ubatssim-deploy
install -m 755 ubatssim-byt /usr/local/bin/ubatssim-byt
install -d -m 755 -o ubatssim-deploy -g ubatssim-deploy /opt/ubatssim

SUDOERS=/etc/sudoers.d/ubatssim-deploy
printf 'ubatssim-deploy ALL=(root) NOPASSWD: /usr/bin/systemctl start ubatssim-byt.service\n' > "$SUDOERS.tmp"
chmod 440 "$SUDOERS.tmp"
visudo -cf "$SUDOERS.tmp" > /dev/null
mv "$SUDOERS.tmp" "$SUDOERS"

# 2. Tjänsten (startar först när main.mjs finns) och bytet varje minut.
install -m 644 ubatssim.service /etc/systemd/system/ubatssim.service
install -m 644 ubatssim-byt.service /etc/systemd/system/ubatssim-byt.service
install -m 644 ubatssim-byt.timer /etc/systemd/system/ubatssim-byt.timer
systemctl daemon-reload
systemctl enable ubatssim > /dev/null
systemctl enable --now ubatssim-byt.timer > /dev/null

# 3. Caddy hör till serverrepot och har vägen /ubatssim*. Kontrollera bara att den finns.
if curl -fsS -m 3 "${CADDY_ADMIN:-http://127.0.0.1:2019}/config/" 2> /dev/null | grep -q '127.0.0.1:8801'; then
  echo "Caddy skickar /ubatssim till tjänsten."
else
  echo "Obs: Caddy skickar inte /ubatssim till 127.0.0.1:8801. Lägg ut Caddyfile från serverrepot" >&2
  echo "(caddy/installera.sh där); det här skriptet rör inte Caddy." >&2
fi

echo "Klart. Tjänsten startar vid första utläggningen."
