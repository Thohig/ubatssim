/**
 * Start-up. The game is in src/game: sessions (session.ts), states
 * (flow.ts), the fixed-step loop (loop.ts) and the browser wiring (app.ts).
 * `?delad` is the shared screen instead (screenApp.ts).
 */
import { startApp } from './game/app';
import { EN } from './i18n/en';
import { getLang, resolveLang, setCatalogue, setLang } from './i18n/lang';
import { loadSettings } from './ui/settings';
import { startScreen } from './game/screenApp';
import { isScreenPage } from './game/screenLinks';

// The language before anything is drawn: the setting, or the browser's (English unless it is set to Swedish).
setCatalogue(EN);
setLang(resolveLang(loadSettings().language, navigator.languages ?? [navigator.language]));
document.documentElement.lang = getLang();

if (isScreenPage(location.search)) startScreen();
else startApp();
