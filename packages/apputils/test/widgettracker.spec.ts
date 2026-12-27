// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { WidgetTracker } from '@jupyterlab/apputils';
import { type IRestorable, StateDB } from '@jupyterlab/statedb';
import { signalToPromise, testEmission } from '@jupyterlab/testing';
import { CommandRegistry } from '@lumino/commands';
import { PromiseDelegate } from '@lumino/coreutils';
import { Panel, Widget } from '@lumino/widgets';
import { simulate } from 'simulate-event';

const namespace = 'widget-tracker-test';

class TestTracker<T extends Widget> extends WidgetTracker<T> {
  methods: string[] = [];

  protected onCurrentChanged(widget: T): void {
    super.onCurrentChanged(widget);
    this.methods.push('onCurrentChanged');
  }
}

function createWidget(): Widget {
  const widget = new Widget({ node: document.createElement('button') });
  widget.node.style.minHeight = '20px';
  widget.node.style.minWidth = '20px';
  widget.node.tabIndex = 0;
  widget.node.textContent = 'Test Button';
  return widget;
}

function focus(widget: Widget): void {
  widget.node.focus();
  simulate(widget.node, 'focus');
}

describe('@jupyterlab/apputils', () => {
  describe('WidgetTracker', () => {
    let tracker: WidgetTracker;

    beforeEach(() => {
      tracker = new WidgetTracker({ namespace });
    });

    afterEach(() => {
      tracker.dispose();
    });

    describe('#constructor()', () => {
      it('should create an WidgetTracker', () => {
        expect(tracker).toBeInstanceOf(WidgetTracker);
      });
    });

    it('should not install message hooks if disposed while adding a widget', async () => {
      const widget = createWidget();
      const adding = tracker.add(widget);

      tracker.dispose();
      expect(tracker.isDisposed).toBe(true);
      await adding;

      expect((tracker as any)._messageHooks.size).toBe(0);
      widget.dispose();
    });

    it('should not install message hooks if widget is disposed while adding', async () => {
      const widget = createWidget();
      const adding = tracker.add(widget);

      widget.dispose();
      await adding;

      expect((tracker as any)._messageHooks.size).toBe(0);
    });

    it('should not add widgets after the tracker is disposed', async () => {
      const disposedTracker = new WidgetTracker({ namespace });
      disposedTracker.dispose();
      const widget = createWidget();

      await disposedTracker.add(widget);

      expect(disposedTracker.size).toBe(0);
      expect((disposedTracker as any)._focusTracker.has(widget)).toBe(false);
      widget.dispose();
    });

    describe('#currentChanged', () => {
      let widget: Widget;
      let widget2: Widget;

      beforeEach(() => {
        widget = createWidget();
        widget2 = createWidget();
      });

      afterEach(() => {
        widget.dispose();
        widget2.dispose();
      });

      it('should emit for the first added widget', async () => {
        const promise = signalToPromise(tracker.currentChanged);
        void tracker.add(widget);
        await expect(promise).resolves.not.toThrow();
      });

      it('should emit when a widget is added and there is another widget that does not have focus', async () => {
        await tracker.add(widget);
        const promise = signalToPromise(tracker.currentChanged);
        await tracker.add(widget2);
        await expect(promise).resolves.not.toThrow();
      });

      it('should not emit when a widget is added and there is another widget that has focus', async () => {
        Widget.attach(widget, document.body);
        focus(widget);
        await tracker.add(widget);
        let called = false;
        tracker.currentChanged.connect(() => {
          called = true;
        });
        await tracker.add(widget2);
        expect(called).toBe(false);
      });

      it('should emit when the focus changes', async () => {
        Widget.attach(widget, document.body);
        Widget.attach(widget2, document.body);
        focus(widget);
        await tracker.add(widget);
        await tracker.add(widget2);
        const promise = signalToPromise(tracker.currentChanged);
        focus(widget2);
        await expect(promise).resolves.not.toThrow();
      });
    });

    describe('#widgetAdded', () => {
      let widget: Widget;
      let widget2: Widget;

      beforeEach(() => {
        widget = createWidget();
        widget2 = createWidget();
      });

      afterEach(() => {
        widget.dispose();
        widget2.dispose();
      });

      it('should emit when a widget has been added', async () => {
        const promise = signalToPromise(tracker.widgetAdded);

        await tracker.add(widget);

        const [sender, args] = await promise;

        expect(sender).toBe(tracker);
        expect(args).toBe(widget);
      });

      it('should not emit when a widget has been injected', async () => {
        let total = 0;
        const promise = testEmission(tracker.currentChanged, {
          find: () => {
            return total === 1;
          }
        });

        tracker.widgetAdded.connect(() => {
          total++;
        });
        void tracker.add(widget);
        void tracker.inject(widget2);
        Widget.attach(widget2, document.body);
        focus(widget2);
        Widget.detach(widget2);
        await expect(promise).resolves.not.toThrow();
      });
    });

    describe('#currentWidget', () => {
      it('should default to null', () => {
        expect(tracker.currentWidget).toBeNull();
      });

      it('should be updated when a widget is added', async () => {
        const widget = createWidget();

        await tracker.add(widget);
        expect(tracker.currentWidget).toBe(widget);
        widget.dispose();
      });

      it('should keep a visible widget current when a hidden widget is added', async () => {
        const panel = new Panel();
        const visibleWidget = createWidget();
        const hiddenWidget = createWidget();
        panel.addWidget(visibleWidget);
        Widget.attach(panel, document.body);
        hiddenWidget.hide();

        await tracker.add(visibleWidget);
        await tracker.add(hiddenWidget);

        expect(tracker.currentWidget).toBe(visibleWidget);
        panel.dispose();
        hiddenWidget.dispose();
      });

      it('should follow visible widgets when they are shown and hidden', async () => {
        const panel = new Panel();
        const widget0 = createWidget();
        const widget1 = createWidget();
        const widget2 = createWidget();
        widget0.hide();
        widget1.hide();
        widget2.hide();
        panel.addWidget(widget0);
        panel.addWidget(widget1);
        panel.addWidget(widget2);
        Widget.attach(panel, document.body);

        await tracker.add(widget0);
        await tracker.add(widget1);
        await tracker.add(widget2);
        widget0.show();
        expect(tracker.currentWidget).toBe(widget0);
        widget1.show();
        expect(tracker.currentWidget).toBe(widget1);
        widget2.show();
        expect(tracker.currentWidget).toBe(widget2);
        widget2.hide();
        expect(tracker.currentWidget).toBe(widget1);

        panel.dispose();
      });

      it('should select a newly added visible widget when the focused widget is hidden', async () => {
        const panel = new Panel();
        const first = createWidget();
        const second = createWidget();
        panel.addWidget(first);
        panel.addWidget(second);
        Widget.attach(panel, document.body);

        try {
          await tracker.add(first);
          focus(first);
          first.hide();
          await tracker.add(second);

          expect(tracker.currentWidget).toBe(second);
        } finally {
          panel.dispose();
        }
      });

      it('should prefer a shown widget when the previously focused widget is hidden', async () => {
        const panel = new Panel();
        const defaultWidget = createWidget();
        const customDriveWidget = createWidget();
        defaultWidget.hide();
        customDriveWidget.hide();
        panel.addWidget(defaultWidget);
        panel.addWidget(customDriveWidget);
        Widget.attach(panel, document.body);

        await tracker.add(defaultWidget);
        await tracker.add(customDriveWidget);
        customDriveWidget.show();
        focus(customDriveWidget);
        expect(tracker.currentWidget).toBe(customDriveWidget);

        customDriveWidget.hide();
        defaultWidget.show();

        expect(tracker.currentWidget).toBe(defaultWidget);
        panel.dispose();
      });

      it('should be updated when a widget is focused', async () => {
        const panel = new Panel();
        const widget0 = createWidget();
        const widget1 = createWidget();

        await tracker.add(widget0);
        await tracker.add(widget1);
        panel.addWidget(widget0);
        panel.addWidget(widget1);
        Widget.attach(panel, document.body);
        expect(tracker.currentWidget).toBe(widget1);
        focus(widget0);
        expect(tracker.currentWidget).toBe(widget0);
        panel.dispose();
        widget0.dispose();
        widget1.dispose();
      });

      it('should revert to last added widget on widget disposal', async () => {
        const one = createWidget();
        const two = createWidget();

        await tracker.add(one);
        await tracker.add(two);
        focus(one);
        focus(two);
        expect(tracker.currentWidget).toBe(two);
        two.dispose();
        expect(tracker.currentWidget).toBe(one);
        one.dispose();
      });

      it('should preserve the tracked widget on widget disposal', () => {
        const panel = new Panel();
        const widgets = [createWidget(), createWidget(), createWidget()];

        widgets.forEach(widget => {
          void tracker.add(widget);
          panel.addWidget(widget);
        });
        Widget.attach(panel, document.body);

        focus(widgets[0]);
        expect(tracker.currentWidget).toBe(widgets[0]);

        let called = false;
        tracker.currentChanged.connect(() => {
          called = true;
        });
        widgets[2].dispose();
        expect(tracker.currentWidget).toBe(widgets[0]);
        expect(called).toBe(false);
        panel.dispose();
        widgets.forEach(widget => {
          widget.dispose();
        });
      });

      it('should select the previously added widget on widget disposal', () => {
        const panel = new Panel();
        const widgets = [createWidget(), createWidget(), createWidget()];

        Widget.attach(panel, document.body);
        widgets.forEach(widget => {
          void tracker.add(widget);
          panel.addWidget(widget);
          focus(widget);
        });

        let called = false;
        tracker.currentChanged.connect(() => {
          called = true;
        });
        widgets[2].dispose();
        expect(tracker.currentWidget).toBe(widgets[1]);
        expect(called).toBe(true);
        panel.dispose();
        widgets.forEach(widget => {
          widget.dispose();
        });
      });
    });

    describe('#isDisposed', () => {
      it('should test whether the tracker is disposed', () => {
        expect(tracker.isDisposed).toBe(false);
        tracker.dispose();
        expect(tracker.isDisposed).toBe(true);
      });
    });

    describe('#add()', () => {
      it('should add a widget to the tracker', async () => {
        const widget = createWidget();
        expect(tracker.has(widget)).toBe(false);
        await tracker.add(widget);
        expect(tracker.has(widget)).toBe(true);
        widget.dispose();
      });

      it('should reject a widget that already exists', async () => {
        const widget = createWidget();
        let failed = false;
        expect(tracker.has(widget)).toBe(false);
        await tracker.add(widget);
        expect(tracker.has(widget)).toBe(true);
        try {
          await tracker.add(widget);
        } catch (error) {
          failed = true;
        }
        expect(failed).toBe(true);
        widget.dispose();
      });

      it('should reject a widget that is disposed', async () => {
        const widget = createWidget();
        let failed = false;
        expect(tracker.has(widget)).toBe(false);
        widget.dispose();
        try {
          await tracker.add(widget);
        } catch (error) {
          failed = true;
        }
        expect(failed).toBe(true);
        widget.dispose();
      });

      it('should remove an added widget if it is disposed', async () => {
        const widget = createWidget();
        await tracker.add(widget);
        expect(tracker.has(widget)).toBe(true);
        widget.dispose();
        expect(tracker.has(widget)).toBe(false);
      });
    });

    describe('#dispose()', () => {
      it('should dispose of the resources used by the tracker', () => {
        expect(tracker.isDisposed).toBe(false);
        tracker.dispose();
        expect(tracker.isDisposed).toBe(true);
      });

      it('should be safe to call multiple times', () => {
        expect(tracker.isDisposed).toBe(false);
        tracker.dispose();
        tracker.dispose();
        expect(tracker.isDisposed).toBe(true);
      });
    });

    describe('#find()', () => {
      it('should find a tracked item that matches a filter function', () => {
        const widgetA = createWidget();
        const widgetB = createWidget();
        const widgetC = createWidget();
        widgetA.id = 'A';
        widgetB.id = 'B';
        widgetC.id = 'C';
        void tracker.add(widgetA);
        void tracker.add(widgetB);
        void tracker.add(widgetC);
        expect(tracker.find(widget => widget.id === 'B')).toBe(widgetB);
        widgetA.dispose();
        widgetB.dispose();
        widgetC.dispose();
      });

      it('should return a void if no item is found', () => {
        const widgetA = createWidget();
        const widgetB = createWidget();
        const widgetC = createWidget();
        widgetA.id = 'A';
        widgetB.id = 'B';
        widgetC.id = 'C';
        void tracker.add(widgetA);
        void tracker.add(widgetB);
        void tracker.add(widgetC);
        expect(tracker.find(widget => widget.id === 'D')).toBeFalsy();
        widgetA.dispose();
        widgetB.dispose();
        widgetC.dispose();
      });
    });

    describe('#filter()', () => {
      it('should filter according to a predicate function', () => {
        const widgetA = createWidget();
        const widgetB = createWidget();
        const widgetC = createWidget();
        widgetA.id = 'include-A';
        widgetB.id = 'include-B';
        widgetC.id = 'exclude-C';
        void tracker.add(widgetA);
        void tracker.add(widgetB);
        void tracker.add(widgetC);
        const list = tracker.filter(
          widget => widget.id.indexOf('include') !== -1
        );
        expect(list.length).toBe(2);
        expect(list[0]).toBe(widgetA);
        expect(list[1]).toBe(widgetB);
        widgetA.dispose();
        widgetB.dispose();
        widgetC.dispose();
      });

      it('should return an empty array if no item is found', () => {
        const widgetA = createWidget();
        const widgetB = createWidget();
        const widgetC = createWidget();
        widgetA.id = 'A';
        widgetB.id = 'B';
        widgetC.id = 'C';
        void tracker.add(widgetA);
        void tracker.add(widgetB);
        void tracker.add(widgetC);
        expect(tracker.filter(widget => widget.id === 'D').length).toBe(0);
        widgetA.dispose();
        widgetB.dispose();
        widgetC.dispose();
      });
    });

    describe('#forEach()', () => {
      it('should iterate through all the tracked items', () => {
        const widgetA = createWidget();
        const widgetB = createWidget();
        const widgetC = createWidget();
        let visited = '';
        widgetA.id = 'A';
        widgetB.id = 'B';
        widgetC.id = 'C';
        void tracker.add(widgetA);
        void tracker.add(widgetB);
        void tracker.add(widgetC);
        tracker.forEach(widget => {
          visited += widget.id;
        });
        expect(visited).toBe('ABC');
        widgetA.dispose();
        widgetB.dispose();
        widgetC.dispose();
      });
    });

    describe('#has()', () => {
      it('should return `true` if an item exists in the tracker', () => {
        const widget = createWidget();
        expect(tracker.has(widget)).toBe(false);
        void tracker.add(widget);
        expect(tracker.has(widget)).toBe(true);
        widget.dispose();
      });
    });

    describe('#inject()', () => {
      it('should inject a widget into the tracker', async () => {
        const widget = createWidget();
        expect(tracker.has(widget)).toBe(false);
        void tracker.inject(widget);
        expect(tracker.has(widget)).toBe(true);
        widget.dispose();
      });

      it('should remove an injected widget if it is disposed', async () => {
        const widget = createWidget();
        void tracker.inject(widget);
        expect(tracker.has(widget)).toBe(true);
        widget.dispose();
        expect(tracker.has(widget)).toBe(false);
      });
    });

    describe('#restore()', () => {
      let state: StateDB;
      let widgets: Widget[];

      beforeEach(() => {
        state = new StateDB();
        widgets = [];
      });

      afterEach(() => {
        widgets.forEach(widget => widget.dispose());
      });

      function createRestoreOptions(
        connector: StateDB = state,
        beforeCreate?: () => Promise<void>
      ): IRestorable.IOptions<Widget> {
        const registry = new CommandRegistry();
        registry.addCommand('test:restore', {
          execute: async args => {
            if (typeof args.id !== 'string' || typeof args.label !== 'string') {
              throw new Error('Invalid saved widget');
            }
            if (beforeCreate) {
              await beforeCreate();
            }
            const widget = createWidget();
            widget.id = args.id;
            widget.title.label = args.label;
            widgets.push(widget);
            await tracker.add(widget);
          }
        });
        return {
          command: 'test:restore',
          connector,
          name: (widget: Widget) => widget.id,
          args: (widget: Widget) => ({
            id: widget.id,
            label: widget.title.label
          }),
          registry
        };
      }

      it('should recreate widgets from saved arguments and persist changes', async () => {
        const data = { id: 'saved-widget', label: 'Saved title' };
        await state.save(`${namespace}:${data.id}`, { data });
        await state.save('another-tracker:ignored', {
          data: { id: 'ignored', label: 'Another tracker' }
        });

        await tracker.restore(createRestoreOptions());

        expect(tracker.size).toBe(1);
        const [widget] = widgets;
        expect(tracker.find(widget => widget.id === data.id)).toBe(widget);
        expect(widget.title.label).toBe(data.label);
        expect(await state.fetch(`${namespace}:${data.id}`)).toEqual({ data });
        await expect(tracker.restored).resolves.toBeUndefined();

        widget.title.label = 'Updated title';
        await tracker.save(widget);
        expect(await state.fetch(`${namespace}:${data.id}`)).toEqual({
          data: { ...data, label: 'Updated title' }
        });
      });

      it('should wait for all prerequisites and command completion', async () => {
        const appReady = new PromiseDelegate<void>();
        const extensionReady = new PromiseDelegate<void>();
        const commandGate = new PromiseDelegate<void>();
        const nextTurn = () =>
          new Promise<void>(resolve => setTimeout(resolve, 0));
        const data = { id: 'saved-widget', label: 'Saved title' };
        await state.save(`${namespace}:${data.id}`, { data });

        let commandStarted = false;
        let trackerRestored = false;
        void tracker.restored.then(() => {
          trackerRestored = true;
        });
        const restoring = tracker.restore({
          ...createRestoreOptions(state, () => {
            commandStarted = true;
            return commandGate.promise;
          }),
          when: [appReady.promise, extensionReady.promise]
        });

        await nextTurn();
        const startedBeforeAppReady = commandStarted;
        appReady.resolve(undefined);
        await nextTurn();
        const startedBeforeExtensionReady = commandStarted;
        extensionReady.resolve(undefined);
        await nextTurn();
        const startedAfterExtensionReady = commandStarted;
        const restoredBeforeCommandCompleted = trackerRestored;

        commandGate.resolve(undefined);
        await restoring;

        expect(startedBeforeAppReady).toBe(false);
        expect(startedBeforeExtensionReady).toBe(false);
        expect(startedAfterExtensionReady).toBe(true);
        expect(restoredBeforeCommandCompleted).toBe(false);
        expect(trackerRestored).toBe(true);
        expect(tracker.size).toBe(1);
      });

      it('should remove failed restore records while retaining successful widgets', async () => {
        await state.save(`${namespace}:invalid`, { data: { id: 'invalid' } });
        const data = { id: 'valid', label: 'Valid widget' };
        await state.save(`${namespace}:valid`, { data });

        await tracker.restore(createRestoreOptions());

        expect(tracker.size).toBe(1);
        expect(tracker.find(widget => widget.id === data.id)?.title.label).toBe(
          data.label
        );
        expect(await state.fetch(`${namespace}:invalid`)).toBeUndefined();
        expect(await state.fetch(`${namespace}:valid`)).toEqual({ data });
        await expect(tracker.restored).resolves.toBeUndefined();
      });
    });

    describe('#onCurrentChanged()', () => {
      it('should be called when the current widget is changed', async () => {
        const tracker = new TestTracker({ namespace });
        const widget = createWidget();
        await tracker.add(widget);
        expect(tracker.methods).toEqual(
          expect.arrayContaining(['onCurrentChanged'])
        );
        widget.dispose();
      });
    });
  });
});
