// The payroll table in the PDF: pages in landscape, one row per person, the columns in as many parts as
// they need – number and name stand in each of them, the head on every page. Below them the sums of the
// wage types and the gross, to compare with the payroll program, and the calendars as text, person by
// person, so the sums can be followed up on paper, too.
import { rgb } from '@cantoo/pdf-lib';
import { payrollGrid, type PayrollGridColumn } from '../logic/payrollGrid';
import { payrollSums, sumNotes, type PayrollSums } from '../logic/payrollSums';
import type { PayrollTable } from '../logic/payrollTable';
import { BOTTOM, INK, MARGIN, MUTED, SHADE, wrap, type Layout } from './pdfWriter';

const SIZE = 9;
const HEAD = 7.5;
const LEADING = SIZE * 1.3;
const HEAD_LEADING = HEAD * 1.3;
const PADDING = 4;
const NUMBER_WIDTH = 46;
const NAME_WIDTH = 120;
const MAX_WIDTH = 96;
const RULE = rgb(0.8, 0.82, 0.86);

interface Column {
  head: string[];
  width: number;
  /** One cell per person, each its lines. */
  cells: string[][];
  /** Below the cell, how it stands to last month's report; what changed is bold. */
  notes?: { lines: string[]; changed: boolean }[];
  right: boolean;
}

/** "geändert," and "bisher 14,50 €": a line each, so no amount is torn from its €. */
const noteParts = (text = ''): string[] => text.split(/(?<=,) (?=bisher)/).filter(Boolean);

export function drawPayrollTable(
  layout: Layout,
  table: PayrollTable,
  { title, shaded, late }: { title: string; shaded: boolean; late: boolean },
): void {
  const { fonts } = layout;
  const grid = payrollGrid(table, late);
  const sums = payrollSums(table);
  const lines = (text: string, width: number, bold = false) =>
    wrap(
      layout.printable(text),
      bold ? fonts.bold : fonts.sans,
      bold ? HEAD : SIZE,
      width - 2 * PADDING,
    );
  const wide = (text: string, bold = false) =>
    (bold ? fonts.bold : fonts.sans).widthOfTextAtSize(layout.printable(text), bold ? HEAD : SIZE);
  /** As wide as its longest word or value, up to a limit. */
  const widthOf = (
    { label, number, unit }: Omit<PayrollGridColumn, 'key'>,
    cells: readonly string[],
    notes: readonly string[],
  ) => {
    const words = [...label.split(' '), number ?? '', unit, ...notes];
    const values = [...words.map((word) => wide(word, true)), ...cells.map((cell) => wide(cell))];
    return Math.min(MAX_WIDTH, Math.max(44, ...values) + 2 * PADDING);
  };
  const people: Column[] = [
    {
      head: ['Nr.'],
      width: NUMBER_WIDTH,
      cells: grid.rows.map(({ number }) => lines(number, NUMBER_WIDTH)),
      right: false,
    },
    {
      head: ['Name'],
      width: NAME_WIDTH,
      cells: grid.rows.map(({ name, leaves }) => [
        ...lines(name, NAME_WIDTH),
        ...(leaves ? ['(scheidet aus)'] : []),
      ]),
      right: false,
    },
  ];
  const values = grid.columns.map((column, c): Column => {
    const texts = grid.rows.map((row) => row.cells[c]?.text ?? '');
    const changes = grid.rows.map((row) => row.cells[c]?.change);
    const width = widthOf(
      column,
      texts,
      changes.flatMap((change) => noteParts(change?.text)),
    );
    return {
      head: [
        ...lines(column.label, width, true),
        ...(column.number === null ? [] : lines(column.number, width, true)),
        ...(column.unit === '' ? [] : [column.unit]),
      ],
      width,
      cells: texts.map((text) => lines(text, width)),
      notes: changes.map((change) => ({
        lines: noteParts(change?.text).flatMap((part) => lines(part, width, true)),
        changed: change?.changed === true,
      })),
      right: true,
    };
  });
  if (sums.gross !== '') {
    const head = { label: 'Brutto', number: null, unit: '' };
    const texts = grid.rows.map(({ rowId }) => sums.grossOf.get(rowId) ?? '');
    const width = widthOf(head, texts, []);
    values.push({
      head: [head.label],
      width,
      cells: texts.map((text) => lines(text, width)),
      right: true,
    });
  }

  const parts: Column[][] = [[]];
  let used = 0;
  const free = layout.size[0] - 2 * MARGIN - NUMBER_WIDTH - NAME_WIDTH;
  for (const column of values) {
    if (used + column.width > free && used > 0) {
      parts.push([]);
      used = 0;
    }
    parts.at(-1)?.push(column);
    used += column.width;
  }

  layout.newPage();
  parts.forEach((part, p) => {
    const columns = [...people, ...part];
    const headLines = Math.max(...columns.map(({ head }) => head.length));
    const headHeight = headLines * HEAD_LEADING + 6;
    const heights = grid.rows.map(
      (_, r) =>
        Math.max(
          ...columns.map(
            ({ cells, notes }) =>
              (cells[r]?.length ?? 1) * LEADING + (notes?.[r]?.lines.length ?? 0) * HEAD_LEADING,
          ),
        ) + 5,
    );
    const name =
      parts.length === 1 ? title : `${title} (Spalten Teil ${p + 1} von ${parts.length})`;
    // The heading stays with the head of the table and its first person.
    layout.heading(name, 11, headHeight + (heights[0] ?? 0));
    const drawHead = () => {
      let x = MARGIN;
      for (const { head, width, right } of columns) {
        head.forEach((line, i) => {
          const from = right ? x + width - PADDING - wide(line, true) : x + PADDING;
          const y = layout.y - (headLines - head.length + i) * HEAD_LEADING;
          layout.page.drawText(line, { x: from, y, size: HEAD, font: fonts.bold, color: MUTED });
        });
        x += width;
      }
      layout.y -= headHeight;
      rule(layout, columns);
    };
    drawHead();
    grid.rows.forEach((_, r) => {
      const height = heights[r] ?? 0;
      if (layout.y - height < BOTTOM) {
        layout.newPage();
        layout.heading(`${name} (Fortsetzung)`, 11);
        drawHead();
      }
      if (shaded) {
        layout.page.drawRectangle({
          x: MARGIN,
          y: layout.y - height + SIZE + 1,
          width: columns.reduce((sum, { width }) => sum + width, 0),
          height,
          color: SHADE,
        });
      }
      let x = MARGIN;
      for (const { cells, notes, width, right } of columns) {
        const own = cells[r] ?? [];
        own.forEach((line, i) => {
          const from = right ? x + width - PADDING - wide(line) : x + PADDING;
          layout.page.drawText(line, {
            x: from,
            y: layout.y - i * LEADING,
            size: SIZE,
            font: fonts.sans,
            color: INK,
          });
        });
        const note = notes?.[r];
        note?.lines.forEach((line, i) => {
          const font = note.changed ? fonts.bold : fonts.sans;
          layout.page.drawText(line, {
            x: x + width - PADDING - font.widthOfTextAtSize(line, HEAD),
            y: layout.y - own.length * LEADING - i * HEAD_LEADING + 1,
            size: HEAD,
            font,
            color: note.changed ? INK : MUTED,
          });
        });
        x += width;
      }
      layout.y -= height;
      rule(layout, columns);
    });
    layout.y -= 8;
  });

  if (!late) {
    layout.text(
      grid.compared
        ? 'Gehalt und Stundensatz verglichen mit der eingelesenen Meldung des Vormonats: unverändert, geändert, entfallen oder neu.'
        : 'Ohne Vergleich mit dem Vormonat: Gehälter und Stundensätze einer früheren Meldung liegen hier nicht vor.',
      { size: HEAD, color: MUTED, gap: 6 },
    );
  }
  drawSums(layout, sums, title);

  const calendars = grid.rows.filter(({ days }) => days !== '');
  calendars.forEach(({ number, name, days }, i) => {
    const person = [number, name].filter((part) => part !== '').join(' ');
    const start = SIZE * 1.35 * 2 + 4;
    if (i === 0) layout.heading(`Kalender zu: ${title}`, 10, start);
    // The name stays with the first line of the days.
    layout.ensure(start);
    layout.text(person, { font: fonts.bold, size: SIZE });
    layout.text(days, { size: SIZE, gap: 4 });
  });
}

