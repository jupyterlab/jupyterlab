// Copyright (c) Jupyter Development Team.

// Distributed under the terms of the Modified BSD License.

import { Dialog, ReactWidget, showDialog } from '@jupyterlab/apputils';
import {
  acceptDialog,
  dismissDialog,
  waitForDialog
} from '@jupyterlab/testing';
import type { Message } from '@lumino/messaging';
import { Widget } from '@lumino/widgets';
import * as React from 'react';
import { generate, simulate } from 'simulate-event';

class TestDialog extends Dialog<any> {
  methods: string[] = [];
  events: string[] = [];

  handleEvent(event: Event): void {
    super.handleEvent(event);
    this.events.push(event.type);
  }

  protected onAfterAttach(msg: Message): void {
    super.onAfterAttach(msg);
    this.methods.push('onAfterAttach');
  }

  protected onAfterDetach(msg: Message): void {
    super.onAfterDetach(msg);
    this.methods.push('onAfterDetach');
  }

  protected onCloseRequest(msg: Message): void {
    super.onCloseRequest(msg);
    this.methods.push('onCloseRequest');
  }
}

class ValueWidget extends Widget {
  getValue(): string {
    return 'foo';
  }
}

class ThrowingValueWidget extends Widget {
  getValue(): string {
    throw new Error('getValue() failed');
  }
}

