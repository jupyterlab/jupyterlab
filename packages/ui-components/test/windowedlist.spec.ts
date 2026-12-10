// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { framePromise } from '@jupyterlab/testing';
import { WindowedList, WindowedListModel } from '@jupyterlab/ui-components';
import { Widget } from '@lumino/widgets';
import { ObservableList } from '@jupyterlab/observables';

const FIXED_ESTIMATED_SIZE = 100;

class TestModel extends WindowedListModel {
  estimateWidgetSize = (_index: number): number => {
    return FIXED_ESTIMATED_SIZE;
  };
  widgetRenderer = (_index: number): Widget => {
    return new Widget();
  };
}

describe('@jupyterlab/ui-components', () => {
  describe('WindowedListModel', () => {
    describe('#onListChanged()', () => {
      it('should increase size when new item gets added', () => {
        const itemsList = new ObservableList({
          values: [1]
        });
        const model = new TestModel({ itemsList });
        model.windowingActive = true;
        expect(model.getEstimatedTotalSize()).toBe(FIXED_ESTIMATED_SIZE);
        itemsList.pushAll([2]);
        expect(model.getEstimatedTotalSize()).toBe(2 * FIXED_ESTIMATED_SIZE);
      });
      it('should keep measured size when new item gets added at the back', () => {
        const itemsList = new ObservableList({
          values: ['a']
        });
        const model = new TestModel({ itemsList });
        model.windowingActive = true;
        model.setWidgetSize([
          {
            index: 0,
            size: 10
          }
        ]);
        expect(model.getEstimatedTotalSize()).toBe(10);
        itemsList.pushAll(['b']);
        expect(model.getEstimatedTotalSize()).toBe(FIXED_ESTIMATED_SIZE + 10);
      });
      it('should keep measured size when new item gets added in front', () => {
        const itemsList = new ObservableList({
          values: ['b']
        });
        const model = new TestModel({ itemsList });
        model.windowingActive = true;
        model.setWidgetSize([
          {
            index: 0,
            size: 10
          }
        ]);
        expect(model.getEstimatedTotalSize()).toBe(10);
        itemsList.insert(0, 'a');
        expect(model.getEstimatedTotalSize()).toBe(FIXED_ESTIMATED_SIZE + 10);
      });
      it('should regenerate offsets when new item gets added', () => {
        const itemsList = new ObservableList({
          values: ['a', 'b']
        });
        const model = new TestModel({ itemsList });
        const getOffset = (index: number) => {
          return model.getSpan(index, index)[0];
        };
        model.windowingActive = true;
        model.setWidgetSize([
          {
            index: 0,
            size: 10
          }
        ]);
        expect(getOffset(1)).toBe(10);
        itemsList.insert(0, 'c');
        expect(getOffset(2)).toBe(FIXED_ESTIMATED_SIZE + 10);
      });
    });
    describe('#setWidgetSize()', () => {
      it('should update sizes', () => {
        const model = new TestModel({
          itemsList: new ObservableList({
            values: [1, 2, 3]
          })
        });
        model.windowingActive = true;
        const getTotalSize = () => {
          return model.getEstimatedTotalSize();
        };
        expect(getTotalSize()).toBe(3 * FIXED_ESTIMATED_SIZE);
        model.setWidgetSize([
          {
            index: 0,
            size: 10
          }
        ]);
        expect(getTotalSize()).toBe(2 * FIXED_ESTIMATED_SIZE + 10);
        model.setWidgetSize([
          {
            index: 1,
            size: 20
          }
        ]);
        expect(getTotalSize()).toBe(1 * FIXED_ESTIMATED_SIZE + 10 + 20);
        model.setWidgetSize([
          {
            index: 1,
            size: 15
          },
          {
            index: 2,
            size: 25
          }
        ]);
        expect(getTotalSize()).toBe(10 + 15 + 25);
      });
      it('should update offsets', () => {
        const model = new TestModel({
          itemsList: new ObservableList({
            values: [1, 2, 3]
          })
        });
        model.windowingActive = true;
        const getOffset = (index: number) => {
          return model.getSpan(index, index)[0];
        };
        expect(getOffset(0)).toBe(0);
        expect(getOffset(1)).toBe(100);
        model.setWidgetSize([
          {
            index: 0,
            size: 10
          }
        ]);
        expect(getOffset(0)).toBe(0);
        expect(getOffset(1)).toBe(10);

        model.setWidgetSize([
          {
            index: 1,
            size: 20
          }
        ]);

        expect(getOffset(0)).toBe(0);
        expect(getOffset(1)).toBe(10);
        expect(getOffset(2)).toBe(10 + 20);

        model.setWidgetSize([
          {
            index: 0,
            size: 50
          }
        ]);
        expect(getOffset(0)).toBe(0);
        expect(getOffset(1)).toBe(50);
        expect(getOffset(2)).toBe(50 + 20);
      });
      it('should correctly update offsets if only few cells change size', () => {
        const model = new TestModel({
          itemsList: new ObservableList({
            values: [0, 1, 2, 3, 4]
          })
        });
        model.windowingActive = true;
        const getOffset = (index: number) => {
          return model.getSpan(index, index)[0];
        };
        model.setWidgetSize([
          {
            index: 0,
            size: 10
          },
          {
            index: 1,
            size: 10
          },
          {
            index: 2,
            size: 10
          },
          {
            index: 3,
            size: 10
          },
          {
            index: 4,
            size: 10
          }
        ]);
        expect(getOffset(3)).toBe(30);
        expect(getOffset(4)).toBe(40);
        expect(getOffset(5)).toBe(50);
        model.setWidgetSize([
          {
            index: 0,
            size: 13
          },
          {
            index: 2,
            size: 13
          }
        ]);
        expect(getOffset(3)).toBe(36);
        expect(getOffset(4)).toBe(46);
        expect(getOffset(5)).toBe(56);
      });
      it('should keep offset the same if cell height changes balance out', () => {
        const model = new TestModel({
          itemsList: new ObservableList({
            values: [1, 2, 3]
          })
        });
        model.windowingActive = true;
        const getOffset = (index: number) => {
          return model.getSpan(index, index)[0];
        };
        model.setWidgetSize([
          {
            index: 0,
            size: 20
          },
          {
            index: 1,
            size: 10
          }
        ]);
        expect(getOffset(2)).toBe(30);
        model.setWidgetSize([
          {
            index: 0,
            size: 10
          },
          {
            index: 1,
            size: 20
          }
        ]);
        expect(getOffset(2)).toBe(30);
      });
      it('should update the size of an item to zero', () => {
        const model = new TestModel({
          itemsList: new ObservableList({
            values: [1, 2]
          })
        });
        model.windowingActive = true;
        expect(model.getEstimatedTotalSize()).toBe(2 * FIXED_ESTIMATED_SIZE);
        model.setWidgetSize([
          {
            index: 0,
            size: 0
          }
        ]);
        expect(model.getEstimatedTotalSize()).toBe(FIXED_ESTIMATED_SIZE);
      });
    });
    describe('#getSpan()', () => {
      it('should fall back to estimated size for connected widgets with zero height', () => {
        const widget0 = new Widget();
        const widget1 = new Widget();
        Widget.attach(widget0, document.body);
        Widget.attach(widget1, document.body);
        widget1.node.style.display = 'none';

        jest
          .spyOn(widget0.node, 'getBoundingClientRect')
          .mockReturnValue({ height: 80 } as DOMRect);
        jest
          .spyOn(widget1.node, 'getBoundingClientRect')
          .mockReturnValue({ height: 0 } as DOMRect);

        class SpanTestModel extends WindowedListModel {
          estimateWidgetSize = (_index: number): number => FIXED_ESTIMATED_SIZE;
          widgetRenderer = (index: number): Widget =>
            index === 0 ? widget0 : widget1;
        }

        const model = new SpanTestModel({
          itemsList: new ObservableList({ values: ['a', 'b'] })
        });
        model.windowingActive = true;

        const [top, height] = model.getSpan(0, 1);
        expect(top).toBe(0);
        // Widget 0 has measured height 80, widget 1 has estimated height FIXED_ESTIMATED_SIZE (100)
        expect(height).toBe(80 + FIXED_ESTIMATED_SIZE);
        expect(model.getEstimatedTotalSize()).toBe(80 + FIXED_ESTIMATED_SIZE);

        Widget.detach(widget0);
        Widget.detach(widget1);
      });

      it('should estimate a connected widget with zero height once', () => {
        const widget0 = new Widget();
        const widget1 = new Widget();
        Widget.attach(widget0, document.body);
        Widget.attach(widget1, document.body);
        widget1.node.style.display = 'none';

        jest
          .spyOn(widget0.node, 'getBoundingClientRect')
          .mockReturnValue({ height: 80 } as DOMRect);
        const getRect = jest
          .spyOn(widget1.node, 'getBoundingClientRect')
          .mockReturnValue({ height: 0 } as DOMRect);

        class SpanTestModel extends WindowedListModel {
          estimateWidgetSize = (_index: number): number => FIXED_ESTIMATED_SIZE;
          widgetRenderer = (index: number): Widget =>
            index === 0 ? widget0 : widget1;
        }

        const model = new SpanTestModel({
          itemsList: new ObservableList({ values: ['a', 'b'] })
        });
        model.windowingActive = true;

        model.getSpan(0, 1);
        model.getSpan(0, 1);
        expect(getRect).toHaveBeenCalledTimes(1);

        Widget.detach(widget0);
        Widget.detach(widget1);
      });

      it('should measure a hidden connected widget as empty', () => {
        const widget0 = new Widget();
        const widget1 = new Widget();
        Widget.attach(widget0, document.body);
        Widget.attach(widget1, document.body);
        widget1.hide();

        jest
          .spyOn(widget0.node, 'getBoundingClientRect')
          .mockReturnValue({ height: 80 } as DOMRect);
        jest
          .spyOn(widget1.node, 'getBoundingClientRect')
          .mockReturnValue({ height: 0 } as DOMRect);

        class SpanTestModel extends WindowedListModel {
          estimateWidgetSize = (_index: number): number => FIXED_ESTIMATED_SIZE;
          widgetRenderer = (index: number): Widget =>
            index === 0 ? widget0 : widget1;
        }

        const model = new SpanTestModel({
          itemsList: new ObservableList({ values: ['a', 'b'] })
        });
        model.windowingActive = true;

        const [, height] = model.getSpan(0, 1);
        expect(height).toBe(80);

        Widget.detach(widget0);
        Widget.detach(widget1);
      });

      it('should use measured height for connected widgets with positive height', () => {
        const widget0 = new Widget();
        const widget1 = new Widget();
        Widget.attach(widget0, document.body);
        Widget.attach(widget1, document.body);

        jest
          .spyOn(widget0.node, 'getBoundingClientRect')
          .mockReturnValue({ height: 80 } as DOMRect);
        jest
          .spyOn(widget1.node, 'getBoundingClientRect')
          .mockReturnValue({ height: 120 } as DOMRect);

        class SpanTestModel extends WindowedListModel {
          estimateWidgetSize = (_index: number): number => FIXED_ESTIMATED_SIZE;
          widgetRenderer = (index: number): Widget =>
            index === 0 ? widget0 : widget1;
        }

        const model = new SpanTestModel({
          itemsList: new ObservableList({ values: ['a', 'b'] })
        });
        model.windowingActive = true;

        const [top, height] = model.getSpan(0, 1);
        expect(top).toBe(0);
        expect(height).toBe(80 + 120);
        expect(model.getEstimatedTotalSize()).toBe(80 + 120);

        Widget.detach(widget0);
        Widget.detach(widget1);
      });
    });
    describe('#getOffsetForIndexAndAlignment()', () => {
      class ThresholdTestModel extends TestModel {
        readonly scrollDownThreshold = 28;
        readonly scrollUpThreshold = 11;
      }

      const getOffset = (
        item: WindowedList.ItemMetadata,
        currentOffset: number
      ) => {
        const model = new ThresholdTestModel({
          itemsList: new ObservableList({ values: ['a'] })
        });
        model.height = 800;
        return model.getOffsetForIndexAndAlignment(0, 'smart', 0, {
          totalSize: 4000,
          itemMetadata: item,
          currentOffset
        });
      };

      it('should not scroll to an item taller than the viewport when its bottom is significantly visible', () => {
        expect(getOffset({ offset: 100, size: 2000 }, 1400)).toBe(1400);
      });

      it('should scroll to an item taller than the viewport when only a sliver of its bottom is visible', () => {
        expect(getOffset({ offset: 100, size: 2000 }, 2090)).not.toBe(2090);
      });

      it('should scroll to the top of an item that fits in the viewport when its top is hidden', () => {
        expect(getOffset({ offset: 100, size: 500 }, 300)).toBe(100);
      });
    });
  });

  describe('WindowedList', () => {
    describe('#update()', () => {
      it('should move the window before measuring its new items', async () => {
        const items = Array.from({ length: 10 }, () => new Widget());
        class ItemsModel extends WindowedListModel {
          estimateWidgetSize = (_index: number): number => FIXED_ESTIMATED_SIZE;
          widgetRenderer = (index: number): Widget => items[index];
        }
        const model = new ItemsModel({
          count: items.length,
          windowingActive: true
        });
        const list = new WindowedList({ model });
        Widget.attach(list, document.body);
        model.height = 2 * FIXED_ESTIMATED_SIZE;
        list.update();
        await framePromise();
        // jsdom has no layout: give the list a range to scroll within
        Object.defineProperty(list.outerNode, 'scrollHeight', {
          value: items.length * FIXED_ESTIMATED_SIZE
        });
        // Item 5 enters the window when the list scrolls to item 4
        let positionAtRead = '';
        jest
          .spyOn(items[5].node, 'getBoundingClientRect')
          .mockImplementation(() => {
            positionAtRead = list.viewportNode.style.transform;
            return { height: FIXED_ESTIMATED_SIZE } as DOMRect;
          });

        list.outerNode.scrollTop = 4 * FIXED_ESTIMATED_SIZE;
        list.outerNode.dispatchEvent(new Event('scroll'));
        await framePromise();

        expect(positionAtRead).toBe(list.viewportNode.style.transform);
        list.dispose();
      });
    });
  });
});
