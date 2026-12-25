// Safety net (2026-12-25, owner: „Fehler sollen ausgemerzt sein … dürfen aber nie untergehen“):
// random but seeded walks through the device session for every form and draft — answering, clearing,
// skipping, going back, changing from the summary, signing, taking back, new versions, dropping a
// draft, files, links, the browser memory, answers from another file, the firm's bookmark link and
// the merge at the Kanzlei. After every step lauf.ts compares the session with its own book. A walk
// that fails is shrunk to its shortest form and printed as the steps a person would take.
// `NETZ=weit` walks many more; `NETZ_FORM` (part of "id version"), `NETZ_AB` (first seed) and
// `NETZ_ZAHL` (walks per form) choose a part of it.
import { registryOf, type RegisteredForm } from '../../src/logic/formRegistry';
import {
  definitionFiles,
  DRAFTS_DIR,
  FORMS_DIR,
  readJson,
  registeredFrom,
} from '../support/formFiles';
import { ACTIONS, newestOf, walk, type Action, type Kind, type World } from './lauf';
import { dice, shrink } from './zufall';

const WIDE = process.env.NETZ === 'weit';
const ONLY = process.env.NETZ_FORM ?? '';
const FROM = Number(process.env.NETZ_AB ?? 1);
const LENGTH = 26;

const FORMS: RegisteredForm[] = [FORMS_DIR, DRAFTS_DIR]
  .flatMap((dir) => definitionFiles(dir).filter((f) => f.file.endsWith('.json')))
  .map((f) => registeredFrom(readJson(f.path)));
const nameOf = ({ definition }: RegisteredForm) => `${definition.id} ${definition.version}`;

/** The walks a form gets: the newest version most, the others fewer, the largest ones cost most. */
function countFor(form: RegisteredForm): number {
  const newest = newestOf(FORMS, form.definition.id) === form;
  const { id } = form.definition;
  const large = id === 'personalfragebogen';
  const usual = large ? (newest ? 6 : 1) : newest ? 20 : 4;
  return Number(process.env.NETZ_ZAHL ?? (WIDE ? usual * 25 : usual));
}

const KINDS = (Object.keys(ACTIONS) as Kind[]).flatMap((kind) =>
  Array.from({ length: ACTIONS[kind] }, () => kind),
);

/** What often comes right after: the order in which people do things, and errors hide. */
const NEXT: Partial<Record<Kind, readonly Kind[]>> = {
  complete: ['takeOver', 'version', 'reopen', 'edit'],
  link: ['version', 'enter', 'drop'],
  version: ['drop', 'edit'],
  reopen: ['drop', 'edit'],
  skip: ['back', 'settle'],
  kanzlei: ['version', 'enter'],
};

function actionsFor(seed: number, form: RegisteredForm): Action[] {
  const d = dice(
    seed * 7919 + [...nameOf(form)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) | 0, 7),
  );
  let last: Kind | undefined;
  const some = Array.from({ length: LENGTH }, (): Action => {
    const kind = (d.chance(35) && last && d.one(NEXT[last] ?? [])) || (d.one(KINDS) ?? 'walk');
    last = kind;
    return { kind, r: 1 + d.int(1e9) };
  });
  // Every walk ends with the attempt to complete the questionnaire from where it stands.
  return [...some, { kind: 'finish', r: 1 + d.int(1e9) }];
}

/**
 * Walks the wide grid found, shrunk: they run every time, so a defect stays in sight until it is
 * fixed and does not come back (their own seeds, so a change of the weights above moves nothing).
 */
const FOUND: { form: string; steps: Action[] }[] = [
  {
    // Two files continued from a merged one, a choice between them, one of them read in once more.
    form: 'sofortmeldung 1.2.0',
    steps: [
      { kind: 'save', r: 1 },
      { kind: 'complete', r: 1 },
      { kind: 'kanzlei', r: 4 },
      { kind: 'fork', r: 1 },
      { kind: 'kanzlei', r: 4 },
    ],
  },
];

/**
 * Other questionnaires to take answers over from: the fullest of some finished ones, a plain one and
 * one left in the middle — of the same form and between the two forms that share fields.
 */
