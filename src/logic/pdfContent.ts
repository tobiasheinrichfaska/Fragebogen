// What the readable part of the PDF shows besides the answers: whose answers are shaded and which
// notices are printed with their confirmation. Pure; src/io/pdfWriter.ts only draws it.
import { activeInfoBlocks, roleLabel, roleOf } from './form';
import type { FormDefinition, InfoBlock, Questionnaire, RoleId } from './model';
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
  // Once per role: a form may have many notices (audit 2026-12-25).
  const roles = new Map(
    [...new Set(definition.infoBlocks.map((block) => block.role))].map((role) => [
      role,
      noticesOfRole(definition, questionnaire, role),
    ]),
  );
  return definition.infoBlocks.flatMap((block) => {
    const role = roles.get(block.role);
    if (!role || role.notNeeded || (block.showIf && !role.active.has(block.id))) return [];
    return [{ block, roleLabel: role.label, acknowledged: role.acknowledged.has(block.id) }];
  });
}

/** What the role's latest seal says about its notices; `active`: they applied to its answers. */
function noticesOfRole(definition: FormDefinition, questionnaire: Questionnaire, role: RoleId) {
  const part = latestSealed(questionnaire, role);
  const roleDefinition = roleOf(definition, role);
  const requirement = roleDefinition && roleRequirement(definition, questionnaire, roleDefinition);
  const active = part ? activeInfoBlocks(definition, role, part.data) : [];
  return {
    label: roleLabel(definition, role),
    active: new Set(active.map((block) => block.id)),
    acknowledged: new Set(part?.seal?.payload.acknowledgements.map((a) => a.infoBlockId)),
    notNeeded:
      part === undefined &&
      requirement !== undefined &&
      !requirement.required &&
      requirement.reason !== 'pending',
  };
}
