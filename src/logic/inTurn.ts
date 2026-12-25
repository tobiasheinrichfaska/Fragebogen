/**
 * Runs tasks one after the other in the order they were given; a failed one does not stop the next.
 * For work whose result builds on the one before (photos of a print-out add up their QR codes).
 */
export function inTurn(): <T>(task: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve();
  return (task) => {
    const run = last.then(task);
    last = run.catch(() => undefined);
    return run;
  };
}