const madeOf = new Map<RegisteredForm, World['donors']>();
function filledIn(form: RegisteredForm): World['donors'] {
  const known = madeOf.get(form);
  if (known) return known;
  const build = (steps: Action[], n: number) => {
    const { questionnaire } = walk({ ...world(form), donors: [] }, steps).walk.session;
    const answers = Object.values(questionnaire.parts)
      .flatMap((versions) => Object.values(versions.at(-1)?.data ?? {}))
      .filter((value) => value !== null).length;
    return {
      // Another questionnaire, so another id; the seals are not looked at when answers are taken.
      questionnaire: {
        ...questionnaire,
        questionnaireId: `7c0d1e2f-0000-4000-8000-00000000000${n}`,
      },
      form,
      name: `${nameOf(form)} (${n})`,
      answers,
    };
  };
  const finished = [2, 3, 4, 5]
    .map((r) => build([{ kind: 'finish', r }], r))
    .sort((x, y) => y.answers - x.answers);
  const half = [31, 32].map((r): Action => ({ kind: 'walk', r }));
  const made = [...finished.slice(0, 2), build([{ kind: 'finish', r: 1 }], 1), build(half, 8)];
  madeOf.set(form, made);
  return made;
}
function donors(form: RegisteredForm): World['donors'] {
  const { id } = form.definition;
  const pair = ['sofortmeldung', 'personalfragebogen'];
  const sources = (pair.includes(id) ? pair : [id]).flatMap(
    (other) => newestOf(FORMS, other) ?? [],
  );
  return [...new Set([form, ...sources])].flatMap(filledIn);
}

const world = (form: RegisteredForm): Omit<World, 'donors'> => ({
  form,
  published: FORMS,
  setClock: (ms) => vi.setSystemTime(ms),
});

/** A failing walk as a person reads it: what broke, the seed and the shortest way there. */
function report(w: World, actions: readonly Action[], seed: number, rule: string): string {
  const fails = (list: readonly Action[]) => walk(w, list).breach?.rule === rule;
  const simplest = (action: Action): Action[] =>
    [
      { ...action, r: 0 },
      ...[1, 2, 3, 4, 5, 6].map((r) => ({ ...action, r })),
      ...(action.kind === 'complete' ? [{ kind: 'walk' as const, r: action.r }] : []),
    ].filter((a) => a.r !== action.r || a.kind !== action.kind);
  const shortest = shrink(actions, simplest, fails, WIDE ? 250 : 60);
  const { log, breach } = walk(w, shortest);
  return [
    `${nameOf(w.form)}, ${seed < 0 ? 'früher gefunden' : `Lauf ${seed}`}: ${breach?.rule ?? rule} – ${breach?.text ?? ''}`,
    `  Schritte: ${shortest.map((a) => `${a.kind}(${a.r})`).join(' ')}`,
    ...log.slice(-40).map((line) => `    ${line}`),
  ].join('\n');
}

beforeAll(() => {
  // The day matters (birth dates, "today" in a date): a fixed clock the walk moves on.
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterAll(() => {
  vi.useRealTimers();
});

describe('random walks through the session keep every promise', () => {
  const chosen = FORMS.filter((form) => nameOf(form).includes(ONLY));
  it.each(chosen.map((form) => [nameOf(form), form] as const))(
    '%s',
    { timeout: 900_000 },
    (_, form) => {
      expect(registryOf(FORMS).byHash(form.definitionHash)).toBeDefined();
      const w: World = { ...world(form), donors: donors(form) };
      const found = new Map<string, string>();
      const count = countFor(form);
      const seeds = Array.from({ length: count }, (_, i) => FROM + i);
      const walks = [
        ...FOUND.filter((f) => f.form === nameOf(form)).map((f, i) => [-1 - i, f.steps] as const),
        ...seeds.map((seed) => [seed, actionsFor(seed, form)] as const),
      ];
      for (const [seed, actions] of walks) {
        const { breach } = walk(w, actions);
        if (!breach) continue;
        const key = `${breach.rule} ${breach.about}`;
        if (!found.has(key)) found.set(key, report(w, actions, seed, breach.rule));
      }
      expect([...found.values()].join('\n\n')).toBe('');
    },
  );
});
