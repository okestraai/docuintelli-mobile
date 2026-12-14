import { parseCaptureResult, takeCaptureResult } from '../../modules/screen-capture';

jest.mock('expo', () => ({ requireOptionalNativeModule: () => null }));

describe('screen capture result', () => {
  it('keeps pages with text and the count of blocked screens', () => {
    const result = parseCaptureResult(JSON.stringify({ pages: ['Terms\nClause one.', '  ', 'Clause two.'], blocked: 1, at: 5 }));
    expect(result).toEqual({ pages: ['Terms\nClause one.', 'Clause two.'], blocked: 1, at: 5 });
  });

  it('treats a session with nothing captured as no result', () => {
    expect(parseCaptureResult(JSON.stringify({ pages: [], blocked: 0, at: 5 }))).toBeNull();
  });

  it('keeps a session where every screen was blocked, so the app can say why', () => {
    expect(parseCaptureResult(JSON.stringify({ pages: [], blocked: 2 }))?.blocked).toBe(2);
  });

  it('ignores unreadable results', () => {
    expect(parseCaptureResult('{not json')).toBeNull();
    expect(parseCaptureResult(null)).toBeNull();
  });

  it('does nothing in a build without the native module', () => {
    expect(takeCaptureResult()).toBeNull();
  });
});
