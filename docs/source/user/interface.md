% Copyright (c) Jupyter Development Team.

% Distributed under the terms of the Modified BSD License.

(interface)=

# The JupyterLab Interface

JupyterLab provides flexible building blocks for interactive,
exploratory computing. While JupyterLab has many features found in
traditional integrated development environments (IDEs), it remains
focused on interactive, exploratory computing.

The JupyterLab interface consists of a {ref}`main work area <main-area>`
containing tabs of documents and activities, a collapsible {ref}`left sidebar
<left-sidebar>`, and a {ref}`menu bar <menu-bar>`. The left sidebar contains a
{ref}`file browser <working-with-files>`, the {ref}`list of running kernels and
terminals <running>`, the {ref}`command palette <commands>`, the {ref}`notebook
cell tools inspector <notebook>`, and the {ref}`tabs list <tabs>`.

```{image} ../images/interface-jupyterlab.png
:align: center
:alt: A screenshot of the default JupyterLab interface. The main work area is in the
:  middle. There is also a left sidebar and a top menu bar.
:class: jp-screenshot
```

JupyterLab sessions always reside in a {ref}`workspace <workspaces>`.
Workspaces contain the state of JupyterLab: the files that are currently open,
the layout of the application areas and tabs, etc.
Workspaces can be saved on the server with
{ref}`named workspace URLs <url-workspaces>` or
{ref}`using workspace commands <workspaces-gui>` available in the menu and sidebar.
To learn more about URLs in JupyterLab, visit {ref}`urls`.

In the user interface, the current workspace can be changed using the workspace
selector widget located in the top bar.

To enable the workspace selector, use the main menu:
View → Appearance → Show Workspace Indicator.

(menu-bar)=

## Menu Bar

The menu bar at the top of JupyterLab has top-level menus that expose
actions available in JupyterLab with their keyboard shortcuts. The
default menus are:

- **File**: actions related to files and folders
- **Edit**: actions related to editing documents and other activities
- **View**: actions that alter the appearance of JupyterLab
- **Run**: actions for running code in different activities such as
  notebooks and code consoles
- **Kernel**: actions for managing kernels, which are separate processes
  for running code
- **Tabs**: a list of the open documents and activities in the dock panel
- **Settings**: common settings and an advanced settings editor
- **Help**: a list of JupyterLab and kernel help links

{ref}`JupyterLab extensions <user-extensions>` can also create new top-level menus in the menu
bar.

To save room in the top area, the menu bar can be collapsed into a single menu
button with _View > Appearance > Collapse Main Menu_. The button opens the same
menus, and the menu bar can be restored from the same entry. The _Collapse the
main menu_ setting of the _Menu Bar_ settings can also collapse the menu bar
automatically, whenever it does not fit in the top area.

(sidebars)=

## Left and Right Sidebar

(left-sidebar)=

The left sidebar contains a number of commonly-used tabs including:

- a file browser,
- a list of tabs in the main work and of running kernels and terminals,
- the command palette (in 3.0+ moved to a modal window accessible with a {ref}`keyboard shortcut <access-palette>`),
- the {ref}`table of contents <toc>`,
- the {ref}`extension manager <extension-manager>`.

```{image} ../images/interface-left.png
:align: center
:alt: The left JupyterLab sidebar showing a variety of files in the file browser.
:class: jp-screenshot
```

(right-sidebar)=

The right sidebar contains:

- the property inspector (active in notebooks), which includes the
  {ref}`metadata editor <metadata-editor>` for viewing and modifying
  notebook and cell metadata,
- the {ref}`debugger <debugger>`.

```{image} ../images/interface-right.png
:align: center
:alt: The right JupyterLab sidebar showing the property inspector.
:class: jp-screenshot
```

The column that allows to switch between tabs is called Activity Bar in JupyterLab.

(left-sidebar-toggle)=

The sidebars can be collapsed or expanded by selecting "Show Left Sidebar"
or "Show Right Sidebar" in the View menu or by clicking on the active sidebar tab:

The tabs can be moved between the left sidebar, the right sidebar,
the {ref}`main work area <main-area>`, and the down area from the
{ref}`context menu <context-menus-rightclick>`.

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/PlJGecfetek?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

JupyterLab extensions can add additional panels to the sidebars.

(main-area)=

## Main Work Area

(main-area-vid)=

