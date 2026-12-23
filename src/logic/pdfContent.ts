// What the readable part of the PDF shows besides the answers: whose answers are shaded and which
// notices are printed with their confirmation. Pure; src/io/pdfWriter.ts only draws it.
import { activeInfoBlocks, roleLabel, roleOf } from './form';
import type { FormDefinition, InfoBlock, Questionnaire } from './model';
import { latestSealed } from './questionnaire';
import { roleRequirement } from './requirements';

/**
 * Labels of the roles after the first whose sealed answers are printed (shaded grey); only roles
 * with a printed answer: an adult's questionnaire has no guardian part.
 */
export function shadedRoleLabels(
  definition: FormDefinition,
  questionnaire: Questionnaire,
): string[] {
  const firstRole = definition.roles[0]?.id;
  return definition.roles
    .filter(
      (role) =>
        role.id !== firstRole &&
        definition.sections.some((section) =>
          section.fields.some(
            (field) =>
              field.role === role.id &&
              latestSealed(questionnaire, role.id)?.data[field.id] !== undefined,
          ),
        ),
    )
    .map((role) => role.label);
}

export interface PrintedNotice {
  block: InfoBlock;
  roleLabel: string;
  /** The role's latest seal confirms it. */
  acknowledged: boolean;
}

/**
 * The notices the PDF prints, in form order: a conditional one only where it applied to the role's
 * sealed answers; none of a role the questionnaire surely does not need (no spouse at an
 * Einzelveranlagung).
 */
export function printedNotices(
  definition: FormDefinition,
  questionnaire: Questionnaire,
): PrintedNotice[] {
  return definition.infoBlocks.flatMap((block) => {
    const part = latestSealed(questionnaire, block.role);
    const applies =
      !block.showIf ||
      (part !== undefined &&
        activeInfoBlocks(definition, block.role, part.data).some((b) => b.id === block.id));
    const roleDefinition = roleOf(definition, block.role);
    const requirement =
      roleDefinition && roleRequirement(definition, questionnaire, roleDefinition);
    const notNeeded =
      part === undefined &&
      requirement !== undefined &&
      !requirement.required &&
      requirement.reason !== 'pending';
    if (!applies || notNeeded) return [];
    const acknowledged =
      part?.seal?.payload.acknowledgements.some((a) => a.infoBlockId === block.id) === true;
    return [{ block, roleLabel: roleLabel(definition, block.role), acknowledged }];
  });
}
