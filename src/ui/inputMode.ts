import { shown, tr } from '../i18n/lang';
import { SUBMARINE } from '../sim/config/submarine';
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
      // The room, and in the control room the station there.
      const space = views?.roomId() ?? 'control';
      const room = (space === 'pumps' ? tr`Pumprum` : shown(SUBMARINE.compartments.find((c) => c.id === space)!.name)).toUpperCase();
      const where = views && space === 'control' ? ` · ${shown(views.stationName())}` : '';
      mount(
        el,
        touch
          ? html`${room}${where}<small>${tr`dra för att titta · tryck på durken för att gå dit · Plats = nästa · tryck på en skärm`}</small>`
          : html`${room}${where}<small>${tr`↑/↓ går · ←/→ byter plats · dra för att titta · klicka på durken eller en skärm · Z glasskrov · Shift+←/→ styr · Esc = yttre vy`}</small>`,
      );
      return;
    }
    if (view === 'cutaway') {
      const title = views?.cutPlan === 'clear' ? tr`GLAS` : tr`SNITT`;
      mount(
        el,
        touch
          ? html`${title}<small>${tr`tryck på ett rum · dra · nyp`}</small>`
          : html`${title}<small>${tr`klicka på ett rum · dra för att vrida · hjul eller +/− zoomar · Z byter snitt · C eller Esc = yttre vy`}</small>`,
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
