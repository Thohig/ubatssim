// The shared screen's small parts: the addresses, the QR code's structure (its content was read back with the
// operating system's own QR reader when the encoder was written), the view from the phone and back, and the half's line.
import { describe, expect, it } from 'vitest';
import { demoSession } from '../src/game/session';
import { isScreenPage, phoneCode, phoneUrl, screenUrl, startUrl } from '../src/game/screenLinks';
import { followView, hudLine, viewInfo } from '../src/game/wiring';
import { parseView } from '../src/net/protocol';
import { qrMatrix } from '../src/ui/qr';
import { ViewState } from '../src/ui/views';

const HERE = { origin: 'https://thohig.github.io', pathname: '/ubatssim/', search: '' };
const LOCAL = { origin: 'http://localhost:4173', pathname: '/ubatssim/', search: '?server=ws%3A%2F%2F127.0.0.1%3A18801%2Fubatssim' };

describe('the shared screen’s addresses', () => {
  it('goes to the screen, sends the phones there with the code, and keeps the server', () => {
    expect(screenUrl(HERE)).toBe('https://thohig.github.io/ubatssim/?delad');
    expect(phoneUrl('K7QMH4', HERE)).toBe('https://thohig.github.io/ubatssim/?skarm=K7QMH4');
    expect(startUrl(HERE)).toBe('https://thohig.github.io/ubatssim/');
    expect(phoneUrl('K7QMH4', LOCAL)).toContain('server=ws%3A%2F%2F127.0.0.1%3A18801%2Fubatssim');
    expect(screenUrl(LOCAL)).toMatch(/\?delad&server=/);
    expect(isScreenPage('?delad')).toBe(true);
    expect(isScreenPage('?skarm=K7QMH4')).toBe(false);
    expect(phoneCode('?skarm=k7qmh4')).toBe('K7QMH4');
    expect(phoneCode('?skarm=<script>')).toBeNull();
    expect(phoneCode('')).toBeNull();
  });
});

describe('the QR code', () => {
  it('has the size of its version and the three finder patterns', () => {
    const m = qrMatrix('https://thohig.github.io/ubatssim/?skarm=K7QMH4');
    // 46 bytes at level M: version 4, 33 modules.
    expect(m.length).toBe(33);
    expect(m.every((r) => r.length === 33)).toBe(true);
    const finder = (x0: number, y0: number) => {
      for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
        const d = Math.max(Math.abs(x - 3), Math.abs(y - 3));
        expect(m[y0 + y]![x0 + x], `${x0 + x},${y0 + y}`).toBe(d !== 2);
      }
    };
    finder(0, 0);
    finder(26, 0);
    finder(0, 26);
    // The timing patterns.
    for (let i = 8; i < 25; i++) {
      expect(m[6]![i]).toBe(i % 2 === 0);
      expect(m[i]![6]).toBe(i % 2 === 0);
    }
    expect(qrMatrix('A').length).toBe(21);
    expect(() => qrMatrix('x'.repeat(300))).toThrow();
  });
});

describe('the view between the phone and the screen', () => {
  it('goes over as the protocol checks it, and the screen follows it smoothly the short way round', () => {
    const phone = new ViewState();
    phone.set('periscope');
    phone.periscopeBearing = 3.1;
    phone.zoom = 1;
    const info = viewInfo(phone);
    expect(parseView(JSON.parse(JSON.stringify(info)))).toEqual(info);
    const screen = new ViewState();
    screen.periscopeBearing = -3.1;
    followView(screen, info, 0.02);
    expect(screen.mode).toBe('periscope');
    expect(screen.zoom).toBe(1);
    // From −3,1 to 3,1 rad the short way is through ±π, not through 0.
    expect(Math.abs(screen.periscopeBearing)).toBeGreaterThan(3.1);
    for (let i = 0; i < 50; i++) followView(screen, info, 0.02);
    expect(screen.periscopeBearing).toBeCloseTo(3.1, 3);
  });

  it('gives a half its line: name, depth, course and speed', () => {
    const s = demoSession();
    expect(hudLine('U Sälen', s)).toMatch(/^U Sälen · \d+ m · \d{3}° · \d+,\d kn$/);
  });
});