The main work area in JupyterLab enables you to arrange documents (notebooks,
text files, etc.) and other activities (terminals, code consoles, etc.) into
panels of tabs that can be resized or subdivided. Drag a tab to the center of a
tab panel to move the tab to the panel. Subdivide a tab panel by dragging a tab to
the left, right, top, or bottom of the panel:

```{raw} html
<div class="jp-youtube-video">
  <iframe src="https://www.youtube-nocookie.com/embed/Ka8qS7CO1XQ?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

The work area has a single current activity. The tab for the current activity is
marked with a colored top border (blue by default).

### Switching Tabs by Index

You can switch to a specific tab in the current tab bar using {kbd}`Ctrl+Alt`
({kbd}`Cmd+Option` on macOS) and a number from {kbd}`1` to {kbd}`8`, where
{kbd}`1` is the first tab. {kbd}`Ctrl+Alt+9` ({kbd}`Cmd+Option+9` on macOS)
activates the last tab in the current tab bar. When the main area is split into
multiple panes, these shortcuts only switch tabs within the current pane. If the
numbered tab does not exist in that pane, the shortcut does nothing.

On Windows, {kbd}`Ctrl+Alt` also acts as {kbd}`AltGr`. If your keyboard layout
types a character for {kbd}`AltGr` and a number, such as `[` and `]` on a German
keyboard, the shortcut with that number types the character instead of switching
tabs. You can assign other keys in the
{ref}`keyboard shortcuts settings <user-shortcuts>`.

(tabs)=

## Tabs and Simple Interface Mode

The Tabs panel in the left sidebar lists the open documents or
activities in the main work area:

```{image} ../images/interface-tabs.png
:align: center
:alt: The tabs panel in JupyterLab with a list of sample documents.
:class: jp-screenshot
```

The same information is also available in the Tabs menu:

```{image} ../images/interface-tabs-menu.png
:align: center
:alt: The tabs menu in JupyterLab with a list of sample documents.
:class: jp-screenshot
```

(tabs-singledocument)=

It is often useful to focus on a single document or activity without closing
other tabs in the main work area. Simple Interface mode enables this, while making
it easy to return to your multi-activity layout in the main work area.
Toggle Simple Interface mode using the View menu:

```{raw} html
<div class="jp-youtube-video">
  <iframe src="https://www.youtube-nocookie.com/embed/DO7NOenMQC0?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

When you leave Simple Interface mode, the original layout of the main
area is restored.

## Searching

JupyterLab has an advanced built-in search plugin for finding text within a
notebook or other document, which uses the `Ctrl+F` (`Cmd+F` for macOS) shortcut by default.

Your browser's `find` function will give unexpected results because it doesn't have
access to the full content of a document (by default), but you can still use your browser find
function from the browser menu if you want, or you can disable the built-in search
shortcut using the Advanced Settings Editor.

Alternatively, you can disable windowed notebook rendering to expose the full
document content to the browser at the expense of performance.

(settings-editor-tags)=

## Finding Settings by Tag

In the Settings Editor, a search starting with `tag:` lists only the settings
with a matching tag. The search box suggests the available tags as you type.
JupyterLab exposes some tags in its settings:

- `tag:accessibility`: settings that help with accessibility, such as the theme or zooming with `Ctrl` + scroll.
- `tag:performance`: settings that affect performance, such as notebook windowing or the maximum number of rendered outputs.
- `tag:security`: settings that change what untrusted content and extensions can do, such as the URL schemes that the HTML sanitizer allows or trusting HTML files by default.

## Context Menus

(context-menus-rightclick)=

Many parts of JupyterLab, such as notebooks, text files, code consoles,
and tabs, have context menus that can be accessed by right-clicking on
the element:

```{raw} html
<div class="jp-youtube-video">
  <iframe src="https://www.youtube-nocookie.com/embed/y30fs6kg6fc?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

(context-menus-shiftrightclick)=

The browser’s native context menu can be accessed by holding down
`Shift` and right-clicking:

```{raw} html
<div class="jp-youtube-video">
  <iframe src="https://www.youtube-nocookie.com/embed/XPPWW-7WJ40?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

(user-shortcuts)=

## Keyboard Shortcuts

(shortcuts-settings)=

As in the classic Notebook, you can navigate the user interface through keyboard
shortcuts. You can find and customize the current list of keyboard shortcuts by
selecting the Advanced Settings Editor item in the Settings menu, then selecting
Keyboard Shortcuts in the Settings tab.

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/rhW3kAExCik?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

### Assigning a shortcut to a command without a default

