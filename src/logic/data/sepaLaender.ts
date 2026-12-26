// Country codes of the IBANs in the SEPA area, from which a SEPA-Lastschrift can be collected: "EPC List
// of SEPA Scheme Countries", EPC409-09 version 8.0 of 24.12.2025, section 5, column IBAN (read on
// 2026-12-26). Overseas territories, Jersey, Guernsey and the Isle of Man use the code of France or the
// United Kingdom; Serbia takes part since May 2026. Which bank takes part is not known here.
export const SEPA_LAENDER: ReadonlySet<string> = new Set(
  (
    'AD AL AT BE BG CH CY CZ DE DK EE ES FI FR GB GI GR HR HU IE IS IT LI LT LU LV MC MD ME MK MT ' +
    'NL NO PL PT RO RS SE SI SK SM VA'
  ).split(' '),
);