describe('@jupyterlab/apputils', () => {
  describe('Dialog', () => {
    let dialog: TestDialog;

    beforeEach(() => {
      dialog = new TestDialog();
    });

    afterEach(() => {
      dialog.dispose();
    });

    describe('#constructor()', () => {
      it('should create a new dialog', () => {
        expect(dialog).toBeInstanceOf(Dialog);
      });

      it('should accept options', () => {
        const dialog = new TestDialog({
          title: 'foo',
          body: 'Hello',
          buttons: [Dialog.okButton()],
          hasClose: false
        });

        expect(dialog).toBeInstanceOf(Dialog);
      });
    });

    describe('#launch()', () => {
      it.skip('should attach the dialog to the host', async () => {
        const host = document.createElement('div');
        const dialog = new TestDialog({ host });

        document.body.appendChild(host);
        void dialog.launch();
        await waitForDialog(host);
        expect(host.contains(dialog.node)).toBe(true);
        dialog.dispose();
        document.body.removeChild(host);
      });

      it('should resolve with `true` when accepted', async () => {
        const prompt = dialog.launch();

        await waitForDialog();
        dialog.resolve();
        expect((await prompt).button.accept).toBe(true);
      });

      it('should resolve with `false` when rejected', async () => {
        const prompt = dialog.launch();

        await waitForDialog();
        dialog.reject();
        expect((await prompt).button.accept).toBe(false);
      });

      it('should resolve with `false` when closed', async () => {
        const prompt = dialog.launch();

        await waitForDialog();
        dialog.close();
        expect((await prompt).button.accept).toBe(false);
      });

      it('should return focus to the original focused element', async () => {
        const input = document.createElement('input');

        document.body.appendChild(input);
        input.focus();
        expect(document.activeElement).toBe(input);

        const prompt = dialog.launch();

        await waitForDialog();
        expect(document.activeElement).not.toBe(input);
        dialog.resolve();
        await prompt;
        expect(document.activeElement).toBe(input);
        document.body.removeChild(input);
      });

      it('should return focus without scrolling to the original focused element', async () => {
        const input = document.createElement('input');
        document.body.appendChild(input);
        input.focus();
        const focus = jest.spyOn(input, 'focus');

        const prompt = dialog.launch();
        await waitForDialog();
        dialog.reject();
        await prompt;
        expect(focus).toHaveBeenCalledWith({ preventScroll: true });
        expect(document.activeElement).toBe(input);
        focus.mockRestore();
        document.body.removeChild(input);
      });
    });

    describe('#resolve()', () => {
      it('should resolve with the default item', async () => {
        const prompt = dialog.launch();

        await waitForDialog();
        dialog.resolve();
        expect((await prompt).button.accept).toBe(true);
      });

      it('should resolve with the item at the given index', async () => {
        const prompt = dialog.launch();

        await waitForDialog();
        dialog.resolve(0);
        expect((await prompt).button.accept).toBe(false);
      });
    });

    describe('#reject()', () => {
      it('should reject with the default reject item', async () => {
        const prompt = dialog.launch();

        await waitForDialog();
        dialog.reject();

        const result = await prompt;

        expect(result.button.label).toBe('Cancel');
        expect(result.button.accept).toBe(false);
      });
    });

    describe('#handleEvent()', () => {
      describe('keydown', () => {
        it('should reject on escape key', async () => {
          const prompt = dialog.launch();

          await waitForDialog();
          simulate(dialog.node, 'keydown', { key: 'Escape' });
          expect((await prompt).button.accept).toBe(false);
        });

        it('should accept on enter key', async () => {
          const prompt = dialog.launch();

          await waitForDialog();
          simulate(dialog.node, 'keydown', { key: 'Enter' });
          expect((await prompt).button.accept).toBe(true);
        });

        it('should not accept on enter key within textarea', async () => {
          class CustomDialogBody
            extends ReactWidget
            implements Dialog.IBodyWidget<ReactWidget>
          {
            constructor() {
              super();
              this.addClass('jp-Dialog-body');
            }

            render(): JSX.Element {
              return (
                <div>
                  <textarea data-testid="dialog-textarea" />
                </div>
              );
            }

            getValue(): ReactWidget {
              return this;
            }
          }

          const body = new CustomDialogBody();
          const dialog = new Dialog({ body });
          const promptPromise = dialog.launch();

          await waitForDialog();

          const textarea = dialog.node.querySelector(
            '[data-testid="dialog-textarea"]'
          );
          expect(textarea).not.toBeNull();

          if (textarea) {
            (textarea as HTMLTextAreaElement).focus();
            simulate(textarea, 'keydown', { key: 'Enter' });
          }

          expect(dialog.isVisible).toBe(true);
          dialog.dispose();
          await promptPromise.catch(() => {});
        });

        describe('with focus in the body', () => {
          let bodyDialog: Dialog<unknown>;
          let prompt: Promise<Dialog.IResult<unknown>>;

          afterEach(async () => {
            bodyDialog.dispose();
            await prompt.catch(() => {});
          });

          const launchWithBody = async (
            body: React.ReactElement
          ): Promise<HTMLElement> => {
            bodyDialog = new Dialog({ body });
            prompt = bodyDialog.launch();
            await waitForDialog();
            const target = bodyDialog.node.querySelector<HTMLElement>(
              '[data-testid="target"]'
            )!;
            target.focus();
            return target;
          };

          // Returns whether the dialog canceled the event.
          const press = (target: HTMLElement, key: string): boolean =>
            !target.dispatchEvent(generate('keydown', { key }));

          it('should leave the enter key to a link', async () => {
            const target = await launchWithBody(
              <a href="#target" data-testid="target">
                link
              </a>
            );

            expect(press(target, 'Enter')).toBe(false);
            expect(bodyDialog.isVisible).toBe(true);
          });

          it('should leave the enter key to a button', async () => {
            const target = await launchWithBody(
              <button data-testid="target">button</button>
            );

            expect(press(target, 'Enter')).toBe(false);
            expect(bodyDialog.isVisible).toBe(true);
          });

          it('should leave the enter key to a textarea', async () => {
            const target = await launchWithBody(
              <textarea data-testid="target" />
            );

            expect(press(target, 'Enter')).toBe(false);
            expect(bodyDialog.isVisible).toBe(true);
          });

          it('should leave the enter key to a code editor', async () => {
            const target = await launchWithBody(
              <div contentEditable tabIndex={0} data-testid="target" />
            );

            expect(press(target, 'Enter')).toBe(false);
            expect(bodyDialog.isVisible).toBe(true);
          });

          it('should accept on enter key within a text input', async () => {
            const target = await launchWithBody(
              <input type="text" data-testid="target" />
            );

            expect(press(target, 'Enter')).toBe(true);
            expect((await prompt).button.accept).toBe(true);
          });

          it('should not move focus to the footer on arrow keys', async () => {
            const target = await launchWithBody(
              <button data-testid="target">button</button>
            );

            expect(press(target, 'ArrowRight')).toBe(false);
            expect(document.activeElement).toBe(target);
            expect(press(target, 'ArrowLeft')).toBe(false);
            expect(document.activeElement).toBe(target);
          });

          it('should accept on enter key sent to the dialog node', async () => {
            // As `acceptDialog()` from `@jupyterlab/testing` does.
            await launchWithBody(<div tabIndex={0} data-testid="target" />);

            simulate(bodyDialog.node, 'keydown', { key: 'Enter' });

            expect(bodyDialog.isDisposed).toBe(true);
            expect((await prompt).button.accept).toBe(true);
          });

          it('should accept on enter key sent to the dialog node with a body button focused', async () => {
            await launchWithBody(<button data-testid="target">button</button>);

            simulate(bodyDialog.node, 'keydown', { key: 'Enter' });

            expect(bodyDialog.isDisposed).toBe(true);
            expect((await prompt).button.accept).toBe(true);
          });

          it('should accept on enter key within the input of a web component', async () => {
            // Such as the <jp-search> of a FilterBox, whose <input> sits in a
            // shadow root, so that `document.activeElement` is the host.
            if (!customElements.get('test-shadow-field')) {
              customElements.define(
                'test-shadow-field',
                class extends HTMLElement {
                  constructor() {
                    super();
                    this.attachShadow({ mode: 'open' }).appendChild(
                      document.createElement('input')
                    );
                  }
                }
              );
            }
            const host = await launchWithBody(
              React.createElement('test-shadow-field', {
                'data-testid': 'target'
              })
            );
            const input = host.shadowRoot!.querySelector('input')!;
            input.focus();

            expect(
              !input.dispatchEvent(
                generate('keydown', { key: 'Enter', composed: true })
              )
            ).toBe(true);
            expect((await prompt).button.accept).toBe(true);
          });
        });

        it('should cancel the enter key on the close button', async () => {
          const closable = new Dialog({ title: 'foo', hasClose: true });
          const prompt = closable.launch();
          await waitForDialog();
          await closable.ready;
          const closeButton = closable.node.querySelector<HTMLElement>(
            '.jp-Dialog-close-button'
          )!;
          closeButton.focus();

          // Otherwise the browser passes the key on to the element that gets
          // the focus back when the dialog closes, such as the button that
          // opened it, or an editor that then gets a new line.
          const event = generate('keydown', { key: 'Enter' });
          closeButton.dispatchEvent(event);

          expect(event.defaultPrevented).toBe(true);
          closable.dispose();
          await prompt.catch(() => {});
        });

        it('should resolve with currently focused button', async () => {
          const dialog = new TestDialog({
            buttons: [
              Dialog.createButton({ label: 'first' }),
              Dialog.createButton({ label: 'second' }),
              Dialog.createButton({ label: 'third' }),
              Dialog.createButton({ label: 'fourth' })
            ],
            // focus on "first"
            defaultButton: 0
          });
          const prompt = dialog.launch();

          await waitForDialog();

          // press right arrow twice (focusing on "third")
          simulate(dialog.node, 'keydown', { key: 'ArrowRight' });
          simulate(dialog.node, 'keydown', { key: 'ArrowRight' });

          // press enter
          simulate(dialog.node, 'keydown', { key: 'Enter' });
          const promptResult = await prompt;
          expect(promptResult.button.label).toBe('third');
          dialog.dispose();
        });

        it('should cycle to the first button on a tab key', async () => {
          const prompt = dialog.launch();

          await waitForDialog();
          expect(document.activeElement!.className).toContain('jp-mod-accept');
          simulate(dialog.node, 'keydown', { key: 'Tab' });
          expect(document.activeElement!.className).toContain('jp-mod-reject');
          simulate(document.activeElement!, 'click');
          expect((await prompt).button.accept).toBe(false);
        });
      });

      describe('contextmenu', () => {
        it('should cancel context menu events', async () => {
          const prompt = dialog.launch();

          await waitForDialog();

          const canceled = !dialog.node.dispatchEvent(generate('contextmenu'));

          expect(canceled).toBe(true);
          simulate(dialog.node, 'keydown', { key: 'Escape' });
          expect((await prompt).button.accept).toBe(false);
        });
      });

      describe('click', () => {
        it('should prevent clicking outside of the content area', async () => {
          const prompt = dialog.launch();

          await waitForDialog();

          const canceled = !dialog.node.dispatchEvent(generate('click'));

          expect(canceled).toBe(true);
          dialog.resolve();
          await prompt;
        });

        it('should resolve a clicked button', async () => {
          const prompt = dialog.launch();

          await waitForDialog();
          simulate(dialog.node.querySelector('.jp-mod-reject')!, 'click');
          expect((await prompt).button.accept).toBe(false);
        });
      });

      describe('focus', () => {
        it('should focus the default button when focus leaves the dialog', async () => {
          const host = document.createElement('div');
          const target = document.createElement('div');
          target.tabIndex = 0; // Make the div element focusable
          const dialog = new TestDialog({ host });

          document.body.appendChild(target);
          document.body.appendChild(host);
          target.focus();
          expect(document.activeElement).toBe(target);

          const prompt = dialog.launch();

          await waitForDialog();
          simulate(target, 'focus');
          expect(document.activeElement).not.toBe(target);
          expect(document.activeElement!.className).toContain('jp-mod-accept');
          dialog.resolve();
          await prompt;
          dialog.dispose();
        });

        it('should focus the primary element when focus leaves the dialog', async () => {
          // Reproduces the case where a dialog with an input (e.g.
          // "Open from Path…") is opened from the Command Palette: the palette
          // steals focus back, and the dialog must redirect focus to the input,
          // not the default accept button.
          const host = document.createElement('div');
          const target = document.createElement('div');
          target.tabIndex = 0;
          const body = (
            <div>
              <input type={'text'} />
            </div>
          );
          const dialog = new TestDialog({
            host,
            body,
            focusNodeSelector: 'input'
          });

          document.body.appendChild(target);
          document.body.appendChild(host);
          target.focus();
          expect(document.activeElement).toBe(target);

          const prompt = dialog.launch();

          await waitForDialog();
          await dialog.ready;
          expect(document.activeElement!.localName).toBe('input');

          simulate(target, 'focus');
          expect(document.activeElement).not.toBe(target);
          expect(document.activeElement!.localName).toBe('input');
          expect(document.activeElement!.className).not.toContain(
            'jp-mod-accept'
          );
          dialog.resolve();
          await prompt;
          dialog.dispose();
          document.body.removeChild(target);
          document.body.removeChild(host);
        });
      });
    });

    describe('#onAfterAttach()', () => {
      it('should attach event listeners', async () => {
        Widget.attach(dialog, document.body);
        await dialog.ready;
        expect(dialog.methods).toContain('onAfterAttach');
        ['keydown', 'contextmenu', 'click', 'focus'].forEach(event => {
          simulate(dialog.node, event);
          expect(dialog.events).toContain(event);
        });
      });

      it('should focus the default button', () => {
        Widget.attach(dialog, document.body);
        expect(document.activeElement!.className).toContain('jp-mod-accept');
      });

      it('should focus the primary element', async () => {
        const body = (
          <div>
            <input type={'text'} />
          </div>
        );

        const dialog = new TestDialog({ body, focusNodeSelector: 'input' });
        Widget.attach(dialog, document.body);
        await dialog.ready;
        expect(document.activeElement!.localName).toBe('input');
        dialog.dispose();
      });
    });

    describe('#onAfterDetach()', () => {
      it('should remove event listeners', () => {
        Widget.attach(dialog, document.body);
        Widget.detach(dialog);
        expect(dialog.methods).toContain('onAfterDetach');
        dialog.events = [];
        ['keydown', 'contextmenu', 'click', 'focus'].forEach(event => {
          simulate(dialog.node, event);
          expect(dialog.events).not.toContain(event);
        });
      });

      it('should return focus to the original focused element', () => {
        const input = document.createElement('input');

        document.body.appendChild(input);
        input.focus();
        Widget.attach(dialog, document.body);
        Widget.detach(dialog);
        expect(document.activeElement).toBe(input);
        document.body.removeChild(input);
      });
    });

    describe('#onCloseRequest()', () => {
      it('should reject an existing promise', async () => {
        const prompt = dialog.launch();

        await waitForDialog();
        dialog.close();
        expect((await prompt).button.accept).toBe(false);
      });
    });

    describe('.defaultRenderer', () => {
      it('should be an instance of a Renderer', () => {
        expect(Dialog.defaultRenderer).toBeInstanceOf(Dialog.Renderer);
      });
    });

    describe('.Renderer', () => {
      const renderer = Dialog.defaultRenderer;

      const checkbox: Dialog.ICheckbox = {
        label: 'foo',
        caption: 'hello',
        className: 'baz',
        checked: false
      };

      const data: Dialog.IButton = {
        ariaLabel: 'ariafoo',
        label: 'foo',
        iconClass: 'bar',
        iconLabel: 'foo',
        caption: 'hello',
        className: 'baz',
        accept: false,
        displayType: 'warn',
        actions: []
      };

      describe('#createHeader()', () => {
        it('should create the header of the dialog', () => {
          const widget = renderer.createHeader('foo');

          expect(widget.hasClass('jp-Dialog-header')).toBe(true);
        });
      });

      describe('#createBody()', () => {
        it('should create the body from a string', () => {
          const widget = renderer.createBody('foo');

          expect(widget.hasClass('jp-Dialog-body')).toBe(true);
          expect(widget.node.firstChild!.textContent).toBe('foo');
        });

        it('should create the body from a virtual node', async () => {
          const vnode = (
            <div>
              <input type={'text'} />
              <select>
                <option value={'foo'}>foo</option>
              </select>
              <button />
            </div>
          );
          const widget = renderer.createBody(vnode);
          Widget.attach(widget, document.body);
          await (widget as ReactWidget).renderPromise;

          const button = widget.node.querySelector('button')!;
          const input = widget.node.querySelector('input')!;
          const select = widget.node.querySelector('select')!;

          expect(button.className).toContain('jp-mod-styled');
          expect(input.className).toContain('jp-mod-styled');
          expect(select.className).toContain('jp-mod-styled');
          widget.dispose();
        });

        it('should create the body from a widget', () => {
          const body = new Widget();

          renderer.createBody(body);
          expect(body.hasClass('jp-Dialog-body')).toBe(true);
        });
      });

      describe('#createFooter()', () => {
        it('should create the footer of the dialog', () => {
          const buttons = [Dialog.okButton, { label: 'foo' }];
          const nodes = buttons.map(button => {
            return renderer.createButtonNode(button as Dialog.IButton);
          });
          const footer = renderer.createFooter(nodes, null);
          const buttonNodes = footer.node.querySelectorAll('button');

          expect(footer.hasClass('jp-Dialog-footer')).toBe(true);
          expect(footer.node.contains(nodes[0])).toBe(true);
          expect(footer.node.contains(nodes[1])).toBe(true);
          expect(buttonNodes.length).toBeGreaterThan(0);
          for (const node of buttonNodes) {
            expect(node.className).toContain('jp-mod-styled');
          }
        });

        it('should create the footer of the dialog with checkbox', () => {
          const buttons = [
            Dialog.okButton(),
            Dialog.createButton({ label: 'foo' })
          ];
          const nodes = buttons.map((button: Dialog.IButton) => {
            return renderer.createButtonNode(button);
          });
          const cboxNode = renderer.createCheckboxNode(checkbox);
          const footer = renderer.createFooter(nodes, cboxNode);
          expect(footer.node.contains(cboxNode)).toBe(true);
        });
      });

      describe('#createButtonNode()', () => {
        it('should create a button node for the dialog', () => {
          const node = renderer.createButtonNode(data);
          expect(node.className).toContain('jp-Dialog-button');
          expect(node.querySelector('.jp-Dialog-buttonIcon')).toBeTruthy();
          expect(node.querySelector('.jp-Dialog-buttonLabel')).toBeTruthy();
        });
      });

      describe('#createCheckboxNode()', () => {
        it('should create a checkbox node for the dialog', () => {
          const node = renderer.createCheckboxNode(checkbox);
          expect(node.className).toContain('jp-Dialog-checkbox');
          expect(node.tagName).toEqual('LABEL');
          expect(node.querySelector('input')?.type).toEqual('checkbox');
        });
      });

      describe('#renderIcon()', () => {
        it('should render an icon element for a dialog item', () => {
          const node = renderer.renderIcon(data);
          expect(node.className).toContain('jp-Dialog-buttonIcon');
          expect(node.textContent).toBe('foo');
        });
      });

      describe('#createItemClass()', () => {
        it('should create the class name for the button', () => {
          const value = renderer.createItemClass(data);
          expect(value).toContain('jp-Dialog-button');
          expect(value).toContain('jp-mod-reject');
          expect(value).toContain(data.className);
        });
      });

      describe('#createIconClass()', () => {
        it('should create the class name for the button icon', () => {
          const value = renderer.createIconClass(data);
          expect(value).toContain('jp-Dialog-buttonIcon');
          expect(value).toContain(data.iconClass);
        });
      });

      describe('#renderLabel()', () => {
        it('should render a label element for a button', () => {
          const node = renderer.renderLabel(data);
          expect(node.className).toBe('jp-Dialog-buttonLabel');
          expect(node.title).toBe(data.caption);
          expect(node.textContent).toBe(data.label);
        });
      });
    });
  });

  describe('showDialog()', () => {
    it('should accept zero arguments', async () => {
      const dialog = showDialog();

      await dismissDialog();
      expect((await dialog).button.accept).toBe(false);
    });

    it('should accept dialog options', async () => {
      const node = document.createElement('div');

      document.body.appendChild(node);

      const prompt = showDialog({
        title: 'foo',
        body: 'Hello',
        host: node,
        defaultButton: 0,
        buttons: [Dialog.cancelButton(), Dialog.okButton()]
      });

      await acceptDialog();

      const result = await prompt;

      expect(result.button.accept).toBe(false);
      expect(result.isChecked).toBe(null);
      expect(result.value).toBe(null);
      document.body.removeChild(node);
    });

    it('should accept a skipQueue option', async () => {
      const node1 = document.createElement('div');
      const node2 = document.createElement('div');
      document.body.appendChild(node1);
      document.body.appendChild(node2);

      const prompt1 = showDialog({
        title: 'foo1',
        body: 'Hello 1',
        host: node1,
        buttons: [Dialog.cancelButton(), Dialog.okButton()]
      });

      await waitForDialog(node1);

      const prompt2 = showDialog({
        title: 'foo2',
        body: 'Hello 2',
        host: node2,
        buttons: [Dialog.cancelButton(), Dialog.okButton()],
        skipQueue: true
      });

      await waitForDialog(node2);

      expect(node1.children.length).toBe(1);
      expect(node2.children.length).toBe(1);

      await acceptDialog(node2);
      const result2 = await prompt2;
      expect(result2.button.accept).toBe(true);

      await acceptDialog(node1);
      const result1 = await prompt1;
      expect(result1.button.accept).toBe(true);

      document.body.removeChild(node1);
      document.body.removeChild(node2);
    });

    it('should keep trapping focus in an open dialog while another is queued behind it', async () => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const outside = document.createElement('div');
      outside.tabIndex = 0;
      document.body.appendChild(outside);

      const prompt1 = showDialog({ title: 'first', host });
      await waitForDialog(host);

      // Queued behind the first dialog; not yet attached.
      const prompt2 = showDialog({ title: 'second', host });

      expect(host.getElementsByClassName('jp-Dialog').length).toBe(1);

      outside.focus();
      simulate(outside, 'focus');
      expect(document.activeElement).not.toBe(outside);
      expect(
        host
          .getElementsByClassName('jp-Dialog')[0]
          .contains(document.activeElement)
      ).toBe(true);

      await acceptDialog(host);
      await prompt1;
      await waitForDialog(host);
      await acceptDialog(host);
      await prompt2;

      document.body.removeChild(outside);
      document.body.removeChild(host);
    });

    it('should restore the focus trap on the remaining dialog after a skipQueue confirmation closes, even while another dialog is queued', async () => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const outside = document.createElement('div');
      outside.tabIndex = 0;
      document.body.appendChild(outside);

      const prompt1 = showDialog({ title: 'picker', host });
      await waitForDialog(host);

      const prompt2 = showDialog({ title: 'confirm', host, skipQueue: true });
      await waitForDialog(host);

      // Queued behind the picker; not yet attached.
      const prompt3 = showDialog({ title: 'third', host });

      let dialogNodes = host.getElementsByClassName('jp-Dialog');
      expect(dialogNodes.length).toBe(2);
      const confirmNode = dialogNodes[1] as HTMLElement;

      outside.focus();
      simulate(outside, 'focus');
      expect(confirmNode.contains(document.activeElement)).toBe(true);

      // Escape dismisses only the topmost (confirmation) dialog.
      simulate(confirmNode, 'keydown', { key: 'Escape' });
      await prompt2;

      dialogNodes = host.getElementsByClassName('jp-Dialog');
      expect(dialogNodes.length).toBe(1);
      const pickerNode = dialogNodes[0] as HTMLElement;

      outside.focus();
      simulate(outside, 'focus');
      expect(pickerNode.contains(document.activeElement)).toBe(true);

      await acceptDialog(host);
      await prompt1;
      await waitForDialog(host);
      await acceptDialog(host);
      await prompt3;

      document.body.removeChild(outside);
      document.body.removeChild(host);
    });

    it('should keep a skipQueue dialog on top of a normal dialog launched immediately before it', async () => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const outside = document.createElement('div');
      outside.tabIndex = 0;
      document.body.appendChild(outside);

      // The normal dialog attaches from a pending promise callback, while the
      // confirmation attaches synchronously.
      const prompt1 = showDialog({
        title: 'picker',
        body: 'picker body',
        host
      });
      const prompt2 = showDialog({
        title: 'confirm',
        body: 'confirm body',
        host,
        skipQueue: true
      });

      await waitForDialog(host);

      let dialogNodes = host.getElementsByClassName('jp-Dialog');
      expect(dialogNodes.length).toBe(1);
      const confirmNode = dialogNodes[0] as HTMLElement;
      expect(confirmNode.textContent).toContain('confirm body');

      outside.focus();
      simulate(outside, 'focus');
      expect(confirmNode.contains(document.activeElement)).toBe(true);

      simulate(confirmNode, 'keydown', { key: 'Escape' });
      await prompt2;

      // The queued dialog is only shown once the confirmation is closed.
      await waitForDialog(host);
      dialogNodes = host.getElementsByClassName('jp-Dialog');
      expect(dialogNodes.length).toBe(1);
      expect(dialogNodes[0].textContent).toContain('picker body');

      await acceptDialog(host);
      await prompt1;

      document.body.removeChild(outside);
      document.body.removeChild(host);
    });

    it('should keep a skipQueue dialog on top of a normal dialog launched a microtask earlier', async () => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const outside = document.createElement('div');
      outside.tabIndex = 0;
      document.body.appendChild(outside);

      const prompt1 = showDialog({
        title: 'picker',
        body: 'picker body',
        host
      });
      // The normal dialog attaches from a microtask continuation, so a
      // confirmation launched in between must still stack above it.
      await Promise.resolve();
      const prompt2 = showDialog({
        title: 'confirm',
        body: 'confirm body',
        host,
        skipQueue: true
      });

      await waitForDialog(host);

      const dialogNodes = host.getElementsByClassName('jp-Dialog');
      expect(dialogNodes.length).toBe(2);
      expect(dialogNodes[0].textContent).toContain('picker body');
      expect(dialogNodes[1].textContent).toContain('confirm body');

      const confirmNode = dialogNodes[1] as HTMLElement;
      outside.focus();
      simulate(outside, 'focus');
      expect(confirmNode.contains(document.activeElement)).toBe(true);

      simulate(confirmNode, 'keydown', { key: 'Escape' });
      await prompt2;

      await acceptDialog(host);
      await prompt1;

      document.body.removeChild(outside);
      document.body.removeChild(host);
    });

    it('should accept a virtualdom body', async () => {
      const body = (
        <div>
          <input />
          <select />
        </div>
      );
      const prompt = showDialog({ body });

      await acceptDialog();

      const result = await prompt;

      expect(result.button.accept).toBe(true);
      expect(result.value).toBe(null);
    });

    it('should accept a widget body', async () => {
      const prompt = showDialog({ body: new Widget() });

      await acceptDialog();

      const result = await prompt;

      expect(result.button.accept).toBe(true);
      expect(result.value).toBe(null);
    });

    it('should give the value from the widget', async () => {
      const prompt = showDialog({ body: new ValueWidget() });

      await acceptDialog();

      const result = await prompt;

      expect(result.button.accept).toBe(true);
      expect(result.value).toBe('foo');
    });

    it('should reject the promise when getValue() throws', async () => {
      const prompt = showDialog({ body: new ThrowingValueWidget() });

      await waitForDialog();

      // Click the accept button, which will trigger _resolve → getValue() → throws
      await acceptDialog();

      await expect(prompt).rejects.toThrow('getValue() failed');
    });

    it('should not create a close button by default', async () => {
      const node = document.createElement('div');

      document.body.appendChild(node);

      const prompt = showDialog({
        title: 'foo',
        body: 'Hello',
        host: node,
        defaultButton: 0,
        buttons: [Dialog.cancelButton(), Dialog.okButton()]
      });

      await waitForDialog();

      expect(node.querySelector('.jp-Dialog-close-button')).toBeFalsy();

      await acceptDialog();

      const result = await prompt;

      expect(result.button.accept).toBe(false);
      expect(result.button.actions).toEqual([]);
      expect(result.value).toBe(null);

      document.body.removeChild(node);
    });

    it('should create a close button', async () => {
      const node = document.createElement('div');

      document.body.appendChild(node);

      const prompt = showDialog({
        title: 'foo',
        body: 'Hello',
        host: node,
        defaultButton: 0,
        buttons: [Dialog.cancelButton(), Dialog.okButton()],
        hasClose: true
      });

      await waitForDialog();

      expect(node.querySelector('.jp-Dialog-close-button')).toBeTruthy();

      await acceptDialog();

      const result = await prompt;

      expect(result.button.accept).toBe(false);
      expect(result.button.actions).toEqual([]);
      expect(result.value).toBe(null);

      document.body.removeChild(node);
    });

    it('should accept the dialog reload options', async () => {
      const node = document.createElement('div');

      document.body.appendChild(node);

      const prompt = showDialog({
        title: 'foo',
        body: 'Hello',
        host: node,
        defaultButton: 0,
        buttons: [
          Dialog.cancelButton({ actions: ['reload'] }),
          Dialog.okButton()
        ],
        hasClose: true
      });

      await acceptDialog();

      const result = await prompt;

      expect(result.button.accept).toBe(false);
      expect(result.button.actions).toEqual(['reload']);
      expect(result.value).toBe(null);
      document.body.removeChild(node);
    });

    it('should accept checkbox options', async () => {
      const node = document.createElement('div');

      document.body.appendChild(node);

      const prompt = showDialog({
        title: 'foo',
        body: 'Hello',
        host: node,
        defaultButton: 0,
        buttons: [Dialog.cancelButton(), Dialog.okButton()],
        checkbox: {
          label: 'foo',
          caption: 'bar',
          className: 'baz'
        }
      });

      await acceptDialog();

      const result = await prompt;

      expect(result.button.accept).toBe(false);
      expect(result.isChecked).toBe(false);
      expect(result.value).toBe(null);
      document.body.removeChild(node);
    });

    it('should accept checkbox checked state', async () => {
      const node = document.createElement('div');

      document.body.appendChild(node);

      const prompt = showDialog({
        title: 'foo',
        body: 'Hello',
        host: node,
        defaultButton: 0,
        buttons: [Dialog.cancelButton(), Dialog.okButton()],
        checkbox: {
          label: 'foo',
          caption: 'bar',
          className: 'baz',
          checked: true
        }
      });

      await acceptDialog();

      const result = await prompt;

      expect(result.button.accept).toBe(false);
      expect(result.isChecked).toBe(true);
      expect(result.value).toBe(null);
      document.body.removeChild(node);
    });

    it('should return the checkbox state', async () => {
      const node = document.createElement('div');

      document.body.appendChild(node);

      const prompt = showDialog({
        title: 'foo',
        body: 'Hello',
        host: node,
        defaultButton: 0,
        buttons: [Dialog.cancelButton(), Dialog.okButton()],
        checkbox: {
          label: 'foo',
          caption: 'bar',
          className: 'baz'
        }
      });

      await waitForDialog();

      node.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();

      await acceptDialog();

      const result = await prompt;

      expect(result.button.accept).toBe(false);
      expect(result.isChecked).toBe(true);
      expect(result.value).toBe(null);
      document.body.removeChild(node);
    });
  });
});
