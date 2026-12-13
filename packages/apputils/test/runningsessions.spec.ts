// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { RunningSessions } from '../src';

describe('@jupyterlab/apputils', () => {
  describe('RunningSessions.Model', () => {
    it('should have expected defaults', () => {
      const model = new RunningSessions.Model();
      expect(model.showKernels).toBe(true);
      expect(model.showTerminals).toBe('if-any');
      expect(model.sessions).toBe(0);
      expect(model.terminals).toBe(0);
    });

    it('should emit stateChanged only when values change', () => {
      const model = new RunningSessions.Model();
      let changes = 0;
      model.stateChanged.connect(() => {
        changes++;
      });

      model.showKernels = true;
      model.showTerminals = 'if-any';
      expect(changes).toBe(0);

      model.showKernels = false;
      expect(changes).toBe(1);

      model.showTerminals = true;
      expect(changes).toBe(2);

      model.showTerminals = false;
      expect(changes).toBe(3);
    });
  });
});
