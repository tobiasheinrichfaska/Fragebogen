// The Kanzlei configuration of this build (see config/README.md); neutral in the public repo.
import type { AppConfig } from './logic/appConfig';
import type { ExportMapping } from './logic/exportMapping';
import type { PayrollFormat } from './logic/payrollFormat';

export const APP_CONFIG: AppConfig = __KANZLEI_CONFIG__;

/** Mappings to payroll programs (config/export.local.json; empty in the public build). */
export const EXPORT_MAPPINGS: readonly ExportMapping[] = __EXPORT_MAPPINGS__;

/** The monthly values for one (config/monatswerte.local.json; null in the public build). */
export const PAYROLL_FORMAT: PayrollFormat | null = __PAYROLL_FORMAT__;
