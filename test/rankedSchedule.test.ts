import { describe, expect, it } from 'vitest';
import { parseRankedPage, validateRankedSlots } from '../src/shared/rankedSchedule';

const start = 1_800_000_000;
const now = start * 1000;
const hour = 3_600_000;
const heading = '<h1 class="title">Battle royale ranked map rotation</h1>';

function slot(name: string, from: number, to: number): string {
  return `<h3 class="map">${name}</h3>
    <p>From <span data-tz="${start + from * 3600}">12:00</span>
    to <span class="time" data-tz='${start + to * 3600}'>12:30</span></p>`;
}

const page = heading +
  slot('World&#039;s&nbsp;Edge', 0, 4) +
  slot('Preview', 4, 9).replaceAll('h3', 'h4') +
  slot('King&rsquo;s Canyon', 4, 9) +
  slot('E District', 9, 14) +
  slot('Storm_Point', 14, 19) +
  slot('Worlds Edge', 19, 25) +
  slot('Fire &amp; Ice 2', 25, 30);

describe('ranked page', () => {
  it('keeps every full slot and ignores previews, comments, scripts and displayed clocks', () => {
    const decoy = slot('Decoy', 0, 3);
    const html = `<h1>Logo</h1><main><!--${decoy}--><script>"${decoy}"</script>${page}</main>`;
    const slots = parseRankedPage(html, now + 4 * hour);
    expect(slots.map((entry) => entry.map)).toEqual([
      "World's Edge", 'Kings Canyon', 'E-District', 'Storm Point', "World's Edge", 'Fire & Ice 2'
    ]);
    expect(slots[1]).toEqual({ map: 'Kings Canyon', startMs: now + 4 * hour, endMs: now + 9 * hour });
  });

  it('requires a ranked mode heading and rejects partial coverage', () => {
    expect(() => parseRankedPage(page.replace('ranked', 'unranked'), now)).toThrow();
    expect(() => parseRankedPage(page.replace(heading, ''), now)).toThrow();
    expect(() => parseRankedPage(heading + slot('Olympus', 0, 48), now)).toThrow();
    expect(() => parseRankedPage(page, now + 7 * hour)).toThrow();
  });

  it('requires exactly two absolute second timestamps in the adjacent paragraph', () => {
    expect(() => parseRankedPage(page.replace('data-tz=', 'data-time='), now)).toThrow();
    expect(() => parseRankedPage(page.replace(String(start), String(now)), now)).toThrow();
    expect(() => parseRankedPage(page.replace('<p>', '<hr><p>'), now)).toThrow();
    expect(() => parseRankedPage(page.replace('<p>', '<p><span data-tz="bad"></span>'), now)).toThrow();
    expect(() => parseRankedPage(page + '<h3>Truncated</h3>', now)).toThrow();
  });
});

describe('ranked cache', () => {
  const first = { map: 'Olympus', startMs: now, endMs: now + hour };
  const next = { map: 'Broken Moon', startMs: first.endMs, endMs: now + 2 * hour };

  it('allows a lone valid slot until its exclusive end', () => {
    expect(validateRankedSlots([first], first.endMs - 1)).toEqual([first]);
    expect(() => validateRankedSlots([first], first.endMs)).toThrow();
    expect(() => validateRankedSlots([next], now)).toThrow();
  });

  it('rejects invalid fields, unsafe names, gaps and overlaps', () => {
    for (const invalid of [
      null, [], [null], [{}], [{ ...first, map: '  ' }], [{ ...first, map: '<b>Map</b>' }],
      [{ ...first, startMs: String(now) }], [{ ...first, endMs: Infinity }],
      [first, { ...next, endMs: next.startMs }], [first, { ...next, startMs: first.endMs + 1000 }],
      [first, { ...next, startMs: first.endMs - 1000 }], [next, first]
    ]) {
      expect(() => validateRankedSlots(invalid, now)).toThrow();
    }
  });
});
