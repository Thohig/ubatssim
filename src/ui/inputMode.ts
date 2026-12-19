import { shown, tr } from '../i18n/lang';
import { html, mount } from './dom';
import type { ViewState } from './views';

/** The line at the top left saying what the keys (or fingers) do in the present view. */
export function bindModeIndicator(el: HTMLElement, touch = false, views?: ViewState): void {
  const render = () => {
    const view = views?.mode ?? 'external';
    el.className = `mode steer${view !== 'external' ? ` ${view}` : ''}`;
    if (view === 'periscope') {
      mount(
        el,
        touch
          ? html`${tr`PERISKOP`}<small>${tr`dra för att vrida · Vy = byt`}</small>`
          : html`${tr`PERISKOP`}<small>${tr`←/→ vrider · Z förstoring · Shift+←/→ styr · Esc = yttre vy`}</small>`,
      );
      return;
    }
    if (view === 'control') {
      const where = shown(views?.stationName() ?? '');
      mount(
        el,
        touch
          ? html`${tr`MANÖVERRUM`} · ${where}<small>${tr`dra för att titta · tryck på durken för att gå dit · Plats = nästa · tryck på en skärm`}</small>`
          : html`${tr`MANÖVERRUM`} · ${where}<small>${tr`↑/↓ går · ←/→ byter plats · dra för att titta · klicka på durken eller en skärm · Shift+←/→ styr · Esc = yttre vy`}</small>`,
      );
      return;
    }
    if (view === 'cutaway') {
      mount(
        el,
        touch
          ? html`${tr`SNITT`}<small>${tr`tryck på ett rum · dra · nyp`}</small>`
          : html`${tr`SNITT`}<small>${tr`klicka på ett rum · dra för att vrida · hjul eller +/− zoomar · Z ovan/sida · C eller Esc = yttre vy`}</small>`,
      );
      return;
    }
    if (view === 'bridge') {
      mount(el, touch ? html`${tr`BRYGGAN`}<small>${tr`dra för att titta runt`}</small>` : html`${tr`BRYGGAN`}<small>${tr`dra för att titta runt · V byter vy · Esc = yttre vy`}</small>`);
      return;
    }
    mount(el, touch ? html`${tr`STYRNING`}<small>${tr`tryck på loggen = historik`}</small>` : html`${tr`STYRNING`}<small>${tr`pilar styr · V byter vy · Esc = paus`}</small>`);
  };
  render();
  views?.onChange(render);
}
