// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { Terminal as TerminalNS } from '@jupyterlab/services';
import { TerminalManager } from '@jupyterlab/services';
import { framePromise, JupyterServer, testEmission } from '@jupyterlab/testing';
import type { Message } from '@lumino/messaging';
import { MessageLoop } from '@lumino/messaging';
import { Widget } from '@lumino/widgets';
import { Terminal } from '../src';

const server = new JupyterServer();

beforeAll(async () => {
  await server.start();
}, 30000);

afterAll(async () => {
  await server.shutdown();
});

class LogTerminal extends Terminal {
  methods: string[] = [];

  protected onAfterAttach(msg: Message): void {
    super.onAfterAttach(msg);
    this.methods.push('onAfterAttach');
  }

  protected onAfterShow(msg: Message): void {
    super.onAfterShow(msg);
    this.methods.push('onAfterShow');
  }

  protected onResize(msg: Widget.ResizeMessage): void {
    super.onResize(msg);
    this.methods.push('onResize');
  }

  protected onUpdateRequest(msg: Message): void {
    super.onUpdateRequest(msg);
    this.methods.push('onUpdateRequest');
  }

  protected onFitRequest(msg: Message): void {
    super.onFitRequest(msg);
    this.methods.push('onFitRequest');
  }

  protected onActivateRequest(msg: Message): void {
    super.onActivateRequest(msg);
    this.methods.push('onActivateRequest');
  }
}

