% Copyright (c) Jupyter Development Team.

% Distributed under the terms of the Modified BSD License.

(extension-migration)=

# Extension Migration Guide

## JupyterLab 4.7 to 4.8 (not released yet)

### API updates

- `@jupyterlab/ui-components`, `@jupyterlab/settingeditor` and `@jupyterlab/metadataform` now use
  version 6 of `@rjsf/core`, `@rjsf/utils` and `@rjsf/validator-ajv8`.
  The fields, widgets and templates that an extension registers in `IFormRendererRegistry`,
  passes to `FormComponent` or uses in a metadata form get the props of version 6. Update them
  as the [upgrade guide](https://rjsf-team.github.io/react-jsonschema-form/docs/migration-guides/v6.x%20upgrade%20guide)
  describes. The changes that the custom fields of JupyterLab needed were:
  - `props.formContext` was removed: read `props.registry.formContext`.
  - `props.idSchema` was replaced by `props.fieldPathId`. Its `$id` is the id of the field,
    and its `path` is the path of the field in the form data. A field whose schema has
    `anyOf` or `oneOf` can also get `props.childFieldPathId`: use that one when it is set.
  - The `onChange` callback of a field takes the path of the value as second argument.
  - Each item of an array is rendered by the new `ArrayFieldItemTemplate`, and its buttons by
    `ArrayFieldItemButtonsTemplate`. `FormComponent` sets both. The `item` prop of `MoveButton`
    and `DropButton` is now an `ArrayFieldItemButtonsTemplateProps`.
  - A boolean `liveValidate` is deprecated: use `liveValidate="onChange"`.
  - Live validation no longer runs when the form first renders, so a form shows its errors
    after the first change.
  - Choosing the `null` option of an `anyOf` or `oneOf` removes the value instead of setting it
    to `null`. In a metadata form, this removes the metadata key.
  - The class names that the forms add start with `rjsf-`, for example `rjsf-array-item` and
    `rjsf-field-array`. Style sheets and UI tests that select `.array-item` or `.field-array`
    need the new names.

  For example, a custom field changes from

  ```tsx
  function MyField(props: FieldProps): JSX.Element {
    const { defaultFormData } = props.formContext;
    return (
      <input
        id={props.idSchema.$id}
        value={props.formData ?? defaultFormData[props.name]}
        onChange={e => props.onChange(e.target.value)}
      />
    );
  }
  ```

  to

  ```tsx
  function MyField(props: FieldProps): JSX.Element {
    const { defaultFormData } = props.registry.formContext;
    return (
      <input
        id={props.fieldPathId.$id}
        value={props.formData ?? defaultFormData[props.name]}
        onChange={e => props.onChange(e.target.value, props.fieldPathId.path)}
      />
    );
  }
  ```

  Custom components that still use `props.formContext`, `props.idSchema.$id` or
  `props.onChange(value)` without a path keep working in JupyterLab 4.8, but these are
  deprecated and a future version will remove them. The browser console shows a warning when a
  component first uses each one. The other properties of `idSchema` are not supported. The type
  declarations are those of version 6, so TypeScript can report code that still works.

  The type declarations of version 6 need `@types/react` 18.3 or later. An extension that lists
  `@rjsf/*` 5 in its `dependencies` keeps its own copy, because JupyterLab shares version 6,
  but the fields rendered in the forms of JupyterLab still get the props of version 6.

### Testing with Jest

- The Jest configuration of `@jupyterlab/testutils` now also transforms `@x0k/json-schema-merge`, an ES module that `@rjsf/utils` 6 depends on. If you keep your own `transformIgnorePatterns`, add `@x0k/json-schema-merge` to its list.

## JupyterLab 4.6 to 4.7 (not released yet)

### Behavior updates

- `InspectorPanel` now shows a string `initialContent` as plain text, so HTML tags in it
  appear literally. Pass a `Widget` as `initialContent` to show rich content.

- Listing an extension package name in `disabledExtensions` now disables every plugin that
  package provides. Before, a plugin whose id did not start with the package name stayed
  enabled, so a package not following the plugin id convention could not be disabled as a
  whole. Each such plugin is named in a browser console warning. To keep it enabled, list
  the plugin ids to disable in `disabledExtensions` instead of the package name.

- Users can reorder the sections of a `SidePanel` with the default accordion content, and
  the workspace saves the order, the collapsed state and the size of each section with the
  section ID. Give each section an explicit ID that is unique in the page and the same in
  every session, for example `section.id = 'my-extension-panel-settings'`. A section
  without an explicit ID gets a new generated ID in every session, so the workspace saves
  its title label instead. After the label changes, for example with the display language,
  the next reload shows the panel in its original order and can apply the saved collapsed
  states and sizes to the wrong sections. See
  {ref}`reordering accordion sections <reordering-sections>`.

- Reordering changes the index of each `SidePanel` section. Code that passes a fixed
  index to the `expand()` or `collapse()` method of the accordion, for example
  `expand(0)`, then acts on another section. Get the index of the section widget with
  `panel.widgets.indexOf(widget)` instead.

- `IRunningSessions.IManager` has a new optional `id`. It sets the ID of the manager's
  section in the Running Sessions panel. Without it, the section ID is built from the
  translated `name`, so it changes with the display language.

- Notebook panel and cell toolbar items now receive the id of their notebook panel in the `widgetId` command argument. The notebook commands use it to act on that notebook and to compute their state for it, so their buttons show the state of their own notebook while another notebook has the focus. Commands of extensions placed in these toolbars can do the same, as shown in {ref}`toolbar-registry`.

- Semantic commands added with `addSemanticCommand` now pass their arguments to the `isEnabled`, `isToggled` and `isVisible` callbacks of the commands they group, and act on the widget whose id the `widgetId` argument holds. With a `widgetId` argument, a semantic command is visible only when every command it groups is visible.

- The HTML sanitizer removes class names that start with `jp-`, `lm-`, `cm-`, `toastify` or `xterm` from Markdown and from untrusted HTML, because the key bindings, context menus and styles of JupyterLab select elements by these names. It keeps the class names that JupyterLab writes for Mermaid diagrams, and `jp-toc-ignore`, `jp-sr-only`, `jp-RenderedHTMLCommon`, `jp-RenderedText` and `jp-OutputArea-output`. It also keeps `jp-chat-mention` of `@jupyter/chat`, and `jp-jai-error-details` and `jp-jai-error-traceback` of Jupyter AI. This exception is deprecated, so the sanitizer warns in the browser console when it keeps one of these names. Any other extension that writes a class name into Markdown or HTML before it is sanitized needs a name with another prefix.

- In the `style` attributes of Markdown and untrusted HTML, the HTML sanitizer keeps a CSS declaration only when its whole value is allowed. For example, it removes `color: var(--my-color, red)`, although it keeps `color: red`. Use a value without `var()`, or a class name that the extension's style sheet defines.

### API updates

- `@jupyterlab/mathjax-extension` now uses MathJax 4.1 through `@mathjax/src`
  and `@mathjax/mathjax-tex-font`. The `mathDocument()` method returns a MathJax 4
  document. Extensions that use it directly should use the promise-based rendering
  methods and follow the [MathJax 4 migration guide](https://docs.mathjax.org/en/latest/upgrading/whats-new-4.0.html).
  JupyterLab continues to bundle the TeX font and the previously enabled TeX packages.
  Standalone applications that instantiate `MathJaxTypesetter` should import
  `@jupyterlab/mathjax-extension/style/index.css` to load the bundled fonts.
  Applications that bundle `@jupyterlab/mathjax-extension` with their own webpack
  configuration can alias `#default-font` to `@mathjax/mathjax-tex-font/mjs` and
  `#root/root.js` to `@jupyterlab/mathjax-extension/lib/mathjaxroot.js`, as JupyterLab
  does, to keep the unused New Computer Modern font data and the build path out of
  the bundle.

- `HTMLSearchEngine.search` from `@jupyterlab/documentsearch` searches each MathJax formula as one text, because MathJax 4 puts each character of a formula in its own text node. A match in a formula can span several text nodes: its `node` and `position` give its start, its `text` holds the whole match, and the new optional `parts` property of `IHTMLSearchMatch` lists one match per text node. Code that highlights `text.length` characters of `node` should highlight each of the `parts` instead.

- `ObservableUndoableList`, `IObservableUndoableList`, and `ObservableUndoableList.IdentitySerializer` from `@jupyterlab/observables` are deprecated since 4.7.0 and will be removed in JupyterLab 5.0. Observable lists with undo/redo are no longer used by JupyterLab core since document models migrated to Yjs in JupyterLab 4.x. Consequently, `IModelDB.createList` and `ModelDB.createList` are also deprecated.

- `get()` of `ContentsManager`, `Drive` and `RestContentProvider` from `@jupyterlab/services` returns the content of the file or directory when it is called without options. This behavior is deprecated and subject to change: a future version will return the content only when it is requested, as `get()` already does when any option is given, for example `{ type: 'file' }`. Reading the `content` of a model fetched without options logs a warning in the browser console. Use `{ content: true }` where the content is read. Calls that do not read the content need no change.

- The JSON Lines renderer plugin was renamed from `@jupyterlab/json-lines-extension:factory`
  to `@jupyterlab/json-extension:json-lines-factory` to match its owning package.
  Update references to the old plugin id in configuration, such as `disabledExtensions`,
  `deferredExtensions` and `lockedExtensions`. The plugin has no settings to migrate.

- Xterm.js, used by `@jupyterlab/terminal`, was upgraded from 5.x to 6.x, along with the
  `@xterm/addon-fit`, `@xterm/addon-search`, `@xterm/addon-web-links` and `@xterm/addon-webgl`
  addons. Notable changes for extensions that interact with the terminal:
  - `@xterm/addon-canvas` was removed upstream; when WebGL is not available the terminal now
    falls back to the built-in DOM renderer, so the terminal may not contain a `<canvas>`
    element anymore.
  - The search addon no longer applies the `xterm-find-active-result-decoration` CSS class;
    the active match is distinguished by its colors instead.
  - The scrollbar is now rendered by a custom scrollable element instead of a native
    `overflow-y: scroll` viewport; extensions styling or querying `.xterm-viewport` may need
    updating.
  - Extensions depending on `@xterm/*` packages themselves, for example to type against the
    `Terminal.searchAddon` getter of `@jupyterlab/terminal`, should update them to the
    versions used by `@jupyterlab/terminal` (`@xterm/xterm` 6.x and the matching addons).

- `ToolbarRegistry.WIDGET_ID_ARG` in `@jupyterlab/apputils` holds the name of the `widgetId` argument. `CellBarExtension.WIDGET_ID_ARG` in `@jupyterlab/cell-toolbar` is deprecated: use `ToolbarRegistry.WIDGET_ID_ARG` instead. The factory returned by `createToolbarFactory` takes the command arguments to add to every item as an optional second parameter.

- The JSON viewer now renders its tree with its own markup and `jp-RenderedJSON-*` class names. Themes and extensions that style or query elements inside `.jp-RenderedJSON` may need new selectors. The viewer keeps its `.container` and `.filter` classes. `@jupyterlab/json-extension` no longer depends on `react-json-tree` or `react-highlight-words`, so JupyterLab no longer shares them. An extension that sets `bundled: false` for either one in {ref}`sharedPackages <deduplication>` must now bundle its own copy.

### Testing with Jest

- The Jest configuration of `@jupyterlab/testutils` now transforms the `@jupyterlab/` packages, and it takes more packages to transform in a new `esModules` option. If your `jest.config.js` sets its own `transformIgnorePatterns`, as the extension template does, remove it and your `esModules` list. Pass in the option only the packages that the base configuration does not list:

  ```js
  const baseConfig = jestJupyterLab(__dirname, { esModules: ['d3-array'] });
  ```

  Your tests then get the packages that JupyterLab adds to the base list. JupyterLab 4.7 adds `htmlparser2` and its dependencies: `@jupyterlab/apputils` now uses them through `sanitize-html` 2.18, and they are published as ES modules only.

- If you keep your own `transformIgnorePatterns`, add `dom-serializer`, `domelementtype`, `domhandler`, `domutils`, `entities`, `htmlparser2` and `sanitize-html` to its list. `sanitize-html` itself is not an ES module, but the other packages can be installed in its own `node_modules` folder, and with the pattern of the extension template Jest transforms them there only when `sanitize-html` is listed too.

- `@jupyterlab/testing` no longer installs `@babel/preset-env`. Instead, it installs three Babel plugins, and its Babel configuration applies them: `@babel/plugin-transform-modules-commonjs`, `@babel/plugin-transform-dynamic-import` and `@babel/plugin-transform-export-namespace-from`. If your `babel.config.js` reuses this configuration with `require('@jupyterlab/testutils/lib/babel.config')`, as the extension template does, your extension does not need `@babel/preset-env` in its `devDependencies`. If your own Babel configuration names `@babel/preset-env`, add it to your `devDependencies`.

### Testing with Galata

- The Select Kernel dialog shows the "Always start the preferred kernel" checkbox in the dialog body instead of the footer. For a notebook, the body also has a "Lock kernel choice" checkbox with the same `jp-Dialog-checkbox` class, so a UI test that clicks `.jp-Dialog-checkbox` fails with a strict mode violation. Locate the checkbox by its label instead, for example with `page.getByRole('checkbox', { name: 'Always start the preferred kernel' })`.

## JupyterLab 4.5 to 4.6

### Migrating to `jupyter-builder`

JupyterLab's build tooling has moved out of the JupyterLab repository into a standalone package: [`jupyter-builder`](https://pypi.org/project/jupyter-builder/) (PyPI) and [`@jupyter/builder`](https://www.npmjs.com/package/@jupyter/builder) (npm). Existing extensions continue to work, but we recommend migrating so your build no longer depends on a full JupyterLab installation.

JupyterLab 4.6 also no longer depends on `setuptools` at runtime. If your extension uses `setuptools`-based packaging or build hooks, add `setuptools` to your own package requirements explicitly, or migrate to a PEP 517/518 build backend in [`pyproject.toml`](https://setuptools.pypa.io/en/latest/userguide/pyproject_config.html).

The migration to `jupyter-builder` is two small changes:

#### 1. Update `pyproject.toml`

Replace `jupyterlab` in your build requirements with `jupyter-builder`:

```toml
# Before
requires = ["hatchling>=1.5.0", "jupyterlab>=4.0.0,<5", "hatch-nodejs-version>=0.3.2"]

# After
requires = ["hatchling>=1.5.0", "hatch-nodejs-version>=0.3.2", "jupyter-builder>=1.0.0"]
```

#### 2. Update `package.json`

Replace `@jupyterlab/builder` with `@jupyter/builder` in your dependencies:

```json
"@jupyter/builder": "^1.0.0"
```

Then update your build scripts to use the new CLI:

```json
"build:labextension": "jupyter-builder build .",
"build:labextension:dev": "jupyter-builder build --development True .",
"watch:labextension": "jupyter-builder watch ."
```

That's it. Your extension now builds without pulling in all of JupyterLab.

### Building extensions with Rspack

In the upcoming 4.6, JupyterLab will use [Rspack](https://rspack.rs/) instead of
[Webpack](https://webpack.js.org/) to build extensions. Since Rspack strives for
compatibility with Webpack, no changes should be needed in most extensions and
extensions built with either system should interoperate with each other.
However, if an extension uses the experimental {ref}`webpackConfig` option, it
may need to [migrate](https://rspack.rs/guide/migration/webpack) its custom
Webpack config to Rspack.

### For theme authors

- Fonts in data grids (used by CSV/TSV viewer, debugger variable table) can now be customized with:
  - new `--jp-datagrid-font-size` variable controlling the font size; if not specified by a theme, the fallback of 12px will be used,
  - new `--jp-datagrid-font-family` variable controlling the font family; if not specified, `--jp-content-font-family` will be used as a fallback.

- Document search buttons no longer rely on theme-specific opacity variables; instead, they use layout and brand colors to indicate state. The following variables are neither defined in built-in themes nor used by core packages:
  - `--jp-search-toggle-off-opacity` (removed)
  - `--jp-search-toggle-hover-opacity` (removed)
  - `--jp-search-toggle-on-opacity` (removed)

- JupyterLab now uses focus-outline variables for keyboard navigation (`:focus-visible` states) across the application. Components such as tabs, buttons, menus, side panels, cells, and others use these variables for `:focus-visible` styling:
  - new `--jp-focus-outline-color` to define the color of the focus ring
  - new `--jp-focus-outline-width` variable to set the width of the focus outline (minimum 2px width for accessibility)

### API Updates

- The `currentFrameChanged` signal in the `IDebugger.Model.ISources` interface has been deprecated and will be removed in 5.0.
- The `@jupyterlab/coreutils` `LruCache` now throws an error if the `maxSize` is less than 1.
- Synchronization properties (`syncEditable` and `syncCollapse`) of the {ts:class}`cells.Cell` class and its derivatives, as well as `CodeCell.syncScrolled`, now default to `undefined` rather than `false`. In notebook initialization, these values are now only set to `true` if `undefined`, so custom notebook content factories ({ts:interface}`notebook.NotebookPanel.IContentFactory`) can explicitly set them to `true` or `false` without being overwritten later.
- JupyterLab now depends on `@jupyter/ydoc` v4, which sets the shared document dirty state to `true`
  after every change, except for `setSource()` (and the `source` setter) which is used for document
  initialization. With that, JupyterLab's document dirty indicator is now fully backed by a shared model.

### Testing with Galata

- The `runCell()` method of notebook helper now takes `options: {inplace?: boolean; wait?: boolean}` as a second argument.
  Setting the `wait` option to `false` skips waiting for the cell execution to finish, but still waits until the execution
  has been scheduled.
- When `autoGoto` is enabled, the workspace is now reset automatically; to opt out, set `resetWorkspace` fixture to `false`.
- The galata's `page.waitForCondition()` now uses a default timeout of 15 seconds, simplifying debugging and reducing time to retry.
  The `timeout` argument can be used to control the timeout duration.
- Errors after page fixture teardown are now gracefully ignored to prevent the errors from delayed server requests
  from failing tests during the teardown phase.

## JupyterLab 4.5.0 to 4.5.1

### IDefaultContentProvider

As part of the 4.5.0 release, a new token `IDefaultContentProvider` was wrongfully made public. The 4.5.1 release makes it deprecated and the token will be removed in 5.0.

## JupyterLab 4.4 to 4.5

### File Browser updates

The file browser now emits a `selectionChanged` signal when the selected files and folders change.

If you maintain an extension which implements a subclass of `DirListing` that changes selection, it is recommended to
emit the `selectionChanged` signal when the selection changes. This will ensure that any listeners to the
`selectionChanged` signal are notified of the change.

### API updates

- The `NbConvert.IManager` interface was fixed to not require classes implementing the interface to provide a
  concrete `NbConvertManager` class. In addition, this interface now includes an optional `exportAs` method
  to export (and optionally download) a notebook to a specific format.
- The `NbConvertManager.IExportFormats` interface was moved to the `NbConvert` namespace. You should now use `NbConvert.IExportFormats` instead of `NbConvertManager.IExportFormats`.
  `NbConvertManager.IExportFormats` was however kept for backward compatibility.
- The `renameDialog` function has been deprecated. To display a rename dialog, use `DocumentManagerDialogs.rename` instead.

### `extra_labextensions_path` ordering

The default labextension paths now take precedence over those found in `extra_labextensions_path`. In other words,
`BaseExtensionApp.labextensions_path` now lists the extensions from `LabApp.labextensions_path`
before those found in `extra_labextensions_path`.

## JupyterLab 4.3 to 4.4

### Icons

The `@jupyterlab/debugger` icons were moved to `@jupyterlab/ui-components`.
The **icons in use** are in the `ui-components/style/icons/debugger` folder, while the **unused icons** in the `@jupyterlab/debugger` package are in the `ui-components/style/unused/` folder.

```{eval-rst}
.. list-table:: Updated imports
   :header-rows: 1

   * - Before
     - After
   * - ``import { closeAllIcon } from '@jupyterlab/debugger/lib/icons';``
     - ``import { closeAllIcon } from '@jupyterlab/ui-components';``
   * - ``import { continueIcon } from '@jupyterlab/debugger/lib/icons';``
     - ``import { runIcon } from '@jupyterlab/ui-components';`` or ``import { runIcon as continueIcon } from '@jupyterlab/ui-components';``
   * - ``import { exceptionIcon } from '@jupyterlab/debugger/lib/icons';``
     - ``import { exceptionsIcon } from '@jupyterlab/ui-components';`` or ``import { exceptionsIcon as exceptionIcon } from '@jupyterlab/ui-components';``
   * - ``import { openKernelSourceIcon } from '@jupyterlab/debugger/lib/icons';``
     - ``import { openKernelSourceIcon } from '@jupyterlab/ui-components';``
   * - ``import { pauseIcon } from '@jupyterlab/debugger/lib/icons';``
     - ``import { pauseIcon } from '@jupyterlab/ui-components';``
   * - ``import { stepIntoIcon } from '@jupyterlab/debugger/lib/icons';``
     - ``import { stepIntoIcon } from '@jupyterlab/ui-components';``
   * - ``import { stepOutIcon } from '@jupyterlab/debugger/lib/icons';``
     - ``import { stepOutIcon } from '@jupyterlab/ui-components';``
   * - ``import { stepOverIcon } from '@jupyterlab/debugger/lib/icons';``
     - ``import { stepOverIcon } from '@jupyterlab/ui-components';``
   * - ``import { stopIcon } from '@jupyterlab/debugger/lib/icons';``
     - ``import { stopIcon } from '@jupyterlab/ui-components';`` or ``import { stopIcon as terminateIcon } from '@jupyterlab/ui-components';``
   * - ``import { variableIcon } from '@jupyterlab/debugger/lib/icons';``
     - ``import { variableIcon } from '@jupyterlab/ui-components';``
   * - ``import { viewBreakpointIcon } from '@jupyterlab/debugger/lib/icons';``
     - ``import { viewBreakpointIcon } from '@jupyterlab/ui-components';``
```

### TypeScript update

As a follow-up to the update to TypeScript 5.5, the `tsconfig.json` configuration of the `@jupyterlab/buildutils` package changed
the `module` option from `commonjs` to `Node16`:

```diff
index 7095bede4bd5..8c5bff0d45d8 100644
--- a/buildutils/tsconfig.json
+++ b/buildutils/tsconfig.json
@@ -3,7 +3,7 @@
  "compilerOptions": {
    "outDir": "lib",
    "rootDir": "src",
-   "module": "commonjs",
+   "module": "Node16",
    "moduleResolution": "node16"
  },
  "include": ["src/*"],
```

### Support for Conditional Rendering in GroupItem

As of JupyterLab 4.4, the `GroupItem` component now supports conditional
rendering of elements. This improvement allows the component to gracefully handle `null` or
`undefined` children, eliminating the need for placeholder elements like `<div></div>`.

**Recommended Update for Extension Authors:**
Review your usage of `GroupItem` and replace any empty elements used as placeholders
with `null` values. This change ensures cleaner and more maintainable code while leveraging
the updated rendering logic.

**Example Update:**

**Before:**

```tsx
<GroupItem spacing={8}>{condition ? <SomeComponent /> : <div></div>}</GroupItem>
```

**After:**

```tsx
<GroupItem spacing={8}>{condition ? <SomeComponent /> : null}</GroupItem>
```

This change improves both the rendering performance and the maintainability of extensions
using the `GroupItem` component.

### API updates

- The `ConfigSection.create(options: ConfigSection.IOptions)` function has been deprecated.
  : This was previously exposed as a helper function to create config sections on the Jupyter Server.
  Instead, require the `IConfigSectionManager` token in a plugin, and use then `create` method to create a config section:

```ts
const plugin: JupyterFrontEndPlugin<void> = {
  id: 'example',
  requires: [IConfigSectionManager],
  activate: (
    app: JupyterFrontEnd,
    configSectionManager: ConfigSection.IManager
  ): void => {
    const section = configSectionManager.create({ name: 'notebook' });
  }
};
```

### Plugins

- `@jupyterlab/application-extension` from 4.3 to 4.4
  : - The `@jupyterlab/application:mimedocument` plugin id has been renamed to `@jupyterlab/application-extension:mimedocument`
- `@jupyterlab/help-extension` from 4.3 to 4.4
  : - The `@jupyterlab/help-extension:licences` plugin id has been moved to the `@jupyterlab/apputils-extension` extension,
  and is now split between `@jupyterlab/apputils-extension:licenses-client` and `@jupyterlab/apputils-extension:licenses-plugin`
- `@jupyterlab/lsp-extension` from 4.3 to 4.4
  : - The `@jupyterlab/lsp:ILSPCodeExtractorsManager` plugin id has been renamed to `@jupyterlab/lsp-extension:code-extractor-manager`
- `@jupyterlab/translation-extension` from 4.3 to 4.4
  : - The `@jupyterlab/translation:translator` plugin id has been renamed to `@jupyterlab/translation-extension:translator`
- `@jupyterlab/workspaces-extension` from 4.3 to 4.4
  : - The `@jupyterlab/workspaces:commands` plugin id has been renamed to `@jupyterlab/workspaces-extension:commands`

## JupyterLab 4.2 to 4.3

### CSS styling

Previously JupyterLab was leaking CSS rules globally. Starting from 4.3, this is not the case
anymore. The side effects for extensions are:

- DOM elements attached outside the application shell may have broken styles. To fix this,
  you should add the class `jp-ThemedContainer` to the DOM elements added outside the application shell.
- DOM elements `code`, `kbd`, `pre`, `samp` and `tt` may have broken styles. To fix this,
  prepend the class `.jp-ThemedContainer` to your rule; e.g.
  `.jp-Inspector-content pre` becomes `.jp-ThemedContainer .jp-Inspector-content pre`

The `jp-Inspector-default-content` class was renamed to `jp-Inspector-placeholderContent`.
The name of this contextual help class is now consistent with the equivalent table of contents and property inspector classes.

JupyterLab 4.3 updated to its dependency on `@lumino/widget` to the `2.5.0` version, which removed the following global styling
of widgets:

```css
.lm-Widget {
  overflow: hidden;
}
```

If you notice some inconsistencies with the styling of your extension, you may need to add this general rule back to the CSS of your extension,
or (preferably) scope it to the relevant widgets.

### Testing with Galata

Playwright was updated to version 1.46.1 (or higher). The changelog for version `1.46.0` mentions a possible
breaking change when defining fixture values that are array of objects.

See the [Playwright 1.46.0 release notes](https://github.com/microsoft/playwright/releases/tag/v1.46.0) for more information.

#### Shared model

The outputs set on the shared cell model are now expected to be wrapped
in the `Y.Map` objects rather than provided as plain objects
(or pycrdt `Map` objects rather than dictionaries when set on the backend).
Further, the `"text"` entry must now be specified as an `Array<string>`
object for outputs of `"stream"` type, allowing for better performance.
The use of plain objects is deprecated and will stop working in a future version.
For reference, see PRs:

- <https://github.com/jupyterlab/jupyterlab/pull/16498>
- <https://github.com/jupyter-server/jupyter_ydoc/pull/241>

## JupyterLab 4.1 to 4.2

### API updates

- The `CodeEditor.ICoordinate` interface was corrected to not include `toJSON()`, `x`, `y`,
  `width` and `height`; these properties were never set by methods returning `ICoordinate`
  and they were never used by methods accepting it.
- `CodeEditor.getCoordinateForPosition` return type was corrected to clarify that it can return
  `null`; previously `null` could be returned despite the return type indicating it would always
  return a non-null `ICoordinate` value.
- The commands `workspace-ui:save` and `workspace-ui:save-as` were moved
  from the `@jupyterlab/apputils-extension:workspaces` plugin to a new dedicated
  `@jupyterlab/workspaces-extension` package and can be explicitly required by
  requesting the `IWorkspaceCommands` token. This token is by default provided
  by the new `@jupyterlab/workspaces-extension:commands` plugin.
  The `@jupyterlab/apputils-extension:workspaces` plugin now only defines the
  workspace MIME type renderer used to open files with `.jupyterlab-workspace`
  extension as JupyterLab workspaces.
- The cell toolbar node has been moved from the cell node to the cell input node.
  Therefore the parent of the cell toolbar has changed and can not be used directly to
  retrieve the corresponding cell node anymore.

### Shortcuts extension rework

The `@jupyterlab/shortcuts-extension` package was reworked to fix multiple bugs and increase type safety.
While this package does not expose any programmatic APIs, and changes to the theming were minimal,
the major version of the package was increased to 5.0 to reflect the extend of the changes.

No action is required from extension authors (unless you used non-public components from `/lib`),
however the authors of applications built on top of JupyterLab components are encouraged to upgrade
to this new version as it can significantly improve the user experience.

## JupyterLab 4.0 to 4.1

### Plugin manager and extension locks

Prior to JupyterLab 4.1 there was no mechanisms:
\- for users to disable/enable individual plugins (rather than entire extensions)
\- for administrators to fully block users from enabling/disabling certain extensions

This version of JupyterLab enables both with the addition of {ref}`Plugin Manager <plugin-manager>`.

If your installation had any plugins disabled these will be automatically {ref}`locked <locking-plugins>`
on the first startup to ensure that there is no change to user-exposed functionality. The plugin manager
itself can be disabled and locked using `jupyter labextension` commands, but we recommend to instead
lock individual plugins as required.

If your extension previously included a custom enable/disable setting, you may be able to replace it
with instructions pointing users to the Plugin Manager. However, please consider whether your extension
may be used in distributions which do not include Plugin Manager or have it disabled.

### Use of UI toolkit for Toolbar and ToolbarButtonComponent

The Toolbar and ToolbarButtonComponent (from the package _ui-components_) now relies on the external library
[jupyter-ui-toolkit](https://github.com/jupyterlab-contrib/jupyter-ui-toolkit).

This library uses the web component technology (<https://developer.mozilla.org/en-US/docs/Web/API/Web_components>),
and is based on [FAST](https://www.fast.design/) library by Microsoft.

See <https://github.com/jupyterlab/frontends-team-compass/issues/143> for more context on the change.

- Changes the selectors of the `Toolbar` and `ToolbarButtonComponent`.
  - The DOM of `Toolbar` is now a `jp-toolbar` component instead of a `div`.

  - The DOM of `ToolbarButtonComponent` is now `jp-button` element instead of a `button`.

    This must be taken into account since the button itself is in the shadow DOM of the `jp-button` component,
    and cannot be accessed as a child of the toolbar component.

  - The icon in the `ToolbarButtonComponent` is a direct child of the `jp-button` component.

    The icon was previously encapsulated in a span with the class `.jp-ToolbarButtonComponent-icon`.
    Accessing that icon to change its properties require now something like `jp-button > svg`.

- If you are using jest to test your extension, some new ES6 packages dependencies are added to JupyterLab.

  They need to be ignored when transforming the code with Jest. You will need to update the
  `transformIgnorePatterns` to add:

  ```
  const esModules = [
    '@microsoft',
    '@jupyter/react-components',
    '@jupyter/web-components',
    'exenv-es6',
    ...
  ].join('|');
  ```

- Some CSS rules for `button` with the class `.jp-ToolbarButtonComponent` has been kept for backward compatibility.

  These rules are now **deprecated** and will be removed in JupyterLab 5.
  The `button` elements in toolbars must be updated to `jp-button`, from
  [jupyter-ui-toolkit](https://github.com/jupyterlab-contrib/jupyter-ui-toolkit).

### CSS class name change in the `WindowedList` superclass of `StaticNotebook`

- The class `.jp-WindowedPanel-window` has been renamed to `.jp-WindowedPanel-viewport`.
- The notebook scroll container is now `.jp-WindowedPanel-outer` rather than `.jp-Notebook`
- Galata notebook helpers `getCell` and `getCellCount` were updated accordingly

### Change of notebook focus handling impacting command-mode shortcut selectors

Previously, focus in the notebook would revert to the notebook HTML node
when switching to command mode, which was preventing {kbd}`Tab` navigation
between cells, especially impacting users with accessibility needs.
In JupyterLab 4.1+ the focus stays on the active cell when switching to command
mode; this requires all shortcut selectors to be adjusted as follows:

- `.jp-Notebook:focus.jp-mod-commandMode`, `.jp-Notebook:focus`, and `[data-jp-traversable]:focus` should be replaced with:
  \- `.jp-Notebook.jp-mod-commandMode :focus:not(:read-write)` for JupyterLab 4.1.0+
  \- `.jp-Notebook.jp-mod-commandMode:not(.jp-mod-readWrite) :focus` for JupyterLab 4.1.1+
- `[data-jp-kernel-user]:focus` should be replaced with:
  \- `[data-jp-kernel-user] :focus:not(:read-write)` for JupyterLab 4.1.0+
  \- `[data-jp-kernel-user]:not(.jp-mod-readWrite) :focus:not(:read-write)` for JupyterLab 4.1.1+

Please note that `:not(:read-write)` fragment disables shortcuts
when text fields (such as cell editor) are focused to avoid intercepting
characters typed by the user into the text fields, however if your shortcut
does not correspond to any key/typographic character (e.g. most shortcuts
with {kbd}`Ctrl` modifier) you may prefer to drop this fragment
if you want the shortcut to be active in text fields.

Further, JupyterLab 4.1.1 introduced indicator class `.jp-mod-readWrite`
that is applied to the notebook node when the active element accepts
keyboard input as defined by `:read-write` selector. This indicator
class is required to detect `:read-write` elements which are nested
within an _open_ shadow DOM (such as Panel framework widgets).

If your framework uses a _closed_ shadow DOM, or expects keyboard
interactions on elements that are not recognised as editable by browser
heuristics of `:read-write` selector, you need to set a data attribute
`lm-suppress-shortcuts` on the outer host element to suppress shortcuts.

To prevent breaking the user experience these changes are made transparently
in the background, but will emit a warning and extension developers should
make the change at the source before the next major JupyterLab release.

### Visibility of `StatusBar` elements at high magnifications

- Statusbar items are now hidden by default at high magnification/low resolution to prevent overlap for those using the application at high magnifications.
- An additional `priority` property has been added to the options of `IStatusBar.registerStatusItem` method to allow the status bar item to remain visible;
  the intended usage is for small statusbar items that either add functionality that would be particularly useful at high zoom or is inaccessible otherwise.

## JupyterLab 3.x to 4.x

Because of significant type changes from JupyterLab 3.x to 4.x, we recommend **publishing a new major version**
of your extension to work with each major version of JupyterLab. For examples of extensions that use different
major versions for Lab 3 and Lab 4, see [jupyterlab-vim](https://github.com/jupyterlab-contrib/jupyterlab-vim)
and [jupyter-ai](https://github.com/jupyterlab/jupyter-ai).

### Upgrading extension using the upgrade script

JupyterLab 4.x provides a script to upgrade an existing extension to use the new extension system and packaging.

:::{note}
Back up your extension - the best if you use a version control like git, is to work on a new branch.
:::

First, make sure to update to JupyterLab 4 and install `copier` and some dependencies. With `pip`:

```bash
pip install -U jupyterlab[upgrade-extension]
```

Or with `conda`:

```bash
conda install -c conda-forge jupyterlab=4 "copier=9" jinja2-time
```

Then at the root folder of the extension, run:

```bash
python -m jupyterlab.upgrade_extension .
```

The upgrade script creates the necessary files for packaging the JupyterLab extension as a Python package.
The script will ask you for all files if you want to override them or not. By default the configuration files
will be overridden for the newer version. In particular, if you were using Python setuptools (aka `setup.py`
and/or `setup.cfg`), you will like need to update the `pyproject.toml` file (see
[PEP example](https://peps.python.org/pep-0621/#example)).

The upgrade script also updates the dependencies in `package.json` to the `^4.0.0` packages.

For more details about the new file structure and packaging of the extension, check out the extension tutorial: {ref}`extension-tutorial`

:::{note}
You will need to modify the code of your extension if it is impacted by the API changes mentioned below.
:::

### jlpm

The utility `jlpm` uses Yarn 3 (previously Yarn 1). This will require updating your
package configuration.

- Create a file `.yarnrc.yml` containing:

```yaml
nodeLinker: node-modules
```

- Add to `.gitignore`

```
.yarn/
```

- Run `jlpm`
  This will reset your `yarn.lock` content as its format has changed.

:::{note}
You can find more information on upgrading Yarn from version 1 to version 3 in
[Yarn documentation](https://v3.yarnpkg.com/getting-started/migration).
:::

If you are hit by multiple versions of the same packages (like `@lumino/widgets`),
TypeScript may complain that the types are not matching. One possible solution
is to force packages deduplication using:

```sh
jlpm dlx yarn-berry-deduplicate
```

### API breaking changes

:::{note}
With JupyterLab 4.x, the npm package version policy changed to not bump major version with
the Python package unless required to ease extension compatibility.
:::

Here is a list of JupyterLab npm packages that encountered API changes and therefore have
bumped their major version (following semver convention). We want to point out particularly
`@jupyterlab/documentsearch` and `@jupyterlab/toc` API that have been fully reworked.

- `@jupyterlab/application` from 3.x to 4.x
  : - Major version bump to allow alternate `ServiceManager` implementations in `JupyterFrontEnd`.
  Specifically this allows the use of a mock manager.
  This also makes the `JupyterLab.IOptions` more permissive to not require a shell when options are
  given and allow a shell that meets the `ILabShell` interface.
  As a consequence, all other `@jupyterlab/` packages have their major version bumped too.
  See <https://github.com/jupyterlab/jupyterlab/pull/11537> for more details.
  - Rename token `@jupyterlab/apputils:IConnectionLost` to `@jupyterlab/application:IConnectionLost`.
- `@jupyterlab/apputils` from 3.x to 4.x
  : - Rename `IToolbarWidgetRegistry.registerFactory` to `IToolbarWidgetRegistry.addFactory`
  - `ISanitizer` and `ISanitizer.IOptions` are deprecated in favor of `IRenderMime.ISanitizer` and
    `IRenderMime.ISanitizerOptions` in `@jupyterlab/rendermime-interfaces`.
  - Global `sessionContextDialogs` is removed; you should request the token `ISessionContextDialogs` (from `@jupyterlab/apputils`).
- `@jupyterlab/attachments` from 3.x to 4.x
  : Removed `modelDB` from `IAttachmentsModel.IOptions`.
- `@jupyterlab/buildutils` from 3.x to 4.x
  : - The `create-theme` script has been removed. If you want to create a new theme extension, you
  should use the [TypeScript extension template](https://github.com/jupyterlab/extension-template)
  (choosing `theme` as `kind` ) instead.
  - The `add-sibling` script has been removed. Check out {ref}`source-dev-workflow` instead.
  - The `exitOnUuncaughtException` util function has been renamed to `exitOnUncaughtException` (typo fix).
- `@jupyterlab/cells` from 3.x to 4.x
  : - `MarkdownCell.toggleCollapsedSignal` renamed `MarkdownCell.headingCollapsedChanged`
  To support notebook windowing, cell widget children (e.g. the editor or the output area) are not instantiated
  when the cell is attached to the notebook. You can test for `isPlaceholder()` to see if the cell has been
  fully instantiated or wait for the promise `ready` to be resolved. Additionally an attribute `inViewport`
  and a signal `inViewportChanged` are available to test if the cell is attached to the DOM.
  If you instantiate standalone cells outside of a notebook, you will probably need to set the constructor option
  `placeholder` to `false` to ensure direct rendering of the cell.
  - `InputArea.defaultContentFactory` and `Cell.defaultContentFactory` have been removed. If you need it, you
    can request the token `IEditorServices` from `@jupyterlab/codeeditor`. Then you can use
    `new Cell.ContentFactory({ editorFactory: token.factoryService.newInlineEditor });`.
- `@jupyterlab/celltags` from 3.x to 4.0
  The `@jupyterlab/celltags` package has been removed and replaced by a widget in `@jupyterlab/celltags-extension`.
  This widget is now rendered using `@jupyterlab/metadataform`.
- `@jupyterlab/codeeditor` from 3.x to 4.0
  : - `CodeEditor.IEditor` has changed:
  : - `resizeToFit()` is removed - `addKeydownHandler()` is removed - you should add a CodeMirror extension `EditorView.domEventHandlers` with
  : `Prec.high` (to ensure it is not captured by keyboard shortcuts). - `injectExtension()` added as experimental to inject a CodeMirror extension - you should prefer registering
  : new extensions with `IEditorExtensionRegistry`.
  - `CodeEditor.IOptions` has two new optional attributes:
    : - `extensions?: Extensions[]` to provide custom extensions at editor instantiation
    - `inline?: boolean` whether the editor is a subpart of a document (like the notebook) or not.
  - `CodeEditorWrapper.IOptions` has changed to `{ factory, model, editorOptions }`.
  - `CodeViewerWidget.IOptions` has changed to `{ factory, model, editorOptions }`.
- `@jupyterlab/codemirror` from 3.x to 4.0
  : - Configuration parameters changes:
  : - `fontFamily`, `fontSize` and `lineHeight`: grouped in a nested `customStyles` dictionary. - `insertSpaces`: changed for `indentUnit` that can take a value within ['Tab', '1', '2', '4', '8'] - `lineWrap`: changed - it is now a boolean. - `showTrailingSpace`: renamed `highlightTrailingWhitespace` - `coverGutterNextToScrollbar`: removed - `electricChars`: removed - `extraKeys`: removed - you should register new keymap using the CodeMirror extension `keymap.of(KeyBinding[])` - `handlePaste`: removed - `keymap`: removed - `lineSeparator`: removed - Line separator are normalized to `\n` - `lineWiseCopyCut`: removed - this is the default behavior - `scrollbarStyle`: removed - `styleSelectedText`: removed - `selectionPointer`: removed - `wordWrapColumn`: removed
  - `Mode` has been removed. You can instead request the token `IEditorLanguageHandler`. That provides
    similar API:
    \- `Mode.registerModeInfo` -> `IEditorLanguageHandler.addLanguage`
    \- `Mode.ensure()` -> `IEditorLanguageHandler.getLanguage()`
    \- `Mode.modeList` -> `IEditorLanguageHandler.getLanguages()`
    \- `Mode.run()` -> `IEditorLanguageHandler.highlight()`
    \- `Mode.findBest()` -> `IEditorLanguageHandler.findBest()`
    \- `Mode.findByName()` -> `IEditorLanguageHandler.findByName()`
    \- `Mode.findByMIME()` -> `IEditorLanguageHandler.findByMIME()`
    \- `Mode.findByExtension()` -> `IEditorLanguageHandler.findByExtension()`
  - `EditorSyntaxStatus` moved to `@jupyterlab/fileeditor`
- `@jupyterlab/codemirror-extension` from 3.x to 4.0
  : - Moved commands:
  \- `codemirror:change-theme` -> `fileeditor:change-theme` (moved to `@juptyerlab/fileeditor-extension`)
  \- `codemirror:change-mode` -> `fileeditor:change-language` (moved to `@juptyerlab/fileeditor-extension`)
  \- `codemirror:find` -> `fileeditor:find` (moved to `@juptyerlab/fileeditor-extension`)
  \- `codemirror:go-to-line` -> `fileeditor:go-to-line` (moved to `@juptyerlab/fileeditor-extension`)
  - Removed command: `codemirror:change-keymap`
  - Moved plugins:
    \- `@jupyterlab/codemirror-extension:commands` integrated within `@jupyterlab/fileeditor-extension:plugin`
    \- `@jupyterlab/codemirror-extension:editor-syntax-status` -> `@jupyterlab/fileeditor-extension:editor-syntax-status`
    \- `@jupyterlab/codemirror-extension:editor-syntax-status` -> `@jupyterlab/fileeditor-extension:editor-syntax-status`
- `@jupyterlab/completer` from 3.x to 4.x
  : Major version was bumped following major refactor aimed at performance improvements and enabling easier third-party integration.
  - Adding custom completion suggestions (items):
    : - In 3.x and earlier adding custom completion items required re-registering the completer connector for each file/cell
    using `register` method of old manager provided by `ICompletionManager` token; in 4.x this token and associated
    `ICompletableAttributes` interface was removed and a proper method of registering a custom source of completions
    (a provider of completions) was added. To create a completer provider for JupyterLab, users need to implement the
    `ICompletionProvider` interface and then register this provider with `ICompletionProviderManager` token.
    - In 3.x merging completions from different sources had to be performed by creating a connector internally merging
      results from other connectors. in 4.x `IProviderReconciliator` is used to merge completions from multiple providers,
      and can be customised in constructor for custom completion handlers (`CompletionHandler`); customizing reconciliator
      in JupyterLab-managed completers is not yet possible.
  - Rendering with `Completer.IRenderer`:
    : - In 3.x it was not possible to easily swap the renderer of JupyterLab-managed completers.
    In 4.x the renderer from the completion provider with highest rank is now used for all
    JupyterLab-managed completers. This behaviour is subject to revision in the future (please leave feedback).
    - Completer box is now using delayed rendering for off-screen content to improve time to first paint
      for top suggestions. To position the completer without rendering all items we search for the widest
      item using heuristic which can be adjusted in custom renderers (`itemWidthHeuristic`).
    - The documentation panel now implements a loading indicator (a progress bar) customizable via
      optional `createLoadingDocsIndicator` renderer method.
    - `createItemNode` was removed in favour of `createCompletionItemNode` which is now required.
    - `createCompletionItemNode` is no longer responsible for sanitization of labels which is now a
      responsibility of the model (see below).
  - Model:
    : - In 3.x it was not possible to easily swap the model of JupyterLab-managed completers.
    In 4.x the model factory from the completion provider with highest rank is now used for
    JupyterLab-managed completers. This behaviour is subject to revision in the future (please leave feedback).
    - Old methods for updating and accessing the completion items: `setOptions`, `options`, and `items` were removed
      in favour of `completionItems` and `setCompletionItems` which are now required members of `Completer.IModel`.
    - New signal `queryChanged` was added and has to be emitted by models.
    - Model is now responsible for sanitization of labels and preserving original label on `insertText` attribute
      (if not already defined); this change was required to properly handle escaping of HTML tags.

- `@jupyterlab/codeeditor` from 3.x to 4.x
  : - Remove `ISelectionStyle` (and therefore `defaultSelectionStyle` and `IEditor.selectionStyle`). This was envisaged
  for real-time collaboration. But this is not used in the final implementation.
- `@jupyterlab/console` from 3.x to 4.x
  : The type of `IConsoleHistory.sessionContext` has been updated to `ISessionContext | null` instead of `ISessionContext`.
  This might break the compilation of plugins accessing the `sessionContext` from a `ConsoleHistory`,
  in particular those with the strict null checks enabled.
- `@jupyterlab/coreutils` from 3.x to 4.x
  : The `Time` namespace does not use the `moment` library anymore for managing dates. Instead it switched to using
  the `Intl` API now available in modern web browsers. The `Time.format` function is still available but does not accept the
  `timeFormat` argument anymore.
- `@jupyterlab/debugger` from 3.x to 4.x
  : - The command `debugger:pause` command ID has been renamed `debugger:pause-on-exceptions` to avoid ambiguity with
  pausing the current running thread.
- `@jupyterlab/docmanager` from 3.x to 4.x
  : - The `renameDialog` now receives the `DocumentRegistry.Context` instead of a path.
  - The interface `DocumentManager.IWidgetOpener` is now `IDocumentWidgetOpener` and is provided
    by a new plugin `@jupyterlab/docmanager-extension:opener`.
    The `IDocumentWidgetOpener` interface also now defines an `` `opened` `` signal that is emitted when a widget is opened.
  - Removed the property `docProviderFactory` from the interface `DocumentManager.IOptions`.
- `@jupyterlab/docregister` from 3.x to 4.x
  : - `TextModelFactory.preferredLanguage(path: string)` will always return `''`. The editor languages is not available globally to provided it.
  You can recover the feature if needed, by requesting the token `IEditorLanguageHandler` from `@jupyterlab/codemirror`. Then you can use
  `token.findByFileName(widget.context.path)?.name ?? ''`.
- `@jupyterlab/docprovider` from 3.x to 4.x
  : This package is no longer present in JupyterLab. For documentation related to Real-Time Collaboration, please check out
  [RTC's documentation](https://jupyterlab.readthedocs.io/en/latest/user/rtc.html)
- `@jupyterlab/docregistry` from 3.x to 4.x
  : - Removed the property `docProviderFactory` from the interface `Context.IOptions`.
  - The constructor of the class `DocumentModel` receives a parameter `DocumentModel.IOptions`.
  - The method `IModelFactory.createNew` receives a parameter `DocumentRegistry.IModelOptions`.
  - The method `TextModelFactory.createNew` receives a parameter `DocumentModel.IOptions`.
- `@jupyterlab/documentsearch` from 3.x to 4.x
  : - `@jupyterlab/documentsearch:plugin` has been renamed to `@jupyterlab/documentsearch-extension:plugin`
  - `@jupyterlab/documentsearch:labShellWidgetListener` has been renamed to `@jupyterlab/documentsearch-extension:labShellWidgetListener`

  This may impact application configuration (for instance if the plugin was disabled).
  The search provider API has been fully reworked. But the logic is similar, for new type of documents
  you will need to register a `ISearchProviderFactory` to the `ISearchProviderRegistry`. The
  factory will build a `ISearchProvider` for the document widget.

- `@jupyterlab/extensionmanager` from 3.x to 4.x
  : The frontend API has been drastically reduced to fetch all information from the backend. It is now advised
  that you implement a custom `ExtensionManager` class for your needs rather than overriding the frontend plugins.
  See `jupyterlab/extensions/pypi.py` for an example using PyPI.org and pip. You can then register your manager
  by defining an entry point in the Python package; see `pyproject.toml::project.entry-points."jupyterlab.extension-manager_v1"`.
- `@jupyterlab/fileeditor` from 3.x to 4.x
  : Remove the class `FileEditorCodeWrapper`, instead, you can use `CodeEditorWrapper` from `@jupyterlab/codeeditor`.
- `@jupyterlab/filebrowser` from 3.x to 4.x
  : - Remove the property `defaultBrowser` from the interface `IFileBrowserFactory`. The default browser is now provided by it own
  plugin by requiring the token `IDefaultFileBrowser`.
  - Remove the `useFuzzyFilter` setter from the `FileBrowser` class.
- `@jupyterlab/filebrowser-extension` from 3.x to 4.x
  : Remove command `filebrowser:create-main-launcher`. You can replace by `launcher:create` (same behavior)
  All launcher creation actions are moved to `@jupyterlab/launcher-extension`.
- `@jupyterlab/imageviewer-extension` from 3.x to 4.x
  : Removed `addCommands` from public API
- `@jupyterlab/mainmenu` from 3.x to 4.x
  : - `IMainMenu.addMenu` signature changed from `addMenu(menu: Menu, options?: IMainMenu.IAddOptions): void`
  to `addMenu(menu: Menu, update?: boolean, options?: IMainMenu.IAddOptions): void`
  - Removed `createEditMenu`, `createFileMenu`, `createKernelMenu`, `createViewMenu`, `createRunMenu`,
    `createTabsMenu`, `createHelpMenu` from public API.
- `@jupyterlab/notebook` from 3.x to 4.x
  : - `NotebookWidgetFactory.IOptions` has no `sessionDialogs` option any more.
  - The `NotebookPanel._onSave` method is now `private`.
  - `NotebookActions.collapseAll` method renamed to `NotebookActions.collapseAllHeadings`.
  - Command `Collapsible_Headings:Toggle_Collapse` renamed to `notebook:toggle-heading-collapse`.
  - Command `Collapsible_Headings:Collapse_All` renamed to `notebook:collapse-all-headings`.
  - Command `Collapsible_Headings:Expand_All` renamed to `notebook:expand-all-headings`.
  - To support windowing, a new method `scrollToItem(index, behavior)` is available to scroll to any
    cell that may or may not be in the DOM. And new `cellInViewportChanged` signal is available to listen
    for cells entering or leaving the viewport (in windowing mode). And `scrollToCell(cell)` is now returning
    a `Promise<void>` calling internally `scrollToItem`.
  - `fullyRendered`, `placeholderCellRendered` and `remainingCellToRenderCount` have been removed.
    The defer rendering mode still exists. It will render some cells during spare CPU Idle time.
  - Settings `numberCellsToRenderDirectly`, `remainingTimeBeforeRescheduling`, `renderCellOnIdle`,
    `observedTopMargin` and `observedBottomMargin` have been removed. Instead a `windowingMode`
    with value of _defer_, _full_ or _none_ and `overscanCount` have been added to manage the rendering
    mode.
  - Added the property `sharedModel` to the interface `NotebookModel.IOptions`.
  - The method `NotebookModelFactory.createNew` receives a parameter `NotebookModelFactory.IModelOptions`.
  - The default Notebook toolbar's `restart-and-run` button now refers to the command
    `notebook:restart-run-all` instead of `runmenu:restart-and-run-all`.
  - `StaticNotebook.defaultContentFactory` has been removed. If you need it, you can request the token
    `IEditorServices` from `@jupyterlab/codeeditor`. You can obtain it by requested
    `new NotebookPanel.ContentFactory({ editorFactory: token.factoryService.newInlineEditor });`
  - `notebooktools` module does not provides anymore the `ActiveCellTool`, the `NotebookMetadataEditorTool`
    and the `CellMetadataEditorTool`. All these widget are replaced by widgets in `@jupyterlab/notebook-extension`,
    and are rendered using `@jupyterlab/metadataform`.
    The `KeySelector` has also been removed as not used anymore, replaced by the use of `@jupyterlab/metadataform`
    to provides selection for metadata keys.
- `@jupyterlab/rendermime` from 3.x to 4.x
  : - The markdown parser has been extracted to its own plugin `@jupyterlab/markedparser-extension:plugin`
  that provides a new token `IMarkdownParser` (defined in `@jupyterlab/rendermime`).
  Consequently the `IRendererFactory.createRenderer` has a new option `markdownParser`.
  - [Not breaking] `IRenderMime.IExtension` has a new optional `description: string` attribute for documentation.
- `@jupyterlab/rendermime-interfaces` from 3.x to 4.x
  Remove `IRenderMime.IRenderer.translator?` attribute; the translator object is still passed to
  the constructor if needed by the renderer factory.
- `@jupyterlab/services` from 6.x to 7.x
  : - Remove `Contents.IDrive.modelDBFactory` and `Contents.IManager.getModelDBFactory`.
  - Added `Contents.IDrive.sharedModelFactory` and `Contents.IManager.getsharedModelFactory`.
- `@jupyterlab/shared-models` from 3.x to 4.x
  : This package is no longer present in JupyterLab. For documentation related to the shared models,
  please check out [@jupyter/ydoc documentation](https://jupyter-ydoc.readthedocs.io/en/latest).
- `@jupyterlab/statusbar` from 3.x to 4.x
  : - Setting `@jupyterlab/statusbar-extension:plugin . startMode` moved to `@jupyterlab/application-extension:shell . startMode`
  - Plugin `@jupyterlab/statusbar-extension:mode-switch` renamed to `@jupyterlab/application-extension:mode-switch`
  - Plugin `@jupyterlab/statusbar-extension:kernel-status` renamed to `@jupyterlab/apputils-extension:kernel-status`
  - Plugin `@jupyterlab/statusbar-extension:running-sessions-status` renamed to `@jupyterlab/apputils-extension:running-sessions-status`
  - Plugin `@jupyterlab/statusbar-extension:line-col-status` renamed to `@jupyterlab/codemirror-extension:line-col-status`
  - `HoverBox` component moved from `@jupyterlab/apputils` to `@jupyterlab/ui-components`.
  - Removed `STATUSBAR_PLUGIN_ID` from public API.
- `@jupyterlab/terminal` from 3.x to 4.x
  : - Xterm.js upgraded from 4.x to 5.x
  - `IThemeObject.selection` renamed to `selectionBackground`
- `@jupyterlab/terminal-extension` from 3.x to 4.x
  : Removed `addCommands` from public API
- `@jupyterlab/toc` from 3.x to 4.x
  : `@jupyterlab/toc:plugin` renamed `@jupyterlab/toc-extension:registry`
  This may impact application configuration (for instance if the plugin was disabled).
  The namespace `TableOfContentsRegistry` has been renamed `TableOfContents`.
  The API has been fully reworked. The new table of content providers must implement a factory
  `TableOfContents.IFactory` that will create a model `TableOfContents.IModel<TableOfContents.IHeading>`
  for supported widget. The model provides a list of headings described by a `text` and
  a `level` and optionally a `prefix`, a `collapsed` state and a `dataset` (data
  DOM attributes dictionary).
- `@jupyterlab/ui-components` from 3.x to 4.x
  : - Major version bumped following removal of Blueprint JS dependency. Extensions using proxied
  components like `Checkbox`, `Select` or `Intent` will need to import them explicitly
  from Blueprint JS library. Extensions using `Button`, `Collapse` or `InputGroup` may
  need to switch to the Blueprint components as the interfaces of those components in JupyterLab
  do not match those of Blueprint JS.
  - Remove `Collapse` React component.
  - Form component registry changes:
    : - Rename the plugin `'@jupyterlab/ui-components-extension:form-component-registry'` to `'@jupyterlab/ui-components-extension:form-renderer-registry'`
    - Rename the `IFormComponentRegistry` token to `IFormRendererRegistry`, from `@jupyterlab/ui-components:ISettingEditorRegistry`
      to `@jupyterlab/ui-components:IFormRendererRegistry`.
    - The `FormRendererRegistry` registers `IFormRenderer` instead of `Field` renderers.
      A `IFormRenderer` defines a `fieldRenderer` (this is the renderer to set for backward compatibility)
      or a `widgetRenderer`.
      The renderer id must follow the convention `<ISettingRegistry.IPlugin.id>.<propertyName>`. This is to
      ensure a custom renderer is not used for property with the same name but different schema.
- `@jupyterlab/translation` from 3.x to 4.x
  Renamed the method `locale` into the property `languageCode` in the `NullTranslator`
- `@jupyterlab/vdom` and `@jupyterlab/vdom-extension` have been removed.
  The underlying [vdom](https://github.com/nteract/vdom) Python package is unmaintained.
  So it was decided to drop it from core packages.
- `jupyter.extensions.hub-extension` from 3.x to 4.x
  : - Renamed `jupyter.extensions.hub-extension` to `@jupyterlab/hub-extension:plugin`.
  - Renamed `jupyter.extensions.hub-extension:plugin` to `@jupyterlab/hub-extension:menu`.
- TypeScript 5.0 update
  As a result of the update to TypeScript 5.0, a couple of interfaces have had their definitions changed.
  The `anchor` parameter of `HoverBox.IOptions` is now a `DOMRect` instead of `ClientRect`.
  The `CodeEditor.ICoordinate` interface now extends `DOMRectReadOnly` instead of `JSONObject, ClientRect`.
- React 18.2.0 update
  The update to React 18.2.0 (from 17.0.1) should be propagated to extensions as well.
  Here is the documentation about the [migration to react 18](https://reactjs.org/blog/2022/03/08/react-18-upgrade-guide.html).

#### Code editor text handling

In JupyterLab 4.x, extension authors should no longer update editor text
by mutating `model.value.text` directly.

In JupyterLab 3.x, the following pattern was commonly used:

```ts
widget.content.model.value.text = 'some text';
```

In JupyterLab 4.x, extensions should update editor contents exclusively through
the shared model APIs to ensure correct synchronization and collaboration, e.g.:

```ts
widget.content.model.sharedModel.setSource('some text');
```

#### Notebook and cell metadata API changes

In JupyterLab 4.x, access patterns for notebook and cell metadata have changed.
Direct mutation of metadata objects is no longer supported.

In JupyterLab 3.x, extensions commonly accessed metadata like:

```ts
cellModel.metadata.has(key);
cellModel.metadata.get(key);
cellModel.metadata.set(key, value);
```

In JupyterLab 4.x, metadata should be accessed and modified using the dedicated
model APIs instead:

```ts
cellModel.getMetadata(key);
cellModel.setMetadata(key, value);
cellModel.deleteMetadata(key);

cellModel.metadataChanged.connect((sender, args) => {
  // react to metadata updates
});
```

### Testing with Jest

Jest has been updated to 29.2.0 (and _ts-jest_ to 29.0.0). And therefore the jest configuration provided by
`@jupyterlab/testutils` is compatible for that version. In particular:

- The unmaintained reporter `jest-summary-reporter` has been replaced by the new default `github-actions` reporter.
- The helper `flakyIt` has been removed. You can use the new [jest.retryTimes](https://jestjs.io/docs/jest-object#jestretrytimesnumretries-options) instead.

With JupyterLab 4, we fixed circular dependencies due to the `testutils` package. So it is now only a facade to export
helpers from various core packages. The exported helpers are the same as before expect for:

- `NBTestUtils.DEFAULT_CONTENT`: Removed - you could imported from `@jupyterlab/notebook/lib/testutils` but we strongly advice not to and to use your own test data.
- `NBTestUtils.DEFAULT_CONTENT_45`: Removed

### Testing with Galata

The in-page helpers are now in a JupyterLab extension to live in the common Webpack shared scoped. That new extension
is contained in the JupyterLab python package at `jupyterlab.galata`. It requires to update your Jupyter server
configuration by adding the following line:

```python
import jupyterlab

c.LabApp.extra_labextensions_path = str(Path(jupyterlab.__file__).parent / "galata")
```

:::{note}
To ease configuration, we have introduce a new helper function `jupyterlab.galata.configure_jupyter_server`. So you can
simplify the server configuration to be `jupyterlab.galata.configure_jupyter_server(c)`.
:::

Here are the changes in the JavaScript package `@jupyterlab/galata` from 4.x to 5.x:
: - `ContentsHelper` and `galata.newContentsHelper` have new constructor arguments to use Playwright API request object:
`new ContentsHelper(baseURL, page?, request?)` -> `new ContentsHelper(request?, page?)`
`galata.newContentsHelper(baseURL, page?, request?)` -> `galata.newContentsHelper(request?, page?)`
you need to provide `request` or `page`; they both are fixtures provided by Playwright.

- `galata.Mock.clearRunners(baseURL, runners, type)` -> `galata.Mock.clearRunners(request, runners, type)`
- In-pages helpers are now in an extension define in `jupyterlab/galata/extension` and
  store in `@jupyterlab/galata/lib/extension`. And the global object has been renamed `window.galata` instead
  of `window.galataip` (it still exists but it is deprecated).

### Deprecated code removed

The following deprecated API's have been removed:

- `@jupyterlab/csvviewer`: `CSVDelimiter.delimiterChanged` has been removed - dead code. You can directly access the delimiter from the `CSVViewer` widget.
- `@jupyterlab/mainmenu`: `IJupyterLabMenu` and `JupyterLabMenu` have been removed. You can use directly `IRankedMenu` and `RankedMenu` from `@jupyterlab/ui-components`
- `@jupyterlab/notebook`: `NotebookWidgetFactory` default toolbar is now empty as the button helpers are deprecated.
- `@jupyterlab/rendermime`: `RenderMimeRegistry.IUrlResolverOptions` does not accept `session`; you must set the `path` (accessible through `session.path`).
- `@jupyterlab/ui-components`:
  : - `RankedMenu.menu : Menu` has been removed as `RankedMenu` inherits from `Menu`.
  - `LabIconStyle.IProps` does not accept `kind` nor `justify`. You should use `stylesheet` or `elementPosition` respectively.

### Extension Development Changes

- The `externalExtensions` field in the `dev_mode/package.json` file corresponding to the `@jupyterlab/application-top`
  `private` package has now been removed in `4.0`. If you were using this field to develop source extensions against
  a development build of JupyterLab, you should instead switch to the federated extensions system (via the `--extensions-in-dev-mode` flag)
  or to using the `--splice-source` option. See {ref}`prebuilt-dev-workflow` and {ref}`source-dev-workflow` for more information.
- The `webpack` dependency in `@jupyterlab/builder` has been updated to `5.72` (or newer). Base rules have been updated to use the
  [Asset Modules](https://webpack.js.org/guides/asset-modules) instead of the previous `file-loader`, `raw-loader` and `url-loader`.
  This might affect third-party extensions if they were relying on specific behaviors from these loaders.
- In JupyterLab 3.x, the CSS for a \_disabled\_ prebuilt extensions would still be loaded on the page.
  This is no longer the case in JupyterLab 4.0.
- `window.jupyterlab` is not exposed anymore when starting JupyterLab with the `--expose-app-in-browser` flag.
  Use `window.jupyterapp` instead.

(extension-migration-3-5-3-6)=

## JupyterLab 3.5 to 3.6

### AsyncIterable Support

For the events service, we are using a JavaScript feature introduced in ES2018. If your code is
using TypeScript with ES2017 target (as JupyterLab 3.6), you will either need to update your
target to ES2018 or add `"ES2018"` to the [TypeScript lib option](https://www.typescriptlang.org/tsconfig#lib).

:::{note}
JupyterLab 3.6.0 was released with an updated target "ES2018". We strongly advise updating to 3.6.1,
which reverts the target back to "ES2017".
:::

### Jest configuration update

If you are using jest to test your extension, some new ES6 packages dependencies are added to JupyterLab 3.6.
They need to be ignore when transforming the code with Jest. You will need to update the
`transformIgnorePatterns` to match:

```{code-block} javascript
:emphasize-lines: 3

const esModules = [
  '@jupyterlab/',
  '@jupyter/ydoc',
  'lib0',
  'y\\-protocols',
  'y\\-websocket',
  'yjs'
].join('|');

// ...

transformIgnorePatterns: [`/node_modules/(?!${esModules}).+`]
```

For more information, have a look at {ref}`testing-with-jest`.

### Real-Time Collaboration

In JupyterLab v3.6, it is necessary to install Jupyter Server v2.0 to use real-time collaboration.
This requirement was introduced to take advantage of the new identity API in Jupyter Server v2.0.

On the other side, we also changed how JupyterLab loads documents (only in collaborative mode).
Instead of using the content API, now the provider opens a WebSocket connection to the
`YDocWebSocketHandler`, which is implemented in an external
[jupyter server extension](https://github.com/jupyter-server/jupyter_server_ydoc).

In addition, the shared models' package was moved to an external package called [@jupyter/ydoc](https://github.com/jupyter-server/jupyter_ydoc). All the extensions that depend on
`@jupyterlab/shared-models` will need to update to depend in `@jupyter/ydoc@~0.2.2`; the API should
be the same.

**API Changes:**
To be able to fix RTC and make it stable. It was necessary to change the API and make a few breaking changes.
These changes should not affect the vast majority of extensions. They will only affect a couple
of extensions focused on RTC.

It was necessary to change the paradigm of how JupyterLab loads documents and replace the locking mechanism
in the back-end. Instead of identifying the first client to open the document, it now centralizes
the process by instantiating a YDoc client in the back-end. This client is the only one that loads
the content of the document into memory and shares it with every other client connected.

The involved packages are:

- `@jupyterlab/docprovider`:
  : - The interface `IDocumentProvider`, now extends from `IDisposable`.
  Removed: `acquireLock`, `releaseLock`, `setPath`, `destroy`, `requestInitialContent` and `putInitializedState`.
  Added: `ready` and `isDisposed`.
  - `IDocumentProviderFactory.IOptions` is now templated with `T extends ISharedDocument = ISharedDocument`.
    And the `ymodel` attribute has been renamed `model` typed `T` (relaxing typing from `YDocument` to `ISharedDocument`).
  - `WebSocketProviderWithLocks` has been renamed to `WebSocketProvider`.
    It does not extend `WebSocketProvider` from `y-websocket` anymore.
  - `WebSocketProvider.IOptions` has a new optional attribute, `user`.
- `@jupyterlab/services`:
  : - The interface `IManager` has a new optional property, `user` that implement {ts:interface}`services.User.IManager`.
  - The `ServiceManager` class implements the optional property `user` from the `IManager`.

(extension-migration-3-0-3-1)=

## JupyterLab 3.0 to 3.1

### New main and context menus customization

JupyterLab 3.1 introduces a new way to hook commands into {ref}`mainmenu` and {ref}`context-menu`.
It allows the final user to customize those menus through settings as it is already possible for
the shortcuts.
Using the API is not recommended any longer except to create dynamic menus.

### Jest configuration update

If you are using jest to test your extension, some new ES6 packages dependencies are added to JupyterLab.
They need to be ignore when transforming the code with Jest. You will need to update the
`transformIgnorePatterns` to match:

```
const esModules = [
  '@jupyterlab/',
  'lib0',
  'y\\-protocols',
  'y\\-websocket',
  'yjs'
].join('|');

// ...

transformIgnorePatterns: [`/node_modules/(?!${esModules}).+`]
```

For more information, have a look at {ref}`testing-with-jest`.

:::{note}
Here is an example of pull request to update to JupyterLab 3.1 in `@jupyterlab/git` extension:
<https://github.com/jupyterlab/jupyterlab-git/pull/979/files>
:::

(extension-migration-2-3)=

## JupyterLab 2.x to 3.x

Here are some helpful tips for migrating an extension from JupyterLab 2.x to JupyterLab 3.x.

### Upgrading library versions manually

To update the extensions so it is compatible with the 3.0 release, update the compatibility
range of the `@jupyterlab` dependencies in the `package.json`. The diff should be similar to:

```diff
index 6f1562f..3fcdf37 100644
^^^ a/package.json
+++ b/package.json
   "dependencies": {
-    "@jupyterlab/application": "^2.0.0",
+    "@jupyterlab/application": "^3.0.0",
```

### Upgrading library versions using the upgrade script

JupyterLab 3.0 provides a script to upgrade an existing extension to use the new extension system and packaging.

First, make sure to update to JupyterLab 3.0 and install `jupyter-packaging` and `cookiecutter`. With `pip`:

```bash
pip install jupyterlab -U
pip install jupyter-packaging cookiecutter
```

Or with `conda`:

```bash
conda install -c conda-forge jupyterlab=3 jupyter-packaging cookiecutter
```

Then at the root folder of the extension, run:

```bash
python -m jupyterlab.upgrade_extension .
```

The upgrade script creates the necessary files for packaging the JupyterLab extension as a Python package, such as
`setup.py` and `pyproject.toml`.

The upgrade script also updates the dependencies in `package.json` to the `^3.0.0` packages. Here is an example diff:

```diff
index 6f1562f..3fcdf37 100644
^^^ a/package.json
+++ b/package.json
@@ -29,9 +29,13 @@
   "scripts": {
-    "build": "tsc",
-    "build:labextension": "npm run clean:labextension && mkdirp myextension/labextension && cd myextension/labextension && npm pack ../..",
-    "clean": "rimraf lib tsconfig.tsbuildinfo",
+    "build": "jlpm build:lib && jlpm build:labextension:dev",
+    "build:prod": "jlpm build:lib && jlpm build:labextension",
+    "build:lib": "tsc",
+    "build:labextension": "jupyter-builder build .",
+    "build:labextension:dev": "jupyter-builder build --development True .",
+    "clean": "rimraf lib tsconfig.tsbuildinfo myextension/labextension",
+    "clean:all": "jlpm clean:lib && jlpm clean:labextension",
   "clean:labextension": "rimraf myextension/labextension",
   "eslint": "eslint . --ext .ts,.tsx --fix",
   "eslint:check": "eslint . --ext .ts,.tsx",
@@ -59,12 +63,12 @@
   ]
   },
   "dependencies": {
-    "@jupyterlab/application": "^2.0.0",
-    "@jupyterlab/apputils": "^2.0.0",
-    "@jupyterlab/observables": "^3.0.0",
+    "@jupyterlab/builder": "^3.0.0",
+    "@jupyterlab/application": "^3.0.0",
+    "@jupyterlab/apputils": "^3.0.0",
+    "@jupyterlab/observables": "^3.0.0",
   "@lumino/algorithm": "^1.2.3",
   "@lumino/commands": "^1.10.1",
   "@lumino/disposable": "^1.3.5",
@@ -99,6 +103,13 @@
-    "typescript": "~3.8.3"
+    "typescript": "~4.0.1"
   },
   "jupyterlab": {
-    "extension": "lib/plugin"
+    "extension": "lib/plugin",
+    "outputDir": "myextension/labextension/"
   }
}
```

On the diff above, we see that additional development scripts are also added, as they are used by the new extension system workflow.

The diff also shows the new `@jupyterlab/builder` as a `devDependency`.
`@jupyterlab/builder` is a package required to build the extension as a federated (prebuilt) extension.
It hides away internal dependencies such as `webpack`, and produces the assets that can then be distributed as part of a Python package.

Extension developers do not need to interact with `@jupyterlab/builder` directly, but instead can use the
`jupyter-builder build` command. This command is run automatically as part of the `build` script
(`jlpm build`).

For more details about the new file structure and packaging of the extension, check out the extension tutorial: {ref}`extension-tutorial`

### Publishing the extension to PyPI and conda-forge

Starting from JupyterLab 3.0, extensions can be distributed as a Python package.

The extension tutorial provides explanations to package the extension so it can be
published on PyPI and conda forge: {ref}`extension-tutorial-publish`.

:::{note}
While publishing to PyPI is the new recommended way for distributing extensions to users,
it is still useful to continue publishing extensions to `npm` as well,
so other developers can extend them in their own extensions.
:::

(extension-migration-1-2)=

## JupyterLab 1.x to 2.x

Here are some helpful tips for migrating an extension from JupyterLab 1.x to
JupyterLab 2.x. We will look at two examples of extensions that cover most of
the APIs that extension authors might be using:

- `@jupyterlab/debugger` migration pull request:
  <https://github.com/jupyterlab/debugger/pull/337/files>
- `@jupyterlab/shortcutui` migration pull request:
  <https://github.com/jupyterlab/jupyterlab-shortcutui/pull/53/files>

### Upgrading library versions

The `@phosphor/*` libraries that JupyterLab 1.x uses have been renamed to
`@lumino/*`. Updating your `package.json` is straightforward. The easiest
way to do this is to look in the
[JupyterLab core packages code base](https://github.com/jupyterlab/jupyterlab/tree/main/packages)
and to simply adopt the versions of the relevant libraries that are used
there.

:::{figure} images/extension_migration_dependencies_debugger.png
:align: center
:alt: Updating the debugger extension's libraries in package.json
:class: jp-screenshot

Updating the debugger extension's libraries in `package.json`
:::

:::{figure} images/extension_migration_dependencies_shortcuts.png
:align: center
:alt: Updating the shortcuts UI extension's libraries in package.json
:class: jp-screenshot

Updating the shortcuts UI extension's libraries in `package.json`
:::

:::{tip}
In these examples, note that we are using the `2.0.0-beta.x` version of
many libraries. This was to test the extensions against the JupyterLab 2.0
beta release before the final version. For the final release, your
`package.json` should depend on version `^2.0.0` of these packages.
:::

Migrating from `@phosphor` to `@lumino`
^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^-

The foundational packages used by JupyterLab are now all prefixed with the NPM
namespace `@lumino` instead of `@phosphor`. The APIs for these packages
have not changed. The `@phosphor` namespaced imports need to be updated to
the new `@lumino` namespaced packages:

```{eval-rst}
.. list-table:: Update from ``@phosphor/...`` to ``@lumino/...``

  * - ``@phosphor/application``
    - ``@lumino/application``
  * - ``@phosphor/collections``
    - ``@lumino/collections``
  * - ``@phosphor/commands``
    - ``@lumino/commands``
  * - ``@phosphor/coreutils``
    - ``@lumino/coreutils``
  * - ``@phosphor/datagrid``
    - ``@lumino/datagrid``
  * - ``@phosphor/datastore``
    - ``@lumino/datastore``
  * - ``@phosphor/default-theme``
    - ``@lumino/default-theme``
  * - ``@phosphor/disposable``
    - ``@lumino/disposable``
  * - ``@phosphor/domutils``
    - ``@lumino/domutils``
  * - ``@phosphor/dragdrop``
    - ``@lumino/dragdrop``
  * - ``@phosphor/keyboard``
    - ``@lumino/keyboard``
  * - ``@phosphor/messaging``
    - ``@lumino/messaging``
  * - ``@phosphor/properties``
    - ``@lumino/properties``
  * - ``@phosphor/signaling``
    - ``@lumino/signaling``
  * - ``@phosphor/virtualdom``
    - ``@lumino/virtualdom``
  * - ``@phosphor/widgets``
    - ``@lumino/widgets``
```

:::{warning}
`p-` prefixed CSS classes, `data-p-` attributes and `p-` DOM events
are deprecated. They will continue to work until the next major release of
Lumino.

- `.p-` CSS classes such as `.p-Widget` should be updated to `.lm-`,
  e.g. `.lm-Widget`
- `data-p-` attributes such as `data-p-dragscroll` should be updated to
  `data-lm-`, e.g. `data-lm-dragscroll`
- `p-` DOM events such as `p-dragenter` should be updated to `lm-`,
  e.g. `lm-dragenter`
  :::

Updating former `@jupyterlab/coreutils` imports
^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^-

JupyterLab 2.0 introduces several new packages with classes and tokens that
have been moved out of `@jupyterlab/coreutils` into their own packages. These
exports have been moved.

:::{tip}
It might be helpful to delete `node_modules` and `yarn.lock` when
updating these libraries.
:::

| Export                   | Package                       |
| ------------------------ | ----------------------------- |
| `DataConnector`          | `@jupyterlab/statedb`         |
| `Debouncer`              | `@lumino/polling`             |
| `DefaultSchemaValidator` | `@jupyterlab/settingregistry` |
| `IDataConnector`         | `@jupyterlab/statedb`         |
| `IObjectPool`            | `@jupyterlab/statedb`         |
| `IPoll`                  | `@lumino/polling`             |
| `IRateLimiter`           | `@lumino/polling`             |
| `IRestorable`            | `@jupyterlab/statedb`         |
| `IRestorer`              | `@jupyterlab/statedb`         |
| `ISchemaValidator`       | `@jupyterlab/settingregistry` |
| `ISettingRegistry`       | `@jupyterlab/settingregistry` |
| `IStateDB`               | `@jupyterlab/statedb`         |
| `nbformat`               | `@jupyterlab/nbformat`        |
| `Poll`                   | `@lumino/polling`             |
| `RateLimiter`            | `@lumino/polling`             |
| `RestorablePool`         | `@jupyterlab/statedb`         |
| `SettingRegistry`        | `@jupyterlab/settingregistry` |
| `Settings`               | `@jupyterlab/settingregistry` |
| `StateDB`                | `@jupyterlab/statedb`         |
| `Throttler`              | `@lumino/polling`             |

### Using `Session` and `SessionContext` to manage kernel sessions

:::{note}
For full API documentation and examples of how to use
`@jupyterlab/services`,
[consult the repository](https://github.com/jupyterlab/jupyterlab/tree/main/packages/services#readme).
:::

`ConsolePanel` and `NotebookPanel` now expose a
`sessionContext: ISessionContext` attribute that allows for a uniform way to
interact with kernel sessions.

Any widget that matches the `interface IDocumentWidget` has a
`context: DocumentRegistry.IContext` attribute with a
`sessionContext: ISessionContext` attribute.

For example, consider how the `@jupyterlab/debugger` extension's
`DebuggerService` updated its `isAvailable()` method.

:::{figure} images/extension_migration_session.png
:align: center
:alt: Updating the isAvailable method of the debugger service
:class: jp-screenshot

From the [PR migrating the debugger extension to JupyterLab 2.0](https://github.com/jupyterlab/debugger/pull/337/files#diff-22ccf3ebb0cb6b300ee90a38b88edff8)
:::

:::{note}
`await kernel.ready` is no longer necessary before the kernel connection
`kernel` can be used. Kernel messages will be buffered as needed while a
kernel connection is coming online, so you should be able to use a kernel
connection immediately. If you want to retrieve the kernel info (or if for
some other reason you want to wait until at least one message has returned
from a new kernel connection), you can do `await kernel.info`.
:::

### Using the new icon system and `LabIcon`

:::{note}
For full API documentation and examples of how to use
the new icon support based on `LabIcon` from `@jupyterlab/ui-components`,
[consult the repository](https://github.com/jupyterlab/jupyterlab/tree/main/packages/ui-components#readme).
:::
