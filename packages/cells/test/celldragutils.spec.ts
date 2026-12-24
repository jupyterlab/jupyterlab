// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { CellDragUtils } from '@jupyterlab/cells';
import type { Cell } from '@jupyterlab/cells';

describe('cells/celldragutils', () => {
  describe('CellDragUtils', () => {
    describe('.findCell()', () => {
      it('should return the index of the matching cell', () => {
        const cells = [0, 1, 2].map(() => {
          const node = document.createElement('div');
          document.body.appendChild(node);
          return { node } as unknown as Cell;
        });
        const isCellNode = (node: HTMLElement): boolean =>
          cells.some(cell => cell.node === node);

        expect(CellDragUtils.findCell(cells[0].node, cells, isCellNode)).toBe(
          0
        );
        expect(CellDragUtils.findCell(cells[1].node, cells, isCellNode)).toBe(
          1
        );
        expect(CellDragUtils.findCell(cells[2].node, cells, isCellNode)).toBe(
          2
        );
      });

      it('should return -1 if the cell is not found', () => {
        const node = document.createElement('div');
        document.body.appendChild(node);

        expect(CellDragUtils.findCell(node, [], () => false)).toBe(-1);
      });
    });
  });
});
