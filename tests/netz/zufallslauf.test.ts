// The random walks (zufallslaeufe.ts) of every form but the Personalfragebogen, whose walks run next
// to these in zufallslaufPersonal.test.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isLarge, randomWalks } from './zufallslaeufe';

it('leaves the Personalfragebogen to the other file', () => {
  expect(readFileSync(join(__dirname, 'zufallslaufPersonal.test.ts'), 'utf8')).toContain(
    '\nrandomWalks(isLarge);\n',
  );
});

randomWalks((form) => !isLarge(form));
