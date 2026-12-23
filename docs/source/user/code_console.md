% Copyright (c) Jupyter Development Team.

% Distributed under the terms of the Modified BSD License.

(code-console)=

# Code Consoles

Code consoles enable you to run code interactively in a kernel. The cells
of a code console show the order in which code was executed in the
kernel, as opposed to the explicit ordering of cells in a notebook
document. Code consoles also display rich output, just like notebook
cells.

(create-console)=

Create a new code console by clicking the `+` button in the {ref}`file
browser <left-sidebar>` and selecting the kernel.

```{jupyterlab-video} create-console

```

(run-code)=

Run code using `Shift Enter`. Use the up and down arrows to browse the
history of previously-run code.

```{jupyterlab-video} console-history

```

(tab-completion)=

Tab completion (`Tab`) and tooltips (`Shift Tab`) work as in the
notebook.

```{jupyterlab-video} console-completion

```

(clear-cell)=

Clear the cells of the code console without restarting the kernel by
right-clicking on the code console and selecting “Clear Console Cells”.

```{jupyterlab-video} clear-console

```

(rename-console)=

Rename a code console by right-clicking on its tab and selecting “Rename
Console…”.

(log-inspect)=

When you create a code console from the {ref}`File menu <menu-bar>`, you can select
an existing kernel to inspect its variables and run code. To see computations
from other clients, right-click the console and select **Show All Kernel Activity**.
Enable this option only if you trust every client connected to the kernel,
because the console treats their outputs as trusted.

```{jupyterlab-video} console-kernel-log

```
