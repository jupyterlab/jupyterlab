% Copyright (c) Jupyter Development Team.

% Distributed under the terms of the Modified BSD License.

(working-with-files)=

# Working with Files

## Opening Files

The file browser and File menu enable you to work with files and
folders on your system. This includes opening, creating, deleting,
renaming, downloading, copying, and sharing files and folders.

The file browser is in the left sidebar Files tab:

```{image} ../images/files-menu-left.png
:align: center
:alt: Arrow pointing to the file browser in the upper left sidebar.
:class: jp-screenshot
```

Many actions on files can also be carried out in the File menu:

```{image} ../images/files-menu-top.png
:align: center
:alt: The File menu open including options like "New", "Save All."
:class: jp-screenshot
```

(open-file)=

To open any file, double-click on its name in the file browser:

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/Rh-vwjTwBTI?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

(newtab)=

You can also drag a file into the main work area to create a new tab:

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/uwMmHeDmRxk?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

(multiple-viewers)=

Many files types have {ref}`multiple viewers/editors <file-and-output-formats>`.
For example, you can open a Markdown file in a {ref}`text editor <file-editor>` or as rendered HTML.
A JupyterLab extension can also add new viewers/editors for files.
To open a file in a non-default viewer/editor, right-click on its name in the
file browser and use the "Open With..." submenu to select the viewer/editor:

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/1kEgUqAeYo0?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

(single-doc-sync)=

A single file can be open simultaneously in multiple viewer/editors and
they will remain in sync:

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/87ALbxm1Y3I?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

(file-navigation)=

The file system can be navigated by double-clicking on folders in the
listing or clicking on the folders at the top of the folder listing:

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/2OHwJzjG-l4?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

(file-share)=

Right-click on a file or folder and select "Copy Shareable Link" to
copy a URL that can be used to open JupyterLab with that file or
folder open.

```{image} ../images/files-shareable-link.png
:align: center
:alt: The Copy Shareable Link option in the context menu of a file. Copy Shareable
:  Link is the last entry on the list.
:class: jp-screenshot
```

(file-copy-path)=

Right-click on a file or folder and select "Copy Path" to copy the
filesystem relative path. This can be used for passing arguments to open
files in functions called in various kernels.
If you want to copy the filesystem absolute path, you must add the jupyterlab server config `LabServerApp.copy_absolute_path=True` and `ServerApp.root_dir = 'xxx'`.

### Opening a file from a URL

Choose **File → Open from URL…** and enter the file URL. JupyterLab uses the
filename from the server's `Content-Disposition` header when available.
Otherwise, it uses the last part of the URL path. If that name has no
extension, JupyterLab can add one when the server's `Content-Type` identifies
a single registered extension. For example, `application/x-ipynb+json` turns
`123` into `123.ipynb`. Generic types such as `application/json` leave `123`
unchanged.

For a URL on another origin (a different scheme, host, or port), the server
must allow the cross-origin request and expose the filename header to the
browser. To share the original filename, send both headers below in addition
to the appropriate `Access-Control-Allow-Origin` header.

```http
Content-Disposition: attachment; filename="lesson.ipynb"
Access-Control-Expose-Headers: Content-Disposition
```

## Creating Files and Activities

(file-create-plus)=

Create new files or activities by clicking the `+` button at the top
of the file browser. This will open a new Launcher tab in the main work area,
which enables you to pick an activity and kernel:

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/QL0IxDAOEc0?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

(file-create-menu)=

You can also create new documents or activities using the File menu:

```{image} ../images/files-create-text-file.png
:align: center
:alt: The context menu entry for creating a new file.
:class: jp-screenshot
```

(current-directory)=

The current working folder of a new activity or document will be the
folder listed in the file browser (except for a terminal, which
always starts in the root directory of the file browser):

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/OfISSOTiGTY?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

(file-rename)=

A new file is created with a default name. Rename a file by
right-clicking on its name in the file browser and selecting “Rename”
from the context menu:

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/y3xzXelypjs?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

## Copying and Moving Files

(file-copy-paste)=

To copy or move files and folders, select them in the file browser, then choose "Copy" or "Cut" from the context menu, or press {kbd}`Ctrl` + {kbd}`C` or {kbd}`Ctrl` + {kbd}`X` ({kbd}`Cmd` on macOS). Then choose "Paste" or press {kbd}`Ctrl` + {kbd}`V`. When a folder is selected, the files are pasted into that folder. When no folder is selected, they are pasted into the folder that the file browser shows.

To paste into the folder that the file browser shows while a folder is selected, clear the selection first: press {kbd}`Escape`, or click the empty area below the files. A right-click on the empty area also clears the selection, so "Paste" in that menu uses the folder that the file browser shows.

