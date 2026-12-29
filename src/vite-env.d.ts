/// <reference types="vite/client" />

/** Injected by vite.config.ts from package.json. */
declare const __APP_VERSION__: string;

/** The commit the build was made from (short hash), empty outside a git checkout. */
declare const __APP_COMMIT__: string;

/** Kanzlei configuration injected by vite.config.ts (validated there with parseAppConfig). */
declare const __KANZLEI_CONFIG__: import('./logic/appConfig').AppConfig;

/** Whether this build is hosted as an installable web app (manifest, service worker). */
declare const __WEB_APP__: boolean;

/** Export mappings injected by vite.config.ts (validated there with parseExportMappings). */
declare const __EXPORT_MAPPINGS__: import('./logic/exportMapping').ExportMapping[];

/** The monthly values for a payroll program (validated there with parsePayrollFormat). */
declare const __PAYROLL_FORMAT__: import('./logic/payrollFormat').PayrollFormat | null;

/** pdf.js worker code, run in the main thread ("fake worker") — file:// forbids blob: workers. */
declare module 'pdfjs-dist/legacy/build/pdf.worker.min.mjs';
declare module 'pdfjs-dist/legacy/build/pdf.min.mjs';
