// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { Text } from '@jupyterlab/coreutils';
import type { KernelMessage } from '@jupyterlab/services';
import type { SourceChange } from '@jupyter/ydoc';
import type { JSONObject } from '@lumino/coreutils';
import type { CompletionHandler } from '../handler';
import type { ICompletionContext, ICompletionProvider } from '../tokens';
import type { Completer } from '../widget';
import {
  continuousHintingInsert,
  isContinuousHintingChange,
  isHintableMimeType
} from '../utils';

export const KERNEL_PROVIDER_ID = 'CompletionProvider:kernel';
/**
 * A kernel connector for completion handlers.
 */
export class KernelCompleterProvider implements ICompletionProvider {
  readonly identifier = KERNEL_PROVIDER_ID;

  readonly rank: number = 550;

  readonly renderer = null;

  /**
   * Extra characters that trigger continuous completion, from settings.
   */
  extraTriggerCharacters = '';

  /**
   * The kernel completion provider is applicable only if the kernel is available.
   * @param context - additional information about context of completion request
   */
  async isApplicable(context: ICompletionContext): Promise<boolean> {
    const hasKernel = context.session?.kernel;
    if (!hasKernel) {
      return false;
    }
    return true;
  }
  /**
   * Fetch completion requests.
   *
   * @param request - The completion request text and details.
   */
  async fetch(
    request: CompletionHandler.IRequest,
    context: ICompletionContext
  ): Promise<CompletionHandler.ICompletionItemsReply> {
    const kernel = context.session?.kernel;
    if (!kernel) {
      throw new Error('No kernel for completion request.');
    }

    const contents: KernelMessage.ICompleteRequestMsg['content'] = {
      code: request.text,
      cursor_pos: Text.jsIndexToCharIndex(request.offset, request.text)
    };

    const msg = await kernel.requestComplete(contents);
    const response = msg.content;

    if (response.status !== 'ok') {
      throw new Error('Completion fetch failed to return successfully.');
    }

    const items = new Array<CompletionHandler.ICompletionItem>();
    const metadata = response.metadata._jupyter_types_experimental as
      | Array<JSONObject>
      | undefined;
    response.matches.forEach((label, index) => {
      if (metadata && metadata[index]) {
        items.push({
          label,
          type: metadata[index].type as string,
          insertText: metadata[index].text as string
        });
      } else {
        items.push({ label });
      }
    });
    return {
      start: Text.charIndexToJsIndex(response.cursor_start, request.text),
      end: Text.charIndexToJsIndex(response.cursor_end, request.text),
      items
    };
  }

  /**
   * Kernel provider will use the inspect request to lazy-load the content
   * for document panel.
   */
  async resolve(
    item: CompletionHandler.ICompletionItem,
    context: ICompletionContext,
    patch?: Completer.IPatch | null
  ): Promise<CompletionHandler.ICompletionItem> {
    const { editor, session } = context;
    if (session && editor) {
      let code = editor.model.sharedModel.getSource();

      const position = editor.getCursorPosition();
      let offset = editor.getOffsetAt(position);
      const kernel = session.kernel;
      if (!code || !kernel) {
        return Promise.resolve(item);
      }
      if (patch) {
        const { start, value } = patch;
        code = code.substring(0, start) + value;
        offset = offset + value.length;
      }

      const contents: KernelMessage.IInspectRequestMsg['content'] = {
        code,
        cursor_pos: Text.jsIndexToCharIndex(offset, code),
        detail_level: 0
      };
      const msg = await kernel.requestInspect(contents);
      const value = msg.content;
      if (value.status !== 'ok' || !value.found) {
        return item;
      }
      item.documentation = value.data['text/plain'] as string;
      return item;
    }
    return item;
  }

  /**
   * Kernel provider will activate the completer in continuous mode after an
   * identifier character, or after a user-configured extra trigger
   * character in code context.
   */
  shouldShowContinuousHint(
    visible: boolean,
    changed: SourceChange,
    context?: ICompletionContext
  ): boolean {
    const mimeType = context?.editor?.model.mimeType ?? '';
    if (visible || !isHintableMimeType(mimeType)) {
      return false;
    }
    if (isContinuousHintingChange(changed)) {
      return true;
    }
    const inserted = continuousHintingInsert(changed);
    if (inserted == null || !this.extraTriggerCharacters.includes(inserted)) {
      return false;
    }
    return this._isExtraTriggerContext(inserted, context);
  }

  /**
   * Whether an extra trigger character was typed in a context where
   * completion makes sense. Unknown context does not trigger: a dot in a
   * comment, string or number, a repeated dot, or a dot at the start of a
   * line should not open the completer.
   */
  private _isExtraTriggerContext(
    inserted: string,
    context?: ICompletionContext
  ): boolean {
    const editor = context?.editor;
    if (!editor) {
      return false;
    }
    const position = editor.getCursorPosition();
    const line = editor.getLine(position.line);
    if (line == null) {
      return false;
    }
    const before = line.slice(0, position.column);
    if (!before.endsWith(inserted)) {
      return false;
    }
    const previous = before.slice(0, -inserted.length);
    const last = previous.slice(-1);
    if (
      last === '' ||
      last === inserted ||
      /\s/u.test(last) ||
      (inserted === '.' && /\p{N}/u.test(last)) ||
      !/[\p{L}\p{N}_$)\]}]/u.test(last)
    ) {
      return false;
    }
    const token = editor.getTokenAt(editor.getOffsetAt(position) - 1);
    const type = token.type ?? '';
    // An incomplete member access such as `str.` parses as an error node,
    // so only comment, string and number tokens are rejected here; the
    // heuristics above already ruled out the other common cases.
    return type !== '' && !/comment|string|number/iu.test(type);
  }
}
