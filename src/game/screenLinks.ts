/**
 * The shared screen's addresses: the screen itself (`?delad`) and the phones' (`?skarm=K7QMH4`), which the screen
 * shows as a QR code. `?server=` comes along, so that a screen against a local server sends its phones there too
 * (`serverUrl` lets it point only at this machine). Pure, for the tests.
 */
import { parseCode } from '../net/protocol';

/** The screen's page: `?delad`. */
export const SCREEN_PARAM = 'delad';
/** A phone's page with the screen's code: `?skarm=K7QMH4`. */
export const PHONE_PARAM = 'skarm';

interface Where {
  origin: string;
  pathname: string;
  search: string;
}

const withServer = (params: URLSearchParams, search: string) => {
  const server = new URLSearchParams(search).get('server');
  if (server) params.set('server', server);
  return params;
};

/** The shared screen's address from the page at `where`. */
export function screenUrl(where: Where): string {
  const p = withServer(new URLSearchParams(), where.search);
  const rest = p.toString();
  return `${where.origin}${where.pathname}?${SCREEN_PARAM}${rest ? `&${rest}` : ''}`;
}

/** A phone's address for the code, from the screen at `where`. */
export function phoneUrl(code: string, where: Where): string {
  const p = withServer(new URLSearchParams({ [PHONE_PARAM]: code }), where.search);
  return `${where.origin}${where.pathname}?${p.toString()}`;
}

/** The start page from the screen. */
export function startUrl(where: Where): string {
  const rest = withServer(new URLSearchParams(), where.search).toString();
  return `${where.origin}${where.pathname}${rest ? `?${rest}` : ''}`;
}

/** Is this page the shared screen? */
export function isScreenPage(search: string): boolean {
  return new URLSearchParams(search).has(SCREEN_PARAM);
}

/** The screen's code a phone came with, or null. */
export function phoneCode(search: string): string | null {
  return parseCode(new URLSearchParams(search).get(PHONE_PARAM));
}
