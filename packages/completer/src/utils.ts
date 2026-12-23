// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { SourceChange } from '@jupyter/ydoc';

/**
 * The single character inserted by a source change, if any.
 *
 * Deletions and multi-character edits such as pastes return `null`.
 */
export function continuousHintingInsert(changed: SourceChange): string | null {
  const sourceChange = changed.sourceChange;
  if (
    sourceChange == null ||
    sourceChange.some(delta => delta.delete != null)
  ) {
    return null;
  }

  const inserted = sourceChange.map(delta => delta.insert ?? '').join('');
  return [...inserted].length === 1 ? inserted : null;
}

/**
 * Whether a source change should trigger continuous completion.
 *
 * Continuous completion is limited to a single identifier character, plus
 * any extra trigger characters the user configured, so that other
 * punctuation, whitespace, and multi-character edits such as pastes do not
 * open the completer.
 */
export function isContinuousHintingChange(
  changed: SourceChange,
  extraTriggerCharacters = ''
): boolean {
  const inserted = continuousHintingInsert(changed);
  if (inserted == null) {
    return false;
  }
  return (
    /^[\p{L}\p{N}\p{M}_$]$/u.test(inserted) ||
    extraTriggerCharacters.includes(inserted)
  );
}

/**
 * Determines whether the given MIME type is suitable for code completion.
 *
 * @param mimeType - The MIME type of the current editor context.
 * @returns `true` if the MIME type supports code completion; otherwise, `false`.
 */
export function isHintableMimeType(mimeType: string): boolean {
  const excludedMimeTypes = new Set([
    'text/plain',
    'text/markdown',
    'text/x-ipythongfm',
    'text/x-rst',
    'text/latex',
    'application/json',
    'text/html',
    'text/css'
  ]);

  return !excludedMimeTypes.has(mimeType);
}
