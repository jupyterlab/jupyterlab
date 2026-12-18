// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import {
  expectFailure,
  isFulfilled,
  JupyterServer,
  testEmission
} from '@jupyterlab/testing';
import { PromiseDelegate, UUID } from '@lumino/coreutils';
import type { Kernel } from '../../src';
import { CommsOverSubshells, KernelManager, KernelMessage } from '../../src';
import type { CommHandler } from '../../src/kernel/comm';
import { KernelTester } from '../utils';

const BLIP = `
from ipykernel.comm import Comm
comm = Comm(target_name="test", data="hello")
comm.send(data="hello")
comm.close("goodbye")
`;

const RECEIVE = `
def create_recv(comm):
  def _recv(msg):
      data = msg["content"]["data"]
      if data == "quit":
          comm.close("goodbye")
      else:
          comm.send(data)
  return _recv
`;

const SEND = `
${RECEIVE}
from ipykernel.comm import Comm
comm = Comm(target_name="test", data="hello")
comm.send(data="hello")
comm.on_msg(create_recv(comm))
`;

const TARGET = `
${RECEIVE}
def target_func(comm, msg):
    comm.on_msg(create_recv(comm))
get_ipython().kernel.comm_manager.register_target("test", target_func)
`;

describe('CommHandler', () => {
  describe('#dispose()', () => {
    it('should stop handling kernel restarts after disposal', async () => {
      const tester = new KernelTester();
      try {
        const kernel = await tester.start();
        kernel.commsOverSubshells = CommsOverSubshells.Disabled;
        const activeComm = kernel.createComm('active') as CommHandler;
        const disposedComm = kernel.createComm('disposed') as CommHandler;
        const activeCleanup = jest.fn(activeComm['_cleanSubshells']);
        const disposedCleanup = jest.fn(disposedComm['_cleanSubshells']);
        activeComm['_cleanSubshells'] = activeCleanup;
        disposedComm['_cleanSubshells'] = disposedCleanup;

        disposedComm.dispose();
        const restarting = testEmission(kernel.statusChanged, {
          find: (_, status) => status === 'restarting'
        });
        const reconnected = testEmission(kernel.connectionStatusChanged, {
          find: (_, status) => status === 'connected'
        });
        tester.sendStatus(UUID.uuid4(), 'restarting');
        await Promise.all([restarting, reconnected]);

        expect(activeCleanup).toHaveBeenCalledTimes(1);
        expect(disposedCleanup).not.toHaveBeenCalled();
      } finally {
        tester.dispose();
      }
    });
  });
});

