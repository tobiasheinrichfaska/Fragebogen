// What the bookmark link of a visit holds and did (`Session.masterData`), as it is kept with an
// interrupted questionnaire (resume.ts) and in a link that saves a part in the middle
// (transferLink.ts): both are read back strictly, since anybody can write them.
import { Decoder } from './decode';
import { ID } from './formDefinition';
import {
  LINK_KEY,
  MASTER_DATA_FILL_STATES,
  masterDataKeysForRole,
  type MasterDataFill,
} from './masterData';
import type { FormDefinition, RoleId } from './model';
import { decodeFieldValue } from './questionnaireFile';
import type { Session } from './session';

export type LinkData = NonNullable<Session['masterData']>;

/** Undefined for anything that is not exactly such a record. */
export function decodeLinkData(raw: unknown): LinkData | undefined {
  const d = new Decoder();
  const o = d.object(raw, 'masterData', ['record', 'fills']);
  if (!o) return undefined;
  const link = d.record(o.record, 'record', LINK_KEY, (value, path) =>
    decodeFieldValue(d, value, path),
  );
  const fills = d.record(o.fills, 'fills', ID, (ofRole, rolePath) =>
    d.record(ofRole, rolePath, ID, (value, path): MasterDataFill | undefined => {
      const fill = d.object(value, path, ['key', 'value', 'state']);
      if (!fill) return undefined;
      const key = d.string(fill.key, `${path}.key`, LINK_KEY);
      const filled = decodeFieldValue(d, fill.value, `${path}.value`);
      const state = d.literal(fill.state, `${path}.state`, MASTER_DATA_FILL_STATES);
      if (key === undefined || filled === undefined || state === undefined) return undefined;
      return { key, value: filled, state };
    }),
  );
  if (d.issues.length > 0 || link === undefined || fills === undefined) return undefined;
  return { record: link, fills };
}

/**
 * The part of it that concerns one role, undefined when nothing does: whoever goes on with the
 * employee's part gets none of the firm's data.
 */
export function linkDataOfRole(
  data: LinkData | undefined,
  definition: FormDefinition,
  role: RoleId,
): LinkData | undefined {
  if (data === undefined) return undefined;
  const keys = masterDataKeysForRole(definition, role);
  const record = Object.fromEntries(Object.entries(data.record).filter(([key]) => keys.has(key)));
  if (Object.keys(record).length === 0) return undefined;
  const fills = new Map(Object.entries(data.fills)).get(role);
  return { record, fills: fills === undefined ? {} : { [role]: fills } };
}
