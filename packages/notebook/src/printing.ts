// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { CodeMirrorEditor } from '@jupyterlab/codemirror';
import type { Cell } from '@jupyterlab/cells';

/**
 * Add static source without disturbing the live editor or its selection.
 */
export async function prepareCode(cell: Cell): Promise<HTMLElement | null> {
  const editor = cell.editor;
  if (!editor) {
    return null;
  }
  const source =
    editor instanceof CodeMirrorEditor
      ? await editor.getStaticContent()
      : document.createElement('pre');
  if (!(editor instanceof CodeMirrorEditor)) {
    source.textContent = cell.model.sharedModel.getSource();
  }
  source.className = 'jp-InputArea-editor jp-PrintCode';
  editor.host.before(source);
  return source;
}

/**
 * Let fixed-size SVG plots fit the printed page, then restore their attributes.
 */
export function prepareSVGs(node: HTMLElement): () => void {
  const addedViewBoxes: SVGSVGElement[] = [];
  const containers = new Map<HTMLElement, string>();
  for (const svg of node.querySelectorAll<SVGSVGElement>(
    '.jp-OutputArea-output svg'
  )) {
    if (svg.parentElement?.closest('svg') || svg.closest('mjx-container')) {
      continue;
    }
    const width = Number(svg.getAttribute('width'));
    const height = Number(svg.getAttribute('height'));
    if (!svg.hasAttribute('viewBox') && width > 0 && height > 0) {
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      addedViewBoxes.push(svg);
    }
    for (
      let parent = svg.parentElement;
      parent && parent !== node;
      parent = parent.parentElement
    ) {
      if (!containers.has(parent)) {
        containers.set(
          parent,
          parent.style.getPropertyValue('--jp-print-svg-aspect-ratio')
        );
        parent.classList.add('jp-PrintSVGContainer');
      }
      if (parent === svg.parentElement && width > 0 && height > 0) {
        parent.style.setProperty(
          '--jp-print-svg-aspect-ratio',
          `${width} / ${height}`
        );
      }
      if (parent.classList.contains('jp-OutputArea-output')) {
        break;
      }
    }
  }
  return () => {
    for (const svg of addedViewBoxes) {
      svg.removeAttribute('viewBox');
    }
    for (const [parent, style] of containers) {
      parent.classList.remove('jp-PrintSVGContainer');
      if (style) {
        parent.style.setProperty('--jp-print-svg-aspect-ratio', style);
      } else {
        parent.style.removeProperty('--jp-print-svg-aspect-ratio');
      }
    }
  };
}