describe('jupyter.services - Comm', () => {
  let server: JupyterServer;
  let kernelManager: KernelManager;
  let kernel: Kernel.IKernelConnection;
  let echoKernel: Kernel.IKernelConnection;

  jest.retryTimes(3);

  beforeAll(async () => {
    server = new JupyterServer();
    await server.start();
    kernelManager = new KernelManager();
    kernel = await kernelManager.startNew({ name: 'ipython' });
    echoKernel = await kernelManager.startNew();
  }, 30000);

  afterEach(() => {
    // A no-op comm target.
    kernel.registerCommTarget('test', (comm, msg) => {
      /* no op */
    });
  });

  afterAll(async () => {
    await kernel.shutdown();
    await server.shutdown();
  });

  describe('Kernel', () => {
    describe('#createComm()', () => {
      it('should create an instance of IComm', () => {
        const comm = kernel.createComm('test');
        expect(comm.targetName).toBe('test');
        expect(typeof comm.commId).toBe('string');
      });

      it('should not spawn a subshell by default', () => {
        const comm = echoKernel.createComm('test') as CommHandler;
        expect(comm.subshellId).toBeNull();

        comm.dispose();
      });

      it('should not spawn a subshell when disabled in the connection options', async () => {
        const noSubshellKernel = await kernelManager.startNew(
          {},
          { commsOverSubshells: CommsOverSubshells.Disabled }
        );
        await noSubshellKernel.info;
        expect(noSubshellKernel.supportsSubshells).toBeTruthy();
        await noSubshellKernel.requestExecute({ code: TARGET }, true).done;

        const comm = noSubshellKernel.createComm('test') as CommHandler;
        await comm.open({ foo: 'bar' }).done;

        // Check before closing, because closing a comm deletes its subshell.
        expect(comm.subshellId).toBeNull();
        await expect(getSubshellIds(noSubshellKernel)).resolves.toEqual([]);

        await comm.close().done;
        await noSubshellKernel.shutdown();
      });

      it('should spawn a subshell per-comm', async () => {
        await echoKernel.info;

        expect(echoKernel.supportsSubshells).toBeTruthy();

        echoKernel.commsOverSubshells = CommsOverSubshells.PerComm;

        const comm = echoKernel.createComm('testTarget') as CommHandler;
        const comm2 = echoKernel.createComm('testTarget') as CommHandler;

        expect(echoKernel.commsOverSubshells).toEqual(
          CommsOverSubshells.PerComm
        );
        expect(comm.commsOverSubshells).toEqual(CommsOverSubshells.PerComm);

        await comm.subshellStarted;
        await comm2.subshellStarted;

        expect(comm.subshellId).not.toBeNull();
        expect(comm2.subshellId).not.toBeNull();

        expect(comm.subshellId).not.toEqual(comm2.subshellId);

        comm.dispose();
        comm2.dispose();
      });

      it('should spawn a subshell per-comm-target', async () => {
        await echoKernel.info;

        expect(echoKernel.supportsSubshells).toBeTruthy();

        echoKernel.commsOverSubshells = CommsOverSubshells.PerCommTarget;

        const comm = echoKernel.createComm('testTarget') as CommHandler;
        await comm.subshellStarted;
        expect(comm.subshellId).not.toBeNull();

        const before = await getSubshellIds(echoKernel);

        const comm2 = echoKernel.createComm('testTarget') as CommHandler;
        await comm2.subshellStarted;
        expect(comm2.subshellId).not.toBeNull();

        const after = await getSubshellIds(echoKernel);

        // We shouldn't have more subshells before and after the second comm creation
        expect(before.length).toEqual(after.length);

        comm.dispose();
        comm2.dispose();
      });

      it('should close subshells when switching comm modes', async () => {
        await echoKernel.info;

        echoKernel.commsOverSubshells = CommsOverSubshells.PerComm;

        const comm1 = echoKernel.createComm('switchTarget') as CommHandler;
        const comm2 = echoKernel.createComm('switchTarget') as CommHandler;

        await comm1.subshellStarted;
        await comm2.subshellStarted;

        expect(comm1.subshellId).not.toBeNull();
        expect(comm2.subshellId).not.toBeNull();
        expect(comm1.subshellId).not.toEqual(comm2.subshellId);

        const perCommSubshellIds = [comm1.subshellId!, comm2.subshellId!];

        // Switch to per-comm-target, two subshells should be deleted
        let subshellDeleted = waitForSubshellDeletion(echoKernel, 2);
        echoKernel.commsOverSubshells = CommsOverSubshells.PerCommTarget;
        await subshellDeleted;

        const comm3 = echoKernel.createComm('switchTarget') as CommHandler;
        await comm3.subshellStarted;

        const perTargetSubshellId = comm3.subshellId as string;
        expect(perTargetSubshellId).not.toBeNull();

        const afterPerTarget = await getSubshellIds(echoKernel);

        expect(afterPerTarget).toEqual(
          expect.not.arrayContaining(perCommSubshellIds)
        );
        expect(afterPerTarget).toContain(perTargetSubshellId);

        // Switch back to per-comm
        subshellDeleted = waitForSubshellDeletion(echoKernel);
        echoKernel.commsOverSubshells = CommsOverSubshells.PerComm;
        await subshellDeleted;

        const comm4 = echoKernel.createComm('switchTarget') as CommHandler;
        await comm4.subshellStarted;

        expect(comm4.subshellId).not.toBeNull();
        expect(comm4.subshellId).not.toEqual(perTargetSubshellId);

        const afterPerComm = await getSubshellIds(echoKernel);

        expect(afterPerComm).toEqual(
          expect.not.arrayContaining([perTargetSubshellId])
        );
        expect(afterPerComm).toContain(comm4.subshellId as string);

        comm1.dispose();
        comm2.dispose();
        comm3.dispose();
        comm4.dispose();
      });

      it('should not close subshells when comm mode stays the same', async () => {
        await echoKernel.info;

        echoKernel.commsOverSubshells = CommsOverSubshells.PerComm;

        const comm = echoKernel.createComm('switchTarget') as CommHandler;
        await comm.subshellStarted;
        expect(comm.subshellId).not.toBeNull();

        const subshellIdsBefore = await getSubshellIds(echoKernel);
        expect(subshellIdsBefore).toStrictEqual(
          expect.arrayContaining([comm.subshellId])
        );

        echoKernel.commsOverSubshells = CommsOverSubshells.PerComm;
        const subshellIdsAfter = await getSubshellIds(echoKernel);
        expect(subshellIdsAfter).toStrictEqual(
          expect.arrayContaining(subshellIdsBefore)
        );

        comm.dispose();
      });

      it('should only close subshell for correct target when switching comm modes', async () => {
        await echoKernel.info;

        echoKernel.commsOverSubshells = CommsOverSubshells.PerCommTarget;

        const commA = echoKernel.createComm('targetA') as CommHandler;
        const commB = echoKernel.createComm('targetB') as CommHandler;

        await commA.subshellStarted;
        await commB.subshellStarted;

        const beforeSubshellIdA = commA.subshellId!;
        const beforeSubshellIdB = commB.subshellId!;

        expect(beforeSubshellIdA).not.toBeNull();
        expect(beforeSubshellIdB).not.toBeNull();
        expect(beforeSubshellIdA).not.toEqual(beforeSubshellIdB);

        // Switch commA to per-comm, only one subshell should be deleted
        let subshellDeleted = waitForSubshellDeletion(echoKernel);
        // Note: switching mode at the comm level, not at the kernel level
        commA.commsOverSubshells = CommsOverSubshells.PerComm;
        await subshellDeleted;

        // Comm A will restart now on per-comm basis
        await commA.subshellStarted;
        const afterSubshellIdA = commA.subshellId!;
        const afterSubshellIdB = commB.subshellId!;

        expect(afterSubshellIdA).not.toEqual(beforeSubshellIdA);
        expect(afterSubshellIdB).toEqual(beforeSubshellIdB);

        const afterPerComm = await getSubshellIds(echoKernel);

        expect(afterPerComm).toEqual(
          expect.not.arrayContaining([beforeSubshellIdA])
        );
        expect(afterPerComm).toEqual(
          expect.arrayContaining([beforeSubshellIdB, afterSubshellIdA])
        );

        commA.dispose();
        commB.dispose();
      });

      it('should spawn a subshell per-comm-target per kernel', async () => {
        // Issue #17633
        await kernel.info;
        await echoKernel.info;

        expect(kernel.supportsSubshells).toBeTruthy();
        expect(echoKernel.supportsSubshells).toBeTruthy();

        kernel.commsOverSubshells = CommsOverSubshells.PerCommTarget;

        // First kernel
        const comm = kernel.createComm('testTarget2') as CommHandler;
        await comm.subshellStarted;
        expect(comm.subshellId).not.toBeNull();

        // Second kernel
        const comm2 = echoKernel.createComm('testTarget2') as CommHandler;
        await comm2.subshellStarted;
        expect(comm2.subshellId).not.toBeNull();

        expect(comm.subshellId).not.toEqual(comm2.subshellId);

        comm.dispose();
        comm2.dispose();
      });

      it('should use the given id', () => {
        const comm = kernel.createComm('test', '1234');
        expect(comm.targetName).toBe('test');
        expect(comm.commId).toBe('1234');
      });

      it('should throw an error if there is an existing comm', () => {
        expect(() => kernel.createComm('test', '1234')).toThrow();
      });

      it('should throw an error when the kernel does not handle comms', async () => {
        const kernel2 = await kernelManager.startNew(
          { name: 'ipython' },
          { handleComms: false }
        );
        expect(kernel2.handleComms).toBe(false);
        expect(() => kernel2.createComm('test', '1234')).toThrow();
      });
    });

    describe('#hasComm()', () => {
      it('should test if there is a registered comm', () => {
        expect(kernel.hasComm('test comm')).toBe(false);
        const comm = kernel.createComm('test', 'test comm');
        expect(kernel.hasComm('test comm')).toBe(true);
        comm.dispose();
        expect(kernel.hasComm('test comm')).toBe(false);
      });
    });

    describe('#registerCommTarget()', () => {
      it('should call the provided callback', async () => {
        const promise = new PromiseDelegate<
          [Kernel.IComm, KernelMessage.ICommOpenMsg]
        >();
        const hook = (comm: Kernel.IComm, msg: KernelMessage.ICommOpenMsg) => {
          promise.resolve([comm, msg]);
        };
        kernel.registerCommTarget('test', hook);

        // Request the comm creation.
        await kernel.requestExecute({ code: SEND }, true).done;

        // Get the comm.
        const [comm, msg] = await promise.promise;
        expect(msg.content.data).toBe('hello');

        // Clean up
        kernel.removeCommTarget('test', hook);
        comm.dispose();
      });

      it('should do nothing if the kernel does not handle comms', async () => {
        const promise = new PromiseDelegate<
          [Kernel.IComm, KernelMessage.ICommOpenMsg]
        >();
        const hook = (comm: Kernel.IComm, msg: KernelMessage.ICommOpenMsg) => {
          promise.resolve([comm, msg]);
        };
        const kernel2 = await kernelManager.startNew(
          { name: 'ipython' },
          { handleComms: false }
        );
        kernel2.registerCommTarget('test', hook);

        // Request the comm creation.
        await kernel2.requestExecute({ code: SEND }, true).done;

        // The promise above should not be fulfilled, even after a short delay.
        expect(await isFulfilled(promise.promise, 300)).toBe(false);

        // The kernel comm has not been closed - we just completely ignored it.
        const reply = await kernel2.requestExecute(
          { code: `assert comm._closed is False` },
          true
        ).done;
        // If the assert was false, we would get an 'error' status
        expect(reply!.content.status).toBe('ok');

        // Clean up
        kernel2.removeCommTarget('test', hook);
      });
    });

    describe('#commInfo()', () => {
      it('should get the comm info', async () => {
        const commPromise = new PromiseDelegate<Kernel.IComm>();
        const hook = (comm: Kernel.IComm, msg: KernelMessage.ICommOpenMsg) => {
          commPromise.resolve(comm);
        };
        kernel.registerCommTarget('test', hook);

        // Request the comm creation.
        await kernel.requestExecute({ code: SEND }, true).done;

        // Get the comm.
        const comm = await commPromise.promise;

        // Ask the kernel for the list of current comms.
        const msg = await kernel.requestCommInfo({});

        if (msg.content.status !== 'ok') {
          throw new Error('Message error');
        }

        // Test to make sure the comm we just created is listed.
        const comms = msg.content.comms;
        expect(comms[comm.commId].target_name).toBe('test');

        // Clean up
        kernel.removeCommTarget('test', hook);
        comm.dispose();
      });

      it('should allow an optional target name', async () => {
        await kernel.requestExecute({ code: SEND }, true).done;
        const msg = await kernel.requestCommInfo({ target_name: 'test' });
        if (msg.content.status !== 'ok') {
          throw new Error('Message error');
        }
        const comms = msg.content.comms;
        for (const id in comms) {
          expect(comms[id].target_name).toBe('test');
        }
      });
    });

    describe('#isDisposed', () => {
      it('should be true after we dispose of the comm', () => {
        const comm = kernel.createComm('test');
        expect(comm.isDisposed).toBe(false);
        comm.dispose();
        expect(comm.isDisposed).toBe(true);
      });

      it('should be safe to call multiple times', () => {
        const comm = kernel.createComm('test');
        expect(comm.isDisposed).toBe(false);
        expect(comm.isDisposed).toBe(false);
        comm.dispose();
        expect(comm.isDisposed).toBe(true);
        expect(comm.isDisposed).toBe(true);
      });
    });

    describe('#dispose()', () => {
      it('should dispose of the resources held by the comm', () => {
        const comm = kernel.createComm('foo');
        comm.dispose();
        expect(comm.isDisposed).toBe(true);
      });

      it('should dispose the subshell per-comm', async () => {
        await echoKernel.info;

        expect(echoKernel.supportsSubshells).toBeTruthy();

        echoKernel.commsOverSubshells = CommsOverSubshells.PerComm;

        const comm = echoKernel.createComm('testTarget') as CommHandler;
        await comm.subshellStarted;
        expect(comm.subshellId).not.toBeNull();

        const before = await getSubshellIds(echoKernel);

        comm.dispose();

        const after = await getSubshellIds(echoKernel);

        // We should have less subshells after the comm disposal than before
        expect(after.length).toBeLessThan(before.length);
      });

      it('should dispose the subshell per-target', async () => {
        await echoKernel.info;

        expect(echoKernel.supportsSubshells).toBeTruthy();

        echoKernel.commsOverSubshells = CommsOverSubshells.PerCommTarget;

        const comm = echoKernel.createComm('disposalTarget') as CommHandler;
        await comm.subshellStarted;
        expect(comm.subshellId).not.toBeNull();

        const before = await getSubshellIds(echoKernel);

        const subshellDeleted = waitForSubshellDeletion(echoKernel);

        comm.dispose();

        // We need to await because disposal of per-comm target subshells is async
        await subshellDeleted;

        const after = await getSubshellIds(echoKernel);

        // We should have less subshells after the comm disposal than before
        expect(after.length).toBeLessThan(before.length);
      });

      it('should keep shared per-target subshell until all comms are disposed', async () => {
        await echoKernel.info;

        echoKernel.commsOverSubshells = CommsOverSubshells.PerCommTarget;

        // Create two distinct comms for the same target
        const comm1 = echoKernel.createComm('sharedTarget') as CommHandler;
        const comm2 = echoKernel.createComm('sharedTarget') as CommHandler;
        await Promise.all([comm1.subshellStarted, comm2.subshellStarted]);

        expect(comm1.subshellId).not.toBeNull();
        expect(comm2.subshellId).not.toBeNull();

        // They will use the same subshell
        expect(comm1.subshellId).toBe(comm2.subshellId);
        const sharedSubshellId = comm1.subshellId;
        const initialSubshells = await getSubshellIds(echoKernel);
        const initialCount = initialSubshells.length;
        expect(initialSubshells).toContain(sharedSubshellId);

        // Dispose only the first comm; the shared subshell should remain for comm2.
        let subshellDeleted = waitForSubshellDeletion(echoKernel, 1, 1000);
        comm1.dispose();

        await expect(subshellDeleted).rejects.toBe(
          'Did not delete 1 subshell(s) in 1000ms'
        );

        const midSubshells = await getSubshellIds(echoKernel);
        const midCount = midSubshells.length;
        expect(midCount).toBe(initialCount);
        expect(midSubshells).toContain(sharedSubshellId);
        expect(comm2.isDisposed).toBe(false);
        expect(comm2.subshellId).toBe(sharedSubshellId);

        // Now dispose the second comm and ensure the shared subshell is deleted.
        subshellDeleted = waitForSubshellDeletion(echoKernel);
        comm2.dispose();
        await subshellDeleted;
        const finalSubshells = await getSubshellIds(echoKernel);
        const finalCount = finalSubshells.length;
        expect(finalCount).toBeLessThan(initialCount);
        expect(finalSubshells).not.toContain(sharedSubshellId);
      });

      it('should dispose subshells even if some comms failed', async () => {
        await echoKernel.info;

        echoKernel.commsOverSubshells = CommsOverSubshells.PerCommTarget;

        const spy = jest
          .spyOn(echoKernel, 'requestCreateSubshell')
          .mockImplementationOnce(() => {
            return {
              done: Promise.reject(new Error('boom'))
            } as Kernel.IControlFuture<
              KernelMessage.ICreateSubshellRequestMsg,
              KernelMessage.ICreateSubshellReplyMsg
            >;
          });

        const comm1 = echoKernel.createComm('failureTarget') as CommHandler;
        await expectFailure(comm1.subshellStarted);
        expect(comm1.subshellId).toBeNull();

        spy.mockRestore();

        const comm2 = echoKernel.createComm('failureTarget') as CommHandler;
        await comm2.subshellStarted;
        const subshellId = comm2.subshellId;
        expect(subshellId).not.toBeNull();

        const subshellsBefore = await getSubshellIds(echoKernel);
        expect(subshellsBefore).toContain(subshellId);

        // Disposing comm2 should be enough to close the subshell,
        // because a subshell was never successfully initialized for comm1.
        const subshellDeleted = waitForSubshellDeletion(echoKernel);
        comm2.dispose();
        await subshellDeleted;

        const subshellsAfter = await getSubshellIds(echoKernel);
        expect(subshellsAfter).not.toContain(subshellId);

        // Disposal should not throw
        comm1.dispose();
      });
    });
  });

  describe('IComm', () => {
    let comm: Kernel.IComm;

    beforeEach(() => {
      comm = kernel.createComm('test');
    });

    describe('#id', () => {
      it('should be a string', () => {
        expect(typeof comm.commId).toBe('string');
      });
    });

    describe('#name', () => {
      it('should be a string', () => {
        expect(comm.targetName).toBe('test');
      });
    });

    describe('#onClose', () => {
      it('should be readable and writable function', async () => {
        expect(comm.onClose).toBeUndefined();
        let called = false;
        comm.onClose = msg => {
          called = true;
        };
        await comm.close().done;
        expect(called).toBe(true);
      });

      it('should be called when the server side closes', async () => {
        const promise = new PromiseDelegate<void>();
        kernel.registerCommTarget('test', (comm, msg) => {
          comm.onClose = data => {
            promise.resolve(void 0);
          };
          comm.send('quit');
        });
        await kernel.requestExecute({ code: SEND }, true).done;
        await expect(promise.promise).resolves.not.toThrow();
      });
    });

    describe('#onMsg', () => {
      it('should be readable and writable function', async () => {
        let called = false;
        comm.onMsg = msg => {
          called = true;
        };
        expect(typeof comm.onMsg).toBe('function');
        const msg = KernelMessage.createMessage({
          msgType: 'comm_msg',
          channel: 'iopub',
          username: kernel.username,
          session: kernel.clientId,
          content: {
            comm_id: 'abcd',
            data: {}
          }
        });
        await comm.onMsg(msg);
        expect(called).toBe(true);
      });

      it('should be called when the server side sends a message', async () => {
        let called = false;
        kernel.registerCommTarget('test', (comm, msg) => {
          comm.onMsg = msg => {
            expect(msg.content.data).toBe('hello');
            called = true;
          };
        });
        await kernel.requestExecute({ code: BLIP }, true).done;
        expect(called).toBe(true);
      });
    });

    describe('#open()', () => {
      it('should send a message to the server', async () => {
        const future = kernel.requestExecute({ code: TARGET });
        await future.done;
        const encoder = new TextEncoder();
        const data = encoder.encode('hello');
        const future2 = comm.open({ foo: 'bar' }, { fizz: 'buzz' }, [
          data,
          data.buffer
        ]);
        await expect(future2.done).resolves.not.toThrow();
      });
    });

    describe('#send()', () => {
      it('should send a message to the server', async () => {
        await comm.open().done;
        const future = comm.send({ foo: 'bar' }, { fizz: 'buzz' });
        await expect(future.done).resolves.not.toThrow();
      });

      it('should pass through a buffers field', async () => {
        await comm.open().done;
        const future = comm.send({ buffers: 'bar' });
        await expect(future.done).resolves.not.toThrow();
      });
    });

    describe('#close()', () => {
      it('should send a message to the server', async () => {
        await comm.open().done;
        const encoder = new TextEncoder();
        const data = encoder.encode('hello');
        const future = comm.close({ foo: 'bar' }, {}, [data, data.buffer]);
        await expect(future.done).resolves.not.toThrow();
      });

      it('should trigger an onClose', async () => {
        await comm.open().done;
        let called = false;
        comm.onClose = (msg: KernelMessage.ICommCloseMsg) => {
          expect(msg.content.data).toEqual({ foo: 'bar' });
          called = true;
        };
        const future = comm.close({ foo: 'bar' });
        await future.done;
        expect(called).toBe(true);
      });

      it('should not send subsequent messages', async () => {
        await comm.open().done;
        await comm.close({ foo: 'bar' }).done;
        expect(() => {
          comm.send('test');
        }).toThrow();
      });
    });
  });
});

const waitForSubshellDeletion = async (
  kernel: Kernel.IKernelConnection,
  count = 1,
  timeout = 5000
) => {
  const expectedCount = count;
  const subshellDeleted = new PromiseDelegate<void>();
  const requestDeleteSubshell = kernel.requestDeleteSubshell.bind(kernel);
  const spy = jest
    .spyOn(kernel, 'requestDeleteSubshell')
    .mockImplementation((content, disposeOnDone) => {
      count -= 1;
      if (count <= 0) {
        subshellDeleted.resolve();
      }
      return requestDeleteSubshell(content, disposeOnDone);
    });
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(
      () =>
        reject(`Did not delete ${expectedCount} subshell(s) in ${timeout}ms`),
      timeout
    );
  });
  try {
    await Promise.race([subshellDeleted.promise, timeoutPromise]);
  } finally {
    spy.mockRestore();
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  }
};

const getSubshellIds = async (
  kernel: Kernel.IKernelConnection
): Promise<string[]> => {
  const reply = await kernel.requestListSubshell({}).done;
  return reply.content.subshell_id;
};
