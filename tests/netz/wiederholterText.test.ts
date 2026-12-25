// The net: a text that a file holds once and the app shows many times never freezes the Kanzlei's tab.
// A few hundred kilobytes stand for millions of characters when proposals repeat the reasons of their
// parts, an answer or the exclusions, or when an altered newest version brings back an older one that
// is far too large. Whatever its size, such a file is refused with words, or every page of it works.
// The files are built like those of manipulierteDateien.test.ts, in sizes on both sides of the limits.
import { describe, expect, it, vi } from 'vitest';
import { buildPackage, packageText } from '../../src/logic/dataPackage';
import type { FieldDefinition, FormDefinition, Questionnaire } from '../../src/logic/model';
import { fromPackageText } from '../../src/ui/pdfActions';
import { ARRIVAL, BUDGET_MS, kanzlei, NO_FORMS, overview, pdfLogic, Watch } from './durchlauf';
import { build, emptyCrafted, type Built, type Crafted } from './praeparierteDateien';

vi.stubGlobal('location', new URL('https://fragebogen.invalid/'));

const times = <T>(count: number, make: (i: number) => T): T[] =>
  Array.from({ length: Math.ceil(count) }, (_, i) => make(i));
const table = (id: string, reason: string) => ({
  id,
  label: 'V',
  rules: [{ value: '1', reason }],
});

/** The newest version of the person altered, on top of the one that holds the answers. */
function altered(questionnaire: Questionnaire): Questionnaire {
  const { person = [], ...others } = questionnaire.parts;
  const newest = person.at(-1);
  if (!newest?.seal) throw new Error('the person has no sealed part');
  const { payload, contentHash } = newest.seal;
  const next = { ...payload, version: payload.version + 1, supersedes: contentHash };
  return {
    ...questionnaire,
    parts: {
      ...others,
      person: [
        ...person,
        { ...newest, data: {}, seal: { payload: next, contentHash: 'c'.repeat(64) } },
      ],
    },
  };
}

interface Kind {
  name: string;
  grow: (file: Crafted, form: FormDefinition, bytes: number) => void;
  altered?: true;
}

const KINDS: readonly Kind[] = [
  {
    name: 'joined proposals that repeat a long reason',
    grow: (_file, form, bytes) => {
      form.derivations = [
        ...['a', 'b'].map((id) => table(id, 'x'.repeat(bytes / 4))),
        ...times(bytes / 100, (i) => ({ id: `j${i}`, label: 'J', parts: ['a', 'b'] })),
      ];
    },
  },
  {
    name: 'proposals that each name a long exclusion',
    grow: (_file, form, bytes) => {
      form.exclusions = [
        { id: 'a', when: { field: 'pText', answered: true }, message: 'x'.repeat(bytes / 2) },
      ];
      form.derivations = times(bytes / 250, (i) => table(`v${i}`, 'x'));
    },
  },
  {
    name: 'proposals that each give a long answer',
    grow: (file, form, bytes) => {
      Object.assign(file.data.person ?? {}, { pText: 'x'.repeat(bytes / 2) });
      form.derivations = times(bytes / 200, (i) => ({
        id: `v${i}`,
        label: 'V',
        rules: [{ valueFrom: 'pText', reason: 'x' }],
      }));
    },
  },
  {
    name: 'tables of empty rows under an altered newest version',
    altered: true,
    grow: (file, form, bytes) => {
      const text = (id: string, label: string): FieldDefinition => ({
        id,
        role: 'person',
        type: 'text',
        label,
        required: false,
        purpose: 'Netz',
      });
      const tables = times(bytes / 1_400, (i): FieldDefinition => ({
        ...text(`t${i}`, 'T'),
        type: 'repeatGroup',
        columns: [text(`t${i}c`, 'x'.repeat(900))],
      }));
      form.sections.push({ id: 'mehr', title: 'Mehr', fields: tables });
      const rows = times(30, () => ({}));
      Object.assign(file.data.person ?? {}, Object.fromEntries(tables.map(({ id }) => [id, rows])));
    },
  },
];

describe('a text a file holds once and the app shows many times', () => {
  it.each(KINDS.map((kind) => [kind.name, kind] as const))(
    '%s',
    (_name, { grow, altered: broken }) => {
      const outcomes = [400_000, 100_000, 25_000, 5_000].map((bytes) => {
        const file = emptyCrafted();
        grow(file, file.form, bytes);
        const made = build(file);
        const built: Built = broken
          ? { ...made, sealed: altered(made.sealed), twin: altered(made.twin) }
          : made;
        const seen = new Watch(BUDGET_MS / 2);
        const text = packageText(buildPackage(built.sealed, built.form));
        const read = seen.run('open', () => fromPackageText(text, NO_FORMS, ARRIVAL, []));
        if (read?.kind === 'session') {
          overview(seen, read.session, 'person');
          pdfLogic(seen, read.session);
          kanzlei(seen, built);
        }
        expect(read?.message.text.trim(), `${bytes} bytes`).not.toBe('');
        expect(seen.problems, `${bytes} bytes`).toEqual([]);
        return read?.kind;
      });
      // Both sides of the limit were met, or the net proved nothing.
      expect(outcomes[0]).toBe('error');
      expect(outcomes.at(-1)).toBe('session');
    },
    120_000,
  );
});