describe('terminal/index', () => {
  describe('Terminal', () => {
    let widget: LogTerminal;
    let session: TerminalNS.ITerminalConnection;
    let manager: TerminalManager;

    beforeAll(async () => {
      manager = new TerminalManager();
      session = await manager.startNew();
    });

    beforeEach(() => {
      widget = new LogTerminal(session, { autoFit: false });
      Widget.attach(widget, document.body);
      return framePromise();
    }, 30000);

    afterEach(() => {
      widget.dispose();
    });

    describe('#constructor()', () => {
      it('should create a terminal widget', () => {
        expect(widget).toBeInstanceOf(Terminal);
      });

      it('should preserve a restored title until the terminal sets a new one', async () => {
        const restoredSession = await manager.startNew();
        const restored = new Terminal(restoredSession, {
          autoFit: false,
          initialTitle: 'Restored title'
        });
        try {
          await restored.ready;
          if (restoredSession.connectionStatus !== 'connected') {
            await testEmission(restoredSession.connectionStatusChanged, {
              find: (_, status) => status === 'connected'
            });
          }
          expect(restored.title.label).toBe('Restored title');

          const title = `Terminal ${restoredSession.name}`;
          const changed = testEmission(restored.title.changed, {
            find: sender => sender.label === title
          });
          restoredSession.send({
            type: 'stdin',
            content: [`printf '\\033]2;${title}\\007'\r`]
          });
          await changed;
          expect(restored.title.label).toBe(title);
        } finally {
          restored.dispose();
          await restoredSession.shutdown();
        }
      });
    });

    describe('#session', () => {
      it('should be the constructor value', () => {
        expect(widget.session).toBe(session);
      });

      it('should set the title when ready', async () => {
        if (session.connectionStatus !== 'connected') {
          await testEmission(session.connectionStatusChanged, {
            find: (_, status) => status === 'connected'
          });
        }
        expect(widget.title.label).toContain(session.name);
      });
    });

    describe('#fontSize', () => {
      it('should be 13 by default', () => {
        expect(widget.getOption('fontSize')).toBe(13);
      });

      it('should trigger an update request', async () => {
        widget.setOption('fontSize', 14);
        expect(widget.getOption('fontSize')).toBe(14);
        await framePromise();
        expect(widget.methods).toContain('onUpdateRequest');
      });
    });

    describe('#scrollback', () => {
      it('should be 1000 by default', () => {
        expect(widget.getOption('scrollback')).toBe(1000);
      });
    });

    describe('#theme', () => {
      it('should be set to inherit by default', () => {
        expect(widget.getOption('theme')).toBe('inherit');
      });

      it('should be light if we change it', () => {
        widget.setOption('theme', 'light');
        expect(widget.getOption('theme')).toBe('light');
      });
    });

    describe('#getXTermTheme()', () => {
      let getContext: jest.SpyInstance | null = null;

      afterEach(() => {
        document.body.style.removeProperty('--jp-layout-color0');
        // restoreAllMocks() would also reset the jest-canvas-mock implementation.
        getContext?.mockRestore();
        getContext = null;
      });

      it('should use the dark match color on a dark background', () => {
        document.body.style.setProperty('--jp-layout-color0', '#111');
        expect(widget.getXTermTheme().activeMatchBackground).toBe('#F57F17');
      });

      it('should use the light match color on a light background', () => {
        document.body.style.setProperty('--jp-layout-color0', 'white');
        expect(widget.getXTermTheme().activeMatchBackground).toBe('#ffee58');
      });

      it('should use the light match color on an invalid background', () => {
        document.body.style.setProperty('--jp-layout-color0', 'not-a-color');
        expect(widget.getXTermTheme().activeMatchBackground).toBe('#ffee58');
      });

      it('should use the dark match color on a dark oklch() background', () => {
        // Readbacks of Chromium 156, which keeps the syntax of `oklch()`.
        const readBack: Record<string, string> = {
          'oklch(0.2 0.02 260)': 'oklch(0.2 0.02 260)',
          'color-mix(in srgb, oklch(0.2 0.02 260), oklch(0.2 0.02 260))':
            'color(srgb 0.0655375 0.0872024 0.122366)'
        };
        let fillStyle = '#000000';
        const context = {
          get fillStyle() {
            return fillStyle;
          },
          set fillStyle(value: string) {
            // Browsers ignore a color that they do not accept.
            if (value in readBack) {
              fillStyle = readBack[value];
            } else if (/^#[0-9a-f]{6}$/i.test(value)) {
              fillStyle = value.toLowerCase();
            }
          }
        };
        getContext = jest
          .spyOn(HTMLCanvasElement.prototype, 'getContext')
          .mockReturnValue(context as unknown as RenderingContext);
        document.body.style.setProperty(
          '--jp-layout-color0',
          'oklch(0.2 0.02 260)'
        );
        expect(widget.getXTermTheme().activeMatchBackground).toBe('#F57F17');
      });
    });

    describe('#dispose()', () => {
      it('should dispose of the resources used by the widget', () => {
        expect(widget.isDisposed).toBe(false);
        widget.dispose();
        expect(widget.isDisposed).toBe(true);
        widget.dispose();
        expect(widget.isDisposed).toBe(true);
      });
    });

    describe('#refresh()', () => {
      it('should refresh the widget', async () => {
        await expect(widget.refresh()).resolves.not.toThrow();
      });
    });

    describe('#contextMenuLink', () => {
      it('should be null by default', () => {
        expect(widget.contextMenuLink).toBeNull();
      });

      it('should stay null when the context menu is opened away from a link', () => {
        widget.node.dispatchEvent(
          new MouseEvent('contextmenu', { bubbles: true })
        );
        expect(widget.contextMenuLink).toBeNull();
      });
    });

    describe('#processMessage()', () => {
      it('should handle fit requests', () => {
        widget.processMessage(Widget.Msg.FitRequest);
        expect(widget.methods).toContain('onFitRequest');
      });
    });

    describe('#onAfterAttach()', () => {
      it('should post an update request', async () => {
        Widget.detach(widget);
        Widget.attach(widget, document.body);
        await framePromise();
        expect(widget.methods).toContain('onUpdateRequest');
      });
    });

    describe('#onAfterShow()', () => {
      it('should post an update request', async () => {
        widget.hide();
        Widget.detach(widget);
        Widget.attach(widget, document.body);
        await framePromise();
        widget.methods = [];
        widget.show();
        await framePromise();
        expect(widget.methods).toContain('onUpdateRequest');
      });
    });

    describe('#onResize()', () => {
      it('should trigger an update request', async () => {
        const msg = Widget.ResizeMessage.UnknownSize;
        MessageLoop.sendMessage(widget, msg);
        expect(widget.methods).toContain('onResize');
        await framePromise();
        expect(widget.methods).toContain('onUpdateRequest');
      });
    });

    describe('#onUpdateRequest()', () => {
      it('should attach the terminal', () => {
        Widget.detach(widget);
        Widget.attach(widget, document.body);
        MessageLoop.sendMessage(widget, Widget.Msg.UpdateRequest);
        expect(widget.methods).toContain('onUpdateRequest');
        expect(widget.node.querySelector('.jp-Terminal-body')).not.toBeNull();
      });
    });

    describe('#onFitRequest', () => {
      it('should send a resize request', () => {
        MessageLoop.sendMessage(widget, Widget.Msg.FitRequest);
        expect(widget.methods).toContain('onResize');
      });
    });

    describe('#onActivateRequest', () => {
      it('should focus the terminal element', () => {
        Widget.detach(widget);
        Widget.attach(widget, document.body);
        expect(widget.node.contains(document.activeElement)).toBe(false);
        MessageLoop.sendMessage(widget, Widget.Msg.ActivateRequest);
        expect(widget.methods).toContain('onActivateRequest');
        expect(widget.node.contains(document.activeElement)).toBe(true);
      });
    });
  });
});
