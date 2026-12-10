import { describe, expect, it } from 'vitest';
import { SHORT_LINK_ALIASES, parseRoute } from './deepLink';

describe('parseRoute', () => {
  it('keeps the canonical ?view= routes', () => {
    expect(parseRoute('?view=home')).toEqual({ view: 'home' });
    expect(parseRoute('?view=vu')).toEqual({ view: 'vu' });
    expect(parseRoute('?view=zen&session=emergency-cooling')).toEqual({
      view: 'zen',
      session: 'emergency-cooling',
    });
    expect(parseRoute('?view=reset')).toEqual({ view: 'reset' });
    expect(parseRoute('?view=smorza')).toEqual({ view: 'smorza' });
    expect(parseRoute('?view=estimator')).toEqual({ view: 'estimator' });
    expect(parseRoute('?view=holdem')).toEqual({ view: 'holdem' });
    expect(parseRoute('')).toEqual({ view: 'home' });
  });

  it('resolves the printed QR short links (frozen)', () => {
    expect(parseRoute('?vu')).toEqual({ view: 'vu' });
    expect(parseRoute('?cool')).toEqual({ view: 'zen', session: 'emergency-cooling' });
    expect(parseRoute('?reset')).toEqual({ view: 'reset' });
    expect(parseRoute('?smorza')).toEqual({ view: 'smorza' });
    expect(parseRoute('?time')).toEqual({ view: 'estimator' });
    expect(Object.keys(SHORT_LINK_ALIASES).sort()).toEqual(['cool', 'reset', 'smorza', 'time', 'vu']);
  });

  it('tolerates case, values and extra params on short links', () => {
    expect(parseRoute('?COOL')).toEqual({ view: 'zen', session: 'emergency-cooling' });
    expect(parseRoute('?time=')).toEqual({ view: 'estimator' });
    expect(parseRoute('?fbclid=abc&smorza')).toEqual({ view: 'smorza' });
  });

  it('gives ?view= precedence and ignores unknown keys', () => {
    expect(parseRoute('?cool&view=vu')).toEqual({ view: 'vu' });
    expect(parseRoute('?unknown')).toEqual({ view: 'home' });
    expect(parseRoute('?constructor')).toEqual({ view: 'home' });
    expect(parseRoute('?__proto__')).toEqual({ view: 'home' });
  });

  it('does not share the alias objects with callers', () => {
    const route = parseRoute('?vu');
    route.view = 'home';
    expect(parseRoute('?vu')).toEqual({ view: 'vu' });
  });
});
