// Safety net (2026-12-25, owner: „Fehler sollen ausgemerzt sein … dürfen aber nie untergehen“):
// random but seeded walks through the device session for every form and draft — answering, clearing,
// skipping, going back, changing from the summary, signing, taking back, new versions, dropping a
// draft, files, links, the browser memory, answers from another file, the firm's bookmark link and
// the merge at the Kanzlei. After every step lauf.ts compares the session with its own book. A walk
// that fails is shrunk to its shortest form and printed as the steps a person would take.
// `NETZ=weit` walks many more; `NETZ_FORM` (part of "id version"), `NETZ_AB` (first seed) and
// `NETZ_ZAHL` (walks per form) choose a part of it. `NETZ_ZAHL=200` alone is about five times faster
// than `NETZ=weit`, which also watches every list (tests/support/strictTests.ts).
// The walks of the Personalfragebogen take longer than those of all other forms together, so they
// stand in a test file of their own (zufallslaufPersonal.test.ts) and run next to the others.
import { registryOf, type RegisteredForm } from '../../src/logic/formRegistry';
import {
  definitionFiles,
  DRAFTS_DIR,
  FORMS_DIR,
  readJson,
  registeredFrom,
} from '../support/formFiles';
import { apart, stationsApart } from './getrennt';
import {
  ACTIONS,
  Breach,
  newestOf,
  walk,
  type Action,
  type Event,
  type Kind,
  type World,
} from './lauf';
import { dice, shrink } from './zufall';

const WIDE = process.env.NETZ === 'weit';
const ONLY = process.env.NETZ_FORM ?? '';
const FROM = Number(process.env.NETZ_AB ?? 1);
const LENGTH = 26;

const FORMS: RegisteredForm[] = [FORMS_DIR, DRAFTS_DIR]
  .flatMap((dir) => definitionFiles(dir).filter((f) => f.file.endsWith('.json')))
  .map((f) => registeredFrom(readJson(f.path)));
const nameOf = ({ definition }: RegisteredForm) => `${definition.id} ${definition.version}`;

const PUBLISHED = FORMS.slice(
  0,
  definitionFiles(FORMS_DIR).filter((f) => f.file.endsWith('.json')).length,
);

/** The newest published version is what people use, the newest one of all what comes next. */
const isCurrent = (form: RegisteredForm) =>
  [FORMS, PUBLISHED].some((forms) => newestOf(forms, form.definition.id) === form);
export const isLarge = ({ definition }: RegisteredForm) => definition.id === 'personalfragebogen';

