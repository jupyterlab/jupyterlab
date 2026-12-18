// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { ISharedNotebook } from '@jupyter/ydoc';

/**
 * The notebooks whose content the user trusted in this session.
 *
 * The trust of the code cells, stored on disk, does not tell it: the server
 * signs on save the notebooks without rich outputs, whoever wrote them.
 */
const trustedNotebooks = new WeakSet<ISharedNotebook>();

/**
 * Whether the user trusts the content of a notebook in this session.
 */
export function hasUserTrust(notebook: ISharedNotebook): boolean {
  return trustedNotebooks.has(notebook);
}

/**
 * Set whether the user trusts the content of a notebook.
 */
export function setUserTrust(
  notebook: ISharedNotebook,
  trusted: boolean
): void {
  if (trusted) {
    trustedNotebooks.add(notebook);
  } else {
    trustedNotebooks.delete(notebook);
  }
}
