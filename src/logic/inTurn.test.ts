import { inTurn } from './inTurn';

describe('inTurn', () => {
  it('starts a task only when the one before is done, however long it took', async () => {
    const run = inTurn();
    const log: string[] = [];
    let finishFirst = () => {};
    const first = run(async () => {
      log.push('first starts');
      await new Promise<void>((resolve) => (finishFirst = resolve));
      log.push('first ends');
      return 1;
    });
    const second = run(() => {
      log.push('second starts');
      return Promise.resolve(2);
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(log).toEqual(['first starts']);
    finishFirst();
    expect(await Promise.all([first, second])).toEqual([1, 2]);
    expect(log).toEqual(['first starts', 'first ends', 'second starts']);
  });

  it('goes on after a failure, which its own caller still gets', async () => {
    const run = inTurn();
    const failed = run(() => Promise.reject(new Error('kaputt')));
    const next = run(() => Promise.resolve('weiter'));
    await expect(failed).rejects.toThrow('kaputt');
    expect(await next).toBe('weiter');
  });
});
