// The payroll table in the PDF: pages in landscape, one row per person, the columns in as many parts as
// they need – number and name stand in each of them, the head on every page. The calendars follow as
// text, person by person, so the sums can be followed up on paper, too.
import { rgb } from '@cantoo/pdf-lib';
import { payrollGrid, type PayrollGridColumn, type PayrollTable } from '../logic/payrollTable';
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
  right: boolean;
}

export function drawPayrollTable(
  layout: Layout,
  table: PayrollTable,
  { title, shaded }: { title: string; shaded: boolean },
): void {
  const { fonts } = layout;
  const grid = payrollGrid(table);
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
  const widthOf = ({ label, number, unit }: PayrollGridColumn, cells: readonly string[]) => {
    const words = [...label.split(' '), number ?? '', unit].map((word) => wide(word, true));
    const values = cells.flatMap((cell) => cell.split(' (').map((part) => wide(part)));
    return Math.min(MAX_WIDTH, Math.max(44, ...words, ...values) + 2 * PADDING);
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
    const texts = grid.rows.map((row) => row.cells[c] ?? '');
    const width = widthOf(column, texts);
    return {
      head: [
        ...lines(column.label, width, true),
        ...(column.number === null ? [] : lines(column.number, width, true)),
        ...(column.unit === '' ? [] : [column.unit]),
      ],
      width,
      cells: texts.map((text) => lines(text, width)),
      right: true,
    };
  });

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
      (_, r) => Math.max(...columns.map(({ cells }) => cells[r]?.length ?? 1)) * LEADING + 5,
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
      for (const { cells, width, right } of columns) {
        (cells[r] ?? []).forEach((line, i) => {
          const from = right ? x + width - PADDING - wide(line) : x + PADDING;
          layout.page.drawText(line, {
            x: from,
            y: layout.y - i * LEADING,
            size: SIZE,
            font: fonts.sans,
            color: INK,
          });
        });
        x += width;
      }
      layout.y -= height;
      rule(layout, columns);
    });
    layout.y -= 8;
  });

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

function rule(layout: Layout, columns: readonly Column[]): void {
  const y = layout.y + SIZE + 1;
  layout.page.drawLine({
    start: { x: MARGIN, y },
    end: { x: MARGIN + columns.reduce((sum, { width }) => sum + width, 0), y },
    thickness: 0.5,
    color: RULE,
  });
}
