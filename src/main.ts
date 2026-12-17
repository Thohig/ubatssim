/**
 * Start-up. The game is in src/game: sessions (session.ts), states
 * (flow.ts), the fixed-step loop (loop.ts) and the browser wiring (app.ts).
 * `?delad` is the shared screen instead (screenApp.ts).
 */
import { startApp } from './game/app';
import { startScreen } from './game/screenApp';
import { isScreenPage } from './game/screenLinks';

if (isScreenPage(location.search)) startScreen();
else startApp();