/** The walks a form gets: the current versions most, older ones fewer, the largest ones cost most. */
function countFor(form: RegisteredForm): number {
  const usual = isLarge(form) ? (isCurrent(form) ? 6 : 1) : isCurrent(form) ? 20 : 4;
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

/** What happens every day, walked with every current form whatever the seeds above lead to. */
const EVERYDAY: Action[][] = [1, 2, 3, 4].flatMap((r) => [
  [
    { kind: 'firm', r },
    { kind: 'finish', r },
    { kind: 'resume', r },
    { kind: 'fork', r },
    { kind: 'kanzlei', r },
    { kind: 'finish', r },
  ],
  // The answers of another questionnaire first, as after a Sofortmeldung or last month's report.
  [
    { kind: 'takeOver', r },
    { kind: 'finish', r },
  ],
  // Straight to the summary, then the missing answers one after the other.
  [
    { kind: 'firm', r },
    { kind: 'enter', r },
    { kind: 'walk', r },
    { kind: 'catchUp', r },
    { kind: 'catchUp', r: r + 1 },
    { kind: 'finish', r },
  ],
  // The same in the part of the other role, with what the first one proposes.
  [
    { kind: 'complete', r },
    { kind: 'enter', r },
    { kind: 'catchUp', r },
    { kind: 'catchUp', r: r + 1 },
  ],
]);

/**
 * A part answered from its first question to its summary with „Weiter“ only: the one way on which every
 * hint shown while filling in must wait for the last question it reads.
 */
const STRAIGHT: Action[][] = Array.from({ length: 24 }, (_, i) =>
  Array.from({ length: 14 }, (__, k): Action => ({ kind: 'walk', r: 1 + i * 100 + k })),
);
const warnsWhileFilling = ({ definition }: RegisteredForm) =>
  definition.checkHints?.some((hint) => hint.showWhileFilling === true) === true;

/** What the walks of a current form must have done at least; so none passes by doing nothing. */
function floorsOf(form: RegisteredForm): Partial<Record<Event, number>> {
  const { definition } = form;
  const linked = JSON.stringify(definition.sections).includes('"masterData');
  return {
    sealed: 30,
    finished: 10,
    merged: 6,
    'version chosen': 3,
    'choice still holds': 1,
    'taken over': 1,
    resumed: 4,
    ...(linked ? { 'filled by the link': 1 } : {}),
    ...(isLarge(form) ? { 'preselection stopped at': 3 } : {}),
    ...(isLarge(form) ? { 'hint while filling': 3 } : {}),
  };
}

/**
 * Walks the wide grid found, shrunk: they run every time, so a defect stays in sight until it is
 * fixed and does not come back (their own seeds, so a change of the weights above moves nothing).
 */
const FOUND: { form: string; steps: Action[]; reaches: Event }[] = [
  {
    // Two files continued from a merged one, a choice between them, one of them read in once more.
    form: 'sofortmeldung 1.3.0',
    steps: [
      { kind: 'save', r: 1 },
      { kind: 'complete', r: 1 },
      { kind: 'kanzlei', r: 4 },
      { kind: 'fork', r: 1 },
      { kind: 'kanzlei', r: 4 },
    ],
    // Its seeds must still lead there; merge.test.ts holds the same case without a walk.
    reaches: 'choice still holds',
  },
  // Two results with different choices about one role: only that role is asked about again. The book
  // took the other role, which was never in question, for asked again as well (audit 2026-12-25).
  {
    form: 'sepa-mandat 1.4.0',
    steps: [
      { kind: 'complete', r: 0 },
      { kind: 'fork', r: 2 },
      { kind: 'complete', r: 0 },
      { kind: 'kanzlei', r: 5 },
    ],
    reaches: 'choices contradict',
  },
  {
    form: 'sofortmeldung 1.3.0',
    steps: [
      { kind: 'finish', r: 0 },
      { kind: 'fork', r: 1 },
      { kind: 'fork', r: 5 },
    ],
    reaches: 'choices contradict',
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
    const { walk: made, breach } = walk({ ...world(form), donors: [] }, steps);
    if (breach) throw new Error(`${nameOf(form)}, zum Übernehmen: ${breach.rule} – ${breach.text}`);
    const { questionnaire } = made.session;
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
    `${nameOf(w.form)}, ${seed < 0 ? 'fester Lauf' : `Lauf ${seed}`}: ${breach?.rule ?? rule} – ${breach?.text ?? ''}`,
    `  Schritte: ${shortest.map((a) => `${a.kind}(${a.r})`).join(' ')}`,
    ...log.slice(-40).map((line) => `    ${line}`),
  ].join('\n');
}

/** The walks of the forms that `takes`: every form belongs to exactly one test file. */
export function randomWalks(takes: (form: RegisteredForm) => boolean): void {
  const mine = FORMS.filter(takes);
  const chosen = mine.filter((form) => nameOf(form).includes(ONLY));

  it('knows every form a walk was found with', () => {
    const gone = FOUND.filter(({ form: name }) => !FORMS.some((form) => nameOf(form) === name));
    expect(
      gone.map(({ form }) => `${form} is gone: move its walks to the version after it`),
    ).toEqual([]);
  });

  beforeAll(() => {
    // The day matters (birth dates, "today" in a date): a fixed clock the walk moves on.
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  describe.skipIf(chosen.length === 0)(
    'random walks through the session keep every promise',
    () => {
      it.each((chosen.length > 0 ? chosen : mine).map((form) => [nameOf(form), form] as const))(
        '%s',
        { timeout: 900_000 },
        (_, form) => {
          expect(registryOf(FORMS).byHash(form.definitionHash)).toBeDefined();
          const counts = new Map<Event, number>();
          const w: World = { ...world(form), donors: donors(form) };
          const counted: World = { ...w, counts };
          const found = new Map<string, string>();
          const count = countFor(form);
          const seeds = Array.from({ length: count }, (_, i) => FROM + i);
          const walks = [
            ...FOUND.filter((f) => f.form === nameOf(form)).map(
              (f, i) => [-1 - i, f.steps] as const,
            ),
            ...(isCurrent(form) ? EVERYDAY.map((steps, i) => [-100 - i, steps] as const) : []),
            ...(isCurrent(form) && warnsWhileFilling(form)
              ? STRAIGHT.map((steps, i) => [-200 - i, steps] as const)
              : []),
            ...seeds.map((seed) => [seed, actionsFor(seed, form)] as const),
          ];
          for (const [seed, actions] of walks) {
            const { breach } = walk(counted, actions);
            if (!breach) continue;
            const key = `${breach.rule} ${breach.about}`;
            if (!found.has(key)) found.set(key, report(w, actions, seed, breach.rule));
          }
          expect([...found.values()].join('\n\n')).toBe('');
          if (isCurrent(form) && process.env.NETZ_ZAHL === undefined)
            for (const [event, least] of Object.entries(floorsOf(form)))
              expect(counts.get(event as Event) ?? 0, event).toBeGreaterThanOrEqual(least);
        },
      );
    },
  );

  const found = FOUND.filter(({ form: name }) => mine.some((form) => nameOf(form) === name));
  const wanted = found.filter(({ form }) => form.includes(ONLY));
  // A part chosen by NETZ_FORM may have none of them, and so may a share of the forms.
  if (found.length > 0) {
    (wanted.length > 0 ? it : it.skip).each(wanted.length > 0 ? wanted : found)(
      'the walk found with $form still reaches what it was found for',
      ({ form: name, steps, reaches }) => {
        const form = FORMS.find((f) => nameOf(f) === name);
        if (!form) throw new Error(`${name} is gone: move its walks to the version after it`);
        const counts = new Map<Event, number>();
        expect(walk({ ...world(form), donors: [], counts }, steps).breach).toBeUndefined();
        expect(counts.get(reaches) ?? 0).toBeGreaterThan(0);
      },
    );
  }

  const separate = mine.filter((form) => stationsApart(form));
  const pairs = separate.filter((form) => nameOf(form).includes(ONLY));
  describe.skipIf(pairs.length === 0)(
    'person and firm each began a questionnaire of their own',
    () => {
      const chosen = pairs.length > 0 ? pairs : separate;
      it.each(chosen.map((form) => [nameOf(form), form] as const))(
        '%s',
        { timeout: 900_000 },
        (_, form) => {
          const usual = isCurrent(form) ? (isLarge(form) ? 3 : 8) : 1;
          const count = Number(process.env.NETZ_ZAHL ?? (WIDE ? usual * 25 : usual));
          let joined = 0;
          let byHand = 0;
          const broken = Array.from({ length: count }, (_, i) => FROM + i).flatMap((seed) => {
            try {
              const done = apart({ ...world(form), donors: [] }, seed);
              if (done) joined += 1;
              if (done?.byHand) byHand += 1;
              return [];
            } catch (error) {
              if (!(error instanceof Breach)) throw error;
              return [`Lauf ${seed}: ${error.rule} – ${error.about}: ${error.message}`];
            }
          });
          expect(broken).toEqual([]);
          // A special case the form is not made for ends a walk early, but never most of them.
          expect(joined).toBeGreaterThan(count / 2);
          // Enough walks to draw pairs the app proposes and pairs only a human joins.
          if (count >= 8) expect([byHand > 0, byHand < joined]).toEqual([true, true]);
        },
      );
    },
  );
}
