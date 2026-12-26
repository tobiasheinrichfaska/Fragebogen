// „Teilen“ (src/io/files.ts) with a stand-in for the browser's share sheet; in the app:
// tests/e2e/share.spec.ts. Fictitious data only.
import { canShareLink, shareFile, shareLink, type OutFile } from '../../src/io/files';

const file: OutFile = {
  name: 'beispiel.pdf',
  content: 'Beispiel',
  mime: 'application/pdf',
  delivery: { download: false, share: true, save: true },
};

/** Counts the downloads and answers each call of the share sheet with `share`. */
function browser(share: () => Promise<void>): { downloads: () => number } {
  let downloads = 0;
  const link = { click: () => (downloads += 1), remove: () => undefined };
  vi.stubGlobal('navigator', { share });
  vi.stubGlobal('document', { createElement: () => link, body: { append: () => undefined } });
  return { downloads: () => downloads };
}

describe('shareFile', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Audit 2026-12-25: the second of two quick taps is refused with InvalidStateError while the share
  // sheet is open; the PDF was downloaded and the app said that sharing had failed.
  it('leaves a second „Teilen“ without effect while the share sheet is open', async () => {
    let finish: () => void = () => undefined;
    let calls = 0;
    const { downloads } = browser(() => {
      calls += 1;
      return calls === 1
        ? new Promise<void>((resolve) => (finish = resolve))
        : Promise.reject(new DOMException('already sharing', 'InvalidStateError'));
    });
    const first = shareFile(file);
    expect(await shareFile(file)).toBe('cancelled');
    finish();
    expect(await first).toBe('shared');
    expect(downloads()).toBe(0);
  });

  it('downloads a file that could not be shared, and shares again afterwards', async () => {
    const outcomes = ['NotAllowedError', 'InvalidStateError', 'AbortError'];
    const { downloads } = browser(() =>
      Promise.reject(new DOMException('no', outcomes.shift() ?? 'none left')),
    );
    expect(await shareFile(file)).toBe('downloaded');
    // Refused although this app shares nothing: said and downloaded like any other failure.
    expect(await shareFile(file)).toBe('downloaded');
    expect(await shareFile(file)).toBe('cancelled');
    expect(downloads()).toBe(2);
  });
});

// Tobias 2026-12-26: a link goes to the share sheet too.
describe('shareLink', () => {
  const URL = 'https://fragebogen.example.org/#weitergabe=3&daten=x';
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('says what became of it: shared, set aside or failed', async () => {
    const answers = [undefined, 'AbortError', 'NotAllowedError'];
    const { downloads } = browser(() => {
      const name = answers.shift();
      return name === undefined ? Promise.resolve() : Promise.reject(new DOMException('no', name));
    });
    expect(await shareLink(URL, 'Beispiel')).toBe('shared');
    expect(await shareLink(URL, 'Beispiel')).toBe('cancelled');
    expect(await shareLink(URL, 'Beispiel')).toBe('failed');
    expect(downloads()).toBe(0);
  });

  it('is offered only where the browser takes a link', () => {
    vi.stubGlobal('navigator', {});
    expect(canShareLink(URL)).toBe(false);
    const share = () => Promise.resolve();
    vi.stubGlobal('navigator', { share });
    expect(canShareLink(URL)).toBe(true);
    vi.stubGlobal('navigator', { share, canShare: () => false });
    expect(canShareLink(URL)).toBe(false);
  });
});