/** The sums of the wage types and the gross, together on one page. */
function drawSums(layout: Layout, sums: PayrollSums, title: string): void {
  if (sums.lines.length === 0) return;
  const { fonts } = layout;
  const lines = [
    ...sums.lines.map((line) => ({ ...line, bold: false })),
    ...(sums.gross === ''
      ? []
      : [{ title: 'Gesamtbrutto', quantity: '', amount: sums.gross, bold: true }]),
  ];
  // Longer than any name typed in the app only in a crafted file.
  const names = lines.map(
    (line) => wrap(layout.printable(line.title), fonts.bold, SIZE, 420)[0] ?? '',
  );
  const nameWidth = Math.max(...names.map((name) => fonts.bold.widthOfTextAtSize(name, SIZE)));
  // A long amount of a file moves the columns, it never runs into the next one.
  const widest = (texts: readonly string[]) =>
    Math.max(60, ...texts.map((text) => fonts.bold.widthOfTextAtSize(text, SIZE))) + 16;
  const quantityEnd = MARGIN + nameWidth + widest(lines.map(({ quantity }) => quantity));
  const amountEnd = quantityEnd + widest(lines.map(({ amount }) => amount));
  layout.heading(`Summen zum Abgleich: ${title}`, 10, lines.length * LEADING + 8);
  lines.forEach(({ quantity, amount, bold }, i) => {
    const font = bold ? fonts.bold : fonts.sans;
    if (bold) layout.y -= 3;
    const draw = (text: string, x: number) =>
      layout.page.drawText(text, { x, y: layout.y, size: SIZE, font, color: INK });
    draw(names[i] ?? '', MARGIN);
    draw(quantity, quantityEnd - font.widthOfTextAtSize(quantity, SIZE));
    draw(amount, amountEnd - font.widthOfTextAtSize(amount, SIZE));
    layout.y -= LEADING;
  });
  layout.y -= 4;
  for (const note of sumNotes(sums)) layout.text(note, { size: HEAD, color: MUTED, gap: 3 });
  layout.y -= 6;
}

function rule(layout: Layout, columns: readonly Column[]): void {
  const y = layout.y + SIZE + 1;
  layout.page.drawLine({
    start: { x: MARGIN, y },
    end: { x: MARGIN + columns.reduce((sum, { width }) => sum + width, 0), y },
    thickness: 0.5,
    color: RULE,
  });
}
