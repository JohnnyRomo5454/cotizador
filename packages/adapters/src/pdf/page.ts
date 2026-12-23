import type { Font } from "./font.ts";
import { pdfNumber } from "./writer.ts";

/** US Letter, in points. */
export const PAGE_WIDTH = 612;
export const PAGE_HEIGHT = 792;
export const MARGIN = 48;
export const CONTENT_WIDTH = PAGE_WIDTH - 2 * MARGIN;
/** Room for the line at the foot of each page. */
const BOTTOM = MARGIN + 20;

export type Color = readonly [number, number, number];
export const INK: Color = [0.11, 0.13, 0.16];
export const SOFT: Color = [0.38, 0.41, 0.45];
export const RULE: Color = [0.8, 0.82, 0.85];

export interface TextStyle {
  readonly font: Font;
  readonly size: number;
  readonly color?: Color;
  readonly align?: "left" | "right";
}

/** Places things from top to bottom and starts a new page when one is full. */
export class Pages {
  readonly contents: string[][] = [[]];
  /** Distance from the top of the page to the next free line. */
  y = MARGIN;
  /** Drawn again at the top of each page a table continues on. */
  onNewPage: (() => void) | null = null;

  private get current(): string[] {
    return this.contents[this.contents.length - 1] ?? [];
  }

  /** Makes sure that what comes next, of this height, is not cut in two. */
  reserve(height: number): void {
    if (this.y + height <= PAGE_HEIGHT - BOTTOM) return;
    this.contents.push([]);
    this.y = MARGIN;
    this.onNewPage?.();
  }

  /** Writes one line of text. `top` is the top of the line and `x` its left or right end. */
  text(content: string, x: number, top: number, style: TextStyle, page = this.current): void {
    if (content === "") return;
    const { font, size, color = INK, align = "left" } = style;
    const left = align === "right" ? x - font.width(content, size) : x;
    const baseline = PAGE_HEIGHT - top - size;
    page.push(
      `BT ${color.map(pdfNumber).join(" ")} rg /${font.name} ${pdfNumber(size)} Tf ` +
        `${pdfNumber(left)} ${pdfNumber(baseline)} Td ${font.encode(content)} Tj ET`,
    );
  }

  /** Writes text that may take several lines and pages, and moves below it. */
  paragraph(content: string, style: TextStyle, options: { readonly x?: number; readonly width?: number } = {}): void {
    const { x = MARGIN, width = CONTENT_WIDTH } = options;
    const height = lineHeight(style.size);
    for (const line of style.font.wrap(content, style.size, width)) {
      this.reserve(height);
      this.text(line, x, this.y, style);
      this.y += height;
    }
  }

  rule(top: number, from = MARGIN, to = PAGE_WIDTH - MARGIN, color = RULE): void {
    const y = pdfNumber(PAGE_HEIGHT - top);
    this.current.push(`${color.map(pdfNumber).join(" ")} RG 0.75 w ${pdfNumber(from)} ${y} m ${pdfNumber(to)} ${y} l S`);
  }

  /** Joined lines, in a box of the given size. */
  strokes(
    lines: readonly (readonly (readonly [number, number])[])[],
    place: { readonly x: number; readonly top: number; readonly scale: number },
  ): void {
    this.current.push(`${INK.map(pdfNumber).join(" ")} RG 1.4 w 1 J 1 j`);
    for (const line of lines) {
      const points = line.map(
        ([x, y]) => `${pdfNumber(place.x + x * place.scale)} ${pdfNumber(PAGE_HEIGHT - place.top - y * place.scale)}`,
      );
      this.current.push(`${points.join(" l ").replace(" l ", " m ")} l S`);
    }
  }

  picture(name: string, x: number, top: number, width: number, height: number): void {
    const bottom = PAGE_HEIGHT - top - height;
    this.current.push(
      `q ${pdfNumber(width)} 0 0 ${pdfNumber(height)} ${pdfNumber(x)} ${pdfNumber(bottom)} cm /${name} Do Q`,
    );
  }
}

export function lineHeight(size: number): number {
  return Math.round(size * 1.4 * 100) / 100;
}
