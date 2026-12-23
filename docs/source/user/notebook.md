---
myst:
  substitutions:
    not_trusted: |-
      ```{image} ../images/notebook-not-trusted.png
      ```
    trusted: |-
      ```{image} ../images/notebook-trusted.png
      ```
---

% Copyright (c) Jupyter Development Team.

% Distributed under the terms of the Modified BSD License.

(user-notebook)=

# Notebooks

Jupyter notebooks are documents that combine live runnable code with
narrative text (Markdown), equations (LaTeX), images, interactive
visualizations and other rich output:

```{image} ../images/notebook-ui.png
:align: center
:alt: JupyterLab with notebook titled Data.ipynb open. This notebook has text, code,
:  an imported CSV, and an interactive map all in one.
:class: jp-screenshot
```

**Jupyter notebooks (.ipynb files) are fully supported in JupyterLab.** The
[notebook document format](https://nbformat.readthedocs.io/en/latest/) used in
JupyterLab is the same as in the classic Jupyter Notebook. Your existing notebooks
should open correctly in JupyterLab. If they don’t, please open an issue on our
[GitHub issues](https://github.com/jupyterlab/jupyterlab/issues) page.

(create-notebook)=

Create a notebook by clicking the `+` button in the file browser and
then selecting a kernel in the new Launcher tab:

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/QL0IxDAOEc0?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

(rename-file)=

A new file is created with a default name. Rename a file by
right-clicking on its name in the file browser and selecting “Rename”
from the context menu:

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/y3xzXelypjs?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

The user interface for notebooks in JupyterLab closely follows that of
the classic Jupyter Notebook. The keyboard shortcuts of the classic
Notebook continue to work (with command and edit mode). However, a
number of new things are possible with notebooks in JupyterLab.

## Edit Mode vs Command Mode

JupyterLab notebooks operate in two primary modes: **Edit Mode** and **Command Mode**.

**Edit Mode**

- Used to edit the contents of a cell.
- Activated by pressing {kbd}`Enter` on a selected cell.
- A blue cell border indicates Edit Mode.
- Keyboard input affects the cell contents.

**Command Mode**

- Used to perform notebook-level actions such as running cells, adding cells, or changing cell types.
- Activated by pressing {kbd}`Esc` when not editing text.
- A gray cell border indicates Command Mode.
- Keyboard shortcuts act on entire cells rather than their contents.

Pressing {kbd}`Esc` exits Edit Mode, while pressing {kbd}`Enter` enters Edit Mode on the selected cell.

## Working with Cells

Open the Property Inspector from the View menu and expand Common Tools to view
properties for the active cell. The Cell ID field shows the active cell's
identifier and provides buttons to copy either the identifier or a direct link
to that cell. These direct links use the `#cell-id=<cell-id>` syntax described
in {ref}`urls`.

(drag-drop)=

Drag and drop cells to rearrange your notebook:

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/J9xoTGdqWIo?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

(drag-copy)=

Drag cells between notebooks to quickly copy content:

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/YTNZ5TS2LfU?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

(multiple-views)=

Create multiple synchronized views of a single notebook:

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/SQn9aRc050w?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

(collapse-code)=

Collapse and expand code and output using the View menu or the blue
collapser button on left of each cell:

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/WgiX3ZRaTiY?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

When you collapse a cell, the first line of the code remains visible. This allows you
to identify the cell's purpose without viewing the entire code block, which is
particularly useful when working with large notebooks containing many cells:

```{image} ../images/notebook-cell-folding-first-line.png
:align: center
:alt: Two collapsed code cells that show only their first line, a comment, above an expanded code cell
:class: jp-screenshot
```

Click the first line of a collapsed cell to expand it.

(enable-scrolling)=

Enable scrolling for long outputs by right-clicking on a cell and
selecting “Enable Scrolling for Outputs”:

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/U4usAUZCv_c?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

(cell-output-mirror)=

Create a new synchronized view of a cell’s output:

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/Asa_ML45HP8?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

(tab-completion)=

Tab completion (activated with the `Tab` key) can now include additional
information about the types of the matched items:

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/MuNr0i8LgpM?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

Note: IPython 6.3.1 has temporarily disabled type annotations.
To re-enable them, add `c.Completer.use_jedi = True` to an
[ipython_config.py](https://ipython.readthedocs.io/en/stable/development/config.html) file.

(user-tooltip)=

The tooltip (activated with `Shift Tab`) contains additional
information about objects:

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/TgqMK1SG7XI?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

(create-console)=

You can connect a {ref}`code console <code-console>` to a notebook kernel to have a log of
computations done in the kernel, in the order in which they were done.
The attached code console also provides a place to interactively inspect
kernel state without changing the notebook. Right-click on a notebook
and select “New Console for Notebook”:

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/eq1l7DBngQQ?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

(kernel-history)=

You can iterate through the kernel history in a document cell using `Alt Up-Arrow` and `Alt Down-Arrow`. To use this feature, enable kernel history access in the notebook settings.

(cell-toolbar)=

## Cell Toolbar

In each cell, there is a toolbar that provides quick access to
commonly-used functions, if there is enough room to display it on the first line.

If you would like to disable the cell toolbar, open the Settings Editor, choose the
Cell Toolbar in the left panel, and uncheck "Show cell toolbar".

Administrators can turn off the cell toolbar by disabling its extension, by running:

```bash
jupyter labextension disable @jupyterlab/cell-toolbar-extension
```

on the command line. Administrators can turn it back on by running:

```bash
jupyter labextension enable @jupyterlab/cell-toolbar-extension
```

(notebook-trust)=

## Trust

JavaScript and HTML in notebooks created on other machines are not trusted,
which results in sanitization of HTML and interactive outputs not being
displayed until the notebook is explicitly trusted. Interactive outputs
include Vega and Vega-Lite charts, such as Altair charts: an untrusted chart
shows its static image or text instead.

The trust status of the active notebook is indicated by a shield icon in the
status bar; a checkmark ({{ trusted }}) in the shield indicates a trusted notebook while a
cross ({{ not_trusted }}) indicates an untrusted notebook.
To trust a notebook (and render any blocked outputs) use the `Trust Notebook`
command available in the {ref}`command palette <commands>`.

JupyterLab follows the Jupyter Notebook's
[Security Model](https://jupyter-server.readthedocs.io/en/stable/operators/security.html#our-security-model)
where any output generated by the current user is trusted, with following
implementation details of relevance to advanced users:

1. manually re-running a non-trusted cell will mark it as trusted,
2. if any of the code cells is not trusted, the entire notebook is considered
   not trusted and none of the outputs will be trusted upon reopening it (while
   it is unusual to see a notebook with a single untrusted cell, this can occur
   when copy-pasting cells from an untrusted notebook),
3. only code cells can be trusted; the Markdown cells are always sanitised.

(kernel-lock)=

## Locking the Kernel

A notebook can be locked to its kernel, so that the kernel is not changed by
mistake, for example by students who work on a course notebook.

```{note}
Locking the kernel is experimental. The `kernel_lock` field is not part of the
notebook format, and its name and meaning may change in a future version of
JupyterLab, depending on the discussion in
[jupyter/nbformat#433](https://github.com/jupyter/nbformat/issues/433).
Applications that do not support the field let users change the kernel of a
locked notebook.
```

To lock the kernel of a notebook, either:

- click the kernel name in the notebook toolbar, choose a kernel in the Select
  Kernel dialog, check "Lock kernel choice" and click "Select";
- open the Property Inspector, expand Common Tools and set "Notebook kernel" to
  "Locked".

JupyterLab saves the lock in the `kernel_lock` field of the notebook metadata.
When a notebook is locked:

- the kernel name in the notebook toolbar and Kernel → Change Kernel… are
  disabled;
- JupyterLab starts only the kernel named in the `kernelspec` field of the
  notebook metadata. When that kernel is not installed, JupyterLab shows a
  message and does not start another kernel.

To unlock the kernel, set "Notebook kernel" to "Unlocked" in Common Tools, or
click the kernel name in the status bar, uncheck "Lock kernel choice" and click
"Select".

(read-only-notebooks)=

## Read-only Notebooks

When the file of a notebook is not writable, for example because of its file
permissions, the notebook toolbar shows "notebook is read-only". You can edit
and run the notebook, but you cannot save the changes to the same file. To keep
them, use File → Save Notebook As… to save a copy.

JupyterLab can open these notebooks in view-only mode instead. To use it, open
the Settings Editor, choose Notebook in the left panel, and check "Open
read-only notebooks in view-only mode". The setting also changes the notebooks
that are already open. In view-only mode, you can read, search and copy the
notebook, but you cannot edit or run it, and no kernel starts for it. To run
the code, use File → Save Notebook As… to save a copy.

Administrators can change the default for all users with the
`openReadOnlyInViewOnlyMode` setting of `@jupyterlab/notebook-extension:tracker`
in {ref}`overrides.json <overridesjson>`.

(plotting)=

## Plotting and Visualization

JupyterLab supports data visualization using libraries like matplotlib, plotly, and others.

**Static Plots with IPython Kernel**

For static plots in JupyterLab with IPython kernel, simply import and use your plotting library of choice - no magic commands are needed:

```python
import matplotlib.pyplot as plt

plt.plot([1, 2, 3, 4])
plt.ylabel("some numbers")
plt.show()
```

```{note}
Unlike classic Jupyter Notebook, JupyterLab with IPython kernel displays matplotlib plots automatically
without requiring `%matplotlib inline`.
```

**Interactive Plots, Widgets or Plotting with Other Kernels**

Interactive plots, widgets, or plotting with other kernels may require additional packages to be installed and sometimes a magic command or other kernel native instructions (please refer to the respective library documentation). Common options include:

**Python:**

- [ipywidgets](https://ipywidgets.readthedocs.io/) - Interactive widgets for Jupyter notebooks
- [ipympl](https://github.com/matplotlib/ipympl) - Interactive matplotlib backend
- [plotly](https://plotly.com/python/getting-started/#jupyterlab-support) - Interactive plotting library
- [bokeh](https://docs.bokeh.org/en/latest/docs/user_guide/output/jupyter.html) - Interactive visualization library
- [altair](https://altair-viz.github.io/) - Declarative visualization library

**R:**

- [ggplot2](https://ggplot2.tidyverse.org/) - Grammar of graphics for R

### Mermaid diagrams

JupyterLab includes built-in support for rendering Mermaid diagrams in Markdown cells.

Mermaid diagrams can be added using fenced code blocks with the `mermaid` language identifier:

````markdown
```mermaid
graph TD
  A --> B
```
````

which renders as:

```mermaid
graph TD
  A --> B
```

Mermaid support is bundled with JupyterLab and does not require installing an additional extension.

Mermaid diagrams are rendered automatically in Markdown cells in notebooks opened in JupyterLab. The diagram source remains visible when editing the Markdown cell.

A diagram can set Mermaid options in an `%%{init: ...}%%` directive or in front matter, for example `theme` and `themeVariables`. JupyterLab ignores the `themeCSS`, `fontFamily` and `altFontFamily` options there, because Mermaid adds their values to the page as CSS. A `fontFamily` set anywhere in the options is ignored, including in `themeVariables`. A diagram is not drawn when a value in its options contains `{`, `}`, `"`, `'` or `\`; JupyterLab shows its source and the reason instead.

(paste-code-cells-without-output)=

## Paste code cells without output

When **Paste code cells without output** is enabled in **Settings → JupyterLab Notebook** (or **Settings → Notebook**), pasting code cells inserts only the cell content, not the outputs. This is useful when you want pasted code to reflect only what was written, without carrying over previous run results.

(metadata-editor)=

## Metadata Editor (Property Inspector)

The Property Inspector provides a metadata editor that allows you to view
and modify the metadata of both the notebook and individual cells.

### Opening the Metadata Editor

To access the metadata editor, click the gear icon in the right sidebar
of an open notebook. This opens the **Property Inspector** panel.

The panel has two sections:

- **Notebook Metadata**: displays the metadata for the entire notebook
  (e.g., kernel information, language info).
- **Cell Metadata**: displays the metadata for the currently selected cell
  (e.g., tags, whether the cell can be edited or deleted).

### Editing Metadata

The metadata is displayed as JSON that you can edit directly. After making
changes:

```{image} ../images/interface-right-advanced.png
:align: center
:alt: The Property Inspector showing the commit and revert icons for editing cell metadata
:class: jp-screenshot
```

- Click the **checkmark icon** to commit your changes. This icon appears only once your edits are valid JSON.
- Click the **revert icon** to discard your changes and restore the
  previous metadata.

```{note}
For [notebook format metadata](https://nbformat.readthedocs.io/en/latest/format_description.html#cell-metadata)
fields such as `editable` and `deletable`, you can also use the toggle
controls in the "Common tools" section of the Property Inspector for a
more convenient editing experience.
```

### Common Metadata Fields

Some commonly used cell metadata fields include:

- `tags`: a list of string tags for the cell, often used by tools like
  [nbconvert](https://nbconvert.readthedocs.io/) and
  [papermill](https://papermill.readthedocs.io/) to control cell behavior
  during export or parameterized execution.
- `editable`: controls whether the cell content can be modified.
- `deletable`: controls whether the cell can be deleted.

```{tip}
Be cautious when editing metadata directly, as incorrect values may
affect notebook behavior. If something goes wrong, use the revert icon
to undo your changes before committing them.
```