## Autosave

JupyterLab automatically saves your files and notebooks every 1 minute (60 seconds) by default.

You can configure this behavior in the **Settings Editor**:

1. Go to **Settings** → **Settings Editor**.
2. Select **Document Manager** in the left sidebar.
3. Adjust the following settings:
   - **Autosave Documents**: Toggle this checkbox to enable or disable the feature.
   - **Autosave Interval**: Change the frequency by entering a value in **seconds**. (Set to 60 for 1 minute).

```{image} ./images/autosave-settings.png
:align: center
:alt: The Snapshot of the autosave settings.
:class: jp-screenshot
```

## Uploading and Downloading

(file-upload)=

Files can be uploaded to the current folder of the file browser by
dragging and dropping files onto the file browser, or by clicking the
"Upload Files" button at the top of the file browser:

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/1bd2QHqQSH4?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

(file-download)=

Any file in JupyterLab can be downloaded by right-clicking its name in
the file browser and selecting “Download” from the context menu:

```{raw} html
<div class="jp-youtube-video">
   <iframe src="https://www.youtube-nocookie.com/embed/Wl7Ozl6rMcc?rel=0&amp;showinfo=0" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
</div>
```

## Disabling File Uploads

(file-disable-upload)=

You can disable file uploads in JupyterLab through multiple mechanisms:

**Using the File Browser Settings**

The file browser includes an "Allow file uploads" setting that can be configured
in the Settings Editor (Settings → Settings Editor → File Browser), or by adding
the following configuration to your settings (Settings → Advanced Settings Editor → File Browser):

```json
{
  "@jupyterlab/filebrowser-extension:browser": {
    "allowFileUploads": false
  }
}
```

When this setting is disabled, users will not be able to upload files either by
clicking the "Upload Files" button or by dragging and dropping files into the file browser.

**Removing the Upload Button via Settings**

You can also remove the upload button entirely in the file browser toolbar by adding the
following configuration to your settings (Settings → Advanced Settings Editor → File Browser):

```json
{
  "@jupyterlab/filebrowser-extension:widget": {
    "toolbar": [
      {
        "name": "uploader",
        "disabled": true
      }
    ]
  }
}
```

This will hide the "Upload" button from the file browser toolbar, but
will not prevent drag-and-drop uploads unless the "Allow file uploads" setting
is also disabled.

**Combining Both Approaches**

For complete UI-level upload restriction, it is recommended to:

1. Disable the "Allow file uploads" setting (`allowFileUploads: false`) to
   prevent both button-based and drag-and-drop uploads in the file browser UI
2. Optionally disable the upload button in the toolbar using the configuration
   above to remove the UI element entirely

```{important}
**UI-Only Restriction**

These settings only disable the file upload functionality in the JupyterLab
user interface. They do not prevent file uploads at the server level. If the
Jupyter server allows file uploads through its API, users can still upload
files programmatically (e.g., using the Contents API directly, through custom
code, or via other clients).

For true upload restriction, you must configure server-side permissions and
access controls in addition to these UI settings. Consult the
[Jupyter Server documentation](https://jupyter-server.readthedocs.io/) for
information on server-side security configurations.
```

## Displaying Hidden files

Hidden files and folders can be displayed in JupyterLab by combining two parameters:

1. First the server should be allowed to serve hidden files by setting `ContentsManager.allow_hidden = True`; see [server documentation](https://jupyter-server.readthedocs.io/en/latest/users/configuration.html).
2. Then you will be able to display or hide the hidden files through the menu `View` -> `Show Hidden Files`.

## Single-Click Navigation

Single-click navigation for files and folders can be enabled via the settings editor under the `File Browser` option: `Navigate files and directories with single click`

## Editable Breadcrumbs

You can click on the empty space to the right of the breadcrumb path to enter
edit mode. This opens a text input pre-filled with the current path and a
completion dropdown that suggests matching subdirectories as you type, allowing
you to quickly navigate to any folder.

## File name sort order

(file-sort-order)=

You can choose how file names are ordered when sorting by name in the file browser:

- **Sort file names naturally** (default, when enabled): Names are ordered in natural order, e.g. `file1.txt`, `file2.txt`, `file10.txt`.

- When disabled: Names are ordered lexicographically, e.g. `file1.txt`, `file10.txt`, `file2.txt`.

Change this in **Settings → Settings Editor → File Browser** via the “Sort file names naturally” checkbox, or in **Settings → Advanced Settings Editor → File Browser**:

```json
{
  "@jupyterlab/filebrowser-extension:browser": {
    "sortFileNamesNaturally": true
  }
}
```
