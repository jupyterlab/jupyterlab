% Copyright (c) Jupyter Development Team.

% Distributed under the terms of the Modified BSD License.

(commands)=

# Commands

Commands are the entry points for triggering actions for the user interface. They are
linked to menu entries, keyboard shortcuts, the launcher and the command palette.

A command has an unique id that is used for referencing it or executing it. It could
also require input arguments. Those arguments are maybe different in the command palette
and the keyboard shortcuts for example. That can explain varying behavior depending on the
source of a command trigger.

## Commands in Markdown Output and Files

JupyterLab supports using commands in Markdown files with the following syntax:

```markdown
<button data-commandLinker-command="help:about" href="#">TEST</button>
```

The value of `data-commandLinker-command` must be a valid command identifier (see list below). Arguments can be passed along using `data-commandLinker-args`.

This allows you to embed buttons or other elements with custom commands in your Markdown documents.

JupyterLab asks for confirmation before it runs a command from a document that is not trusted.

In a notebook, JupyterLab asks for confirmation each time you click a button in a Markdown cell, until you trust the notebook. To trust it, choose **Trust** in the confirmation dialog or run the `Trust Notebook` command. After you close the notebook or reload it from disk, JupyterLab asks again.

A notebook that you create in JupyterLab is trusted from the start. In a notebook shared for real-time collaboration, JupyterLab asks every time, because other people can edit the notebook at any time. The confirmation dialog in such a notebook has no **Trust** button.

Cells that you paste or drag in from another notebook are trusted when the notebook that receives them is trusted. In that case, JupyterLab runs the commands of their buttons without confirmation, even when the cells come from a notebook that you do not trust.

The {ref}`shield icon <notebook-trust>` in the status bar only shows whether the outputs of code cells are trusted.

The command linker functionality can be disabled in the HTML Sanitizer settings if required given by security constraints.

## Command Palette

All user actions in JupyterLab are processed through a centralized command
system. These commands are shared and used throughout JupyterLab (menu bar,
context menus, keyboard shortcuts, etc.). The command palette provides a
keyboard-driven way to search for and run JupyterLab commands:

```{image} ../images/command-palette.png
:align: center
:class: jp-screenshot
```

(access-palette)=

The command palette can be accessed from the View menu or using the keyboard shortcut
`Command/Ctrl Shift C`.

The command palette can be displayed in the sidebar by adding `'modal': false` to the Settings.

(recent-commands)=

### Recently Used Commands

While the search input is empty, the commands recently run from the command palette are
displayed at the top of the palette with a `recently used` badge. When searching, the
results are ordered by relevance, and the recently used commands keep their badge.
Commands run from menus or keyboard shortcuts are not recorded.

```{image} ../images/command-palette-recently-used.png
:align: center
:class: jp-screenshot
```

The `'maxRecentCommands'` setting controls how many commands are remembered (5 by
default). Setting it to `0` disables the feature and clears the history. The history is
saved in the current {ref}`workspace <workspaces>`, so it is kept when the page is
reloaded. To clear it, run the `Clear Recently Used Commands` command from the command
palette.

(commands-list)=

## Commands List

The table below display the list of commands and the associated keyboard shortcuts. The
unique identifier is useful if you want to customize the menus, the toolbars or the keyboard shortcuts.

:::{note}
On Mac OS, the `Ctrl` key should be replaced by `Cmd`.
:::

```{eval-rst}
.. include:: commands_list.md
   :parser: myst_parser.sphinx_
```