Not every command has a default keyboard shortcut. For example, **New Console
for Notebook** (available from a notebook's right-click menu) has no shortcut
assigned out of the box, but you can add one yourself in either of two ways.

The quickest way is the add-shortcut tool in the Keyboard Shortcuts settings:
click the **+** button in the toolbar at the top of the shortcuts list, search
for the command by name, and press the key combination you want to assign.
Conflicts with existing shortcuts are flagged as you type so you can adjust
your choice.

Alternatively, you can define the keybinding in JSON using the Advanced
Settings Editor, which is convenient when you want to copy settings between
installations. Add an entry that pairs the command's id with the keys you want:

```json
{
  "shortcuts": [
    {
      "command": "notebook:create-console",
      "keys": ["Accel Shift J"],
      "selector": ".jp-Notebook.jp-mod-commandMode"
    }
  ]
}
```

With this setting, pressing {kbd}`Ctrl+Shift+J` ({kbd}`Cmd+Shift+J` on macOS)
while a notebook is focused in command mode opens a console attached to it.
`Accel` maps to {kbd}`Cmd` on macOS and {kbd}`Ctrl` on other platforms.

To find a command's id, browse the {ref}`command list <commands>` or the
existing entries in the Keyboard Shortcuts settings. When editing the JSON
directly, choose a key combination that is not already bound in the same
context.

### Defining shortcuts running multiple commands (macros)

To define a custom keyboard shortcut which runs more than one command, add a keyboard shortcut
for `apputils:run-all-enabled` command in Keyboard Shortcuts advanced settings. The commands you
wish to run are passed in the `args` argument as a list of strings:

```json
{
  "shortcuts": [
    {
      "command": "apputils:run-all-enabled",
      "keys": ["Accel T"],
      "args": {
        "commands": ["docmanager:save", "application:close"]
      },
      "selector": "body"
    }
  ]
}
```

In this example `docmanager:save` and `application:close` commands are mapped to `Accel T`.
The commands are run in succession when you use the shortcut.

### Shortcuts for R operators

JupyterLab provides shortcuts for operators that are common in R when an editor
using the R language is active. Press {kbd}`Alt+-` ({kbd}`Option+-` on macOS)
to insert `<-`, or {kbd}`Ctrl+Shift+M` ({kbd}`Cmd+Shift+M` on macOS) to insert
`%>%`. These shortcuts are scoped to R language editors, so they do not affect
editors using another language.

To replace `%>%` with R's native pipe `|>`, use the following Keyboard
Shortcuts settings. First disable the built-in bindings using their exact
keys and selectors, then add a macro scoped to R editors:

```json
{
  "shortcuts": [
    {
      "command": "console:replace-selection",
      "keys": ["Accel Shift M"],
      "selector": ".jp-CodeConsole-promptCell [data-jp-editor-language='r']",
      "disabled": true
    },
    {
      "command": "fileeditor:replace-selection",
      "keys": ["Accel Shift M"],
      "selector": ".jp-FileEditor [data-jp-editor-language='r']",
      "disabled": true
    },
    {
      "command": "notebook:replace-selection",
      "keys": ["Accel Shift M"],
      "selector": ".jp-Notebook.jp-mod-editMode [data-jp-editor-language='r']",
      "disabled": true
    },
    {
      "command": "apputils:run-first-enabled",
      "keys": ["Accel Shift M"],
      "args": {
        "commands": [
          "console:replace-selection",
          "fileeditor:replace-selection",
          "notebook:replace-selection"
        ],
        "args": { "text": "|> " }
      },
      "selector": "[data-jp-editor-language='r']"
    }
  ]
}
```

`run-first-enabled` sends the replacement to the first command that is
available in the current context. Use the same pattern to customize `Alt -`.
In the settings, `Alt` is the {kbd}`Option` key on macOS, and `Accel` maps to
{kbd}`Cmd` on macOS and {kbd}`Ctrl` on other platforms.

### Markdown editing shortcuts

When editing markdown cells, you can use {kbd}`Ctrl+B` ({kbd}`Cmd+B` on macOS) to toggle bold formatting.
Select text in a markdown cell and press {kbd}`Ctrl+B` to wrap it with `**` for bold formatting.
Pressing {kbd}`Ctrl+B` again on already bold text (text wrapped with `**`) will remove the bold formatting.

(editor-keymaps)=

You can also customize the {ref}`text editor <file-editor>` to use vim, emacs, or Sublime Text
keyboard maps by using the Text Editor Key Map submenu in the Settings
menu:

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/COheO7sA4-U?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```
