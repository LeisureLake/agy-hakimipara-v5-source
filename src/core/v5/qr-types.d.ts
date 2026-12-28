//---------------------------------------------------------------------
//
// QR Code Generator for JavaScript
//
// Copyright (c) 2009 Kazuhiko Arase
//
// URL: http://www.d-project.com/
//
// Licensed under the MIT license:
//  http://www.opensource.org/licenses/mit-license.php
//
// The word 'QR Code' is registered trademark of
// DENSO WAVE INCORPORATED
//  http://www.denso-wave.com/qrcode/faqpatent-e.html
//
//---------------------------------------------------------------------

type Label = { id?: string | null; text?: string | null };
export type SvgOptions = {
  cellSize?: number;
  margin?: number;
  alt?: string | Label;
  title?: string | Label;
  scalable?: boolean;
};
export interface Code {
  addData(data: string, mode?: string): void;
  make(): void;
  isDark(row: number, column: number): boolean;
  getModuleCount(): number;
  createTableTag(cellSize?: number, margin?: number): string;
  createSvgTag(
    cellSize?: number | SvgOptions,
    margin?: number,
    alt?: string | Label,
    title?: string | Label,
  ): string;
  createDataURL(cellSize?: number, margin?: number): string;
  createImgTag(cellSize?: number, margin?: number, alt?: string): string;
  createASCII(cellSize?: number, margin?: number): string;
  renderTo2dContext(
    context: Pick<CanvasRenderingContext2D, 'fillStyle' | 'fillRect'>,
    cellSize?: number,
  ): void;
}
