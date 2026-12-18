// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.
/* eslint-disable @typescript-eslint/no-explicit-any */

import type { DocumentChange, ISharedDocument, YDocument } from '@jupyter/ydoc';

import { PageConfig, PathExt, URLExt } from '@jupyterlab/coreutils';

import { type PartialJSONObject, UUID } from '@lumino/coreutils';

import type { IDisposable } from '@lumino/disposable';
import { DisposableDelegate } from '@lumino/disposable';

import type { ISignal } from '@lumino/signaling';
import { Signal } from '@lumino/signaling';

import { ServerConnection } from '..';

import * as validate from './validate';

/**
 * The url for the default drive service.
 */
const SERVICE_DRIVE_URL = 'api/contents';

/**
 * The url for the file access.
 */
const FILES_URL = 'files';

/**
 * A document factory for registering shared models
 */
export type SharedDocumentFactory = (
  options: Contents.ISharedFactoryOptions
) => YDocument<DocumentChange>;

/**
 * A namespace for contents interfaces.
 */
export namespace Contents {
  /**
   * A contents model.
   */
  export interface IModel {
    /**
     * Name of the contents file.
     *
     * #### Notes
     *  Equivalent to the last part of the `path` field.
     */
    readonly name: string;

    /**
     * The full file path.
     *
     * #### Notes
     * It will *not* start with `/`, and it will be `/`-delimited.
     */
    readonly path: string;

    /**
     * The path as returned by the server contents API.
     *
     * #### Notes
     * Differently to `path` it does not include IDrive API prefix.
     */
    readonly serverPath?: string;

    /**
     * The type of file.
     */
    readonly type: ContentType;

    /**
     * Whether the requester has permission to edit the file.
     */
    readonly writable: boolean;

    /**
     * File creation timestamp.
     */
    readonly created: string;

    /**
     * Last modified timestamp.
     */
    readonly last_modified: string;

    /**
     * Specify the mime-type of file contents.
     *
     * #### Notes
     * Only non-`null` when `content` is present and `type` is `"file"`.
     */
    readonly mimetype: string;

    /**
     * The optional file content.
     */
    readonly content: any;

    /**
     * The chunk of the file upload.
     */
    readonly chunk?: number;

    /**
     * The format of the file `content`.
     *
     * #### Notes
     * Only relevant for type: 'file'
     */
    readonly format: FileFormat;

    /**
     * The size of then file in bytes.
     */
    readonly size?: number;

    /**
     * The indices of the matched characters in the name.
     */
    indices?: ReadonlyArray<number> | null;

    /**
     * The hexdigest hash string of content, if requested (otherwise null).
     * It cannot be null if hash_algorithm is defined.
     */
    readonly hash?: string;

    /**
     * The algorithm used to compute hash value. It cannot be null if hash is defined.
     */
    readonly hash_algorithm?: string;
  }

  /**
   * Validates an IModel, throwing an error if it does not pass.
   */
  export function validateContentsModel(contents: IModel): void {
    validate.validateContentsModel(contents);
  }

  /**
   * A contents file type. It can be anything but `jupyter-server`
   * has special treatment for `notebook` and `directory` types.
   * Anything else is considered as `file` type.
   */
  export type ContentType = string;

  /**
   * A contents file format. Always `json` for `notebook` and
   * `directory` types. It should be set to either `text` or
   * `base64` for `file` type.
   * See the
   * [jupyter server data model for filesystem entities](https://jupyter-server.readthedocs.io/en/latest/developers/contents.html#filesystem-entities)
   * for more details.
   */
  export type FileFormat = 'json' | 'text' | 'base64' | null;

  /**
   * The options used to decode which provider to use.
   */
  export interface IContentProvisionOptions {
    /**
     * The override for the content provider.
     * @experimental
     */
    contentProviderId?: string;
  }

  /**
   * The options used to fetch a file.
   */
  export interface IFetchOptions extends IContentProvisionOptions {
    /**
     * The override file type for the request.
     */
    type?: ContentType;

    /**
     * The override file format for the request.
     */
    format?: FileFormat;

    /**
     * Whether to include the file content.
     *
     * The default is `false`. A `get()` call without options still returns
     * the content, but this behavior is deprecated and subject to change.
     * Use `{ content: true }` to get the content.
     */
    content?: boolean;

    /**
     * Whether to include a hash in the response.
     *
     * The default is `false`.
     */
    hash?: boolean;
  }

  /**
   * The options used to create a file.
   */
  export interface ICreateOptions {
    /**
     * The directory in which to create the file.
     */
    path?: string;

    /**
     * The optional file extension for the new file (e.g. `".txt"`).
     *
     * #### Notes
     * This ignored if `type` is `'notebook'`.
     */
    ext?: string;

    /**
     * The file type.
     */
    type?: ContentType;
  }

  /**
   * The options used to open a file.
   */
  export interface IOpenOptions {
    /**
     * The access mode for opening the file.
     *
     * - `"write"`: the client intends to edit the file (default).
     *    The server may deny if another client has it open in write mode.
     * - `"read"`: the client only intends to view the file.
     *    Multiple clients may open a file in read mode concurrently.
     */
    mode?: 'read' | 'write';
  }

  /**
   * Checkpoint model.
   */
  export interface ICheckpointModel {
    /**
     * The unique identifier for the checkpoint.
     */
    readonly id: string;

    /**
     * Last modified timestamp.
     */
    readonly last_modified: string;
  }

  /**
   * Validates an ICheckpointModel, throwing an error if it does not pass.
   */
  export function validateCheckpointModel(checkpoint: ICheckpointModel): void {
    validate.validateCheckpointModel(checkpoint);
  }

  /**
   * The change args for a file change.
   */
  export interface IChangedArgs {
    /**
     * The type of change.
     */
    type: 'new' | 'delete' | 'rename' | 'save';

    /**
     * The old contents.
     */
    oldValue: Partial<IModel> | null;

    /**
     * The new contents.
     */
    newValue: Partial<IModel> | null;
  }

  /**
   * A factory interface for creating `ISharedDocument` objects.
   */
  export interface ISharedFactory {
    /**
     * Whether the IDrive supports real-time collaboration or not.
     * Note: If it is not provided, it is false by default.
     */
    readonly collaborative?: boolean;

    /**
     * Create a new `ISharedDocument` instance.
     *
     * It should return `undefined` if the factory is not able to create a `ISharedDocument`.
     */
    createNew(options: ISharedFactoryOptions): ISharedDocument | undefined;

    /**
     * Register a SharedDocumentFactory.
     *
     * @param type Document type
     * @param factory Document factory
     */
    registerDocumentFactory?(
      type: Contents.ContentType,
      factory: SharedDocumentFactory
    ): void;
  }

  /**
   * The options used to instantiate a ISharedDocument
   */
  export interface ISharedFactoryOptions {
    /**
     * The path of the file.
     */
    path: string;
    /**
     * The format of the document. If null, the document won't be
     * collaborative.
     */
    format: FileFormat;
    /**
     * The content type of the document.
     */
    contentType: ContentType;
    /**
     * Whether the document is collaborative or not.
     *
     * The default value is `true`.
     */
    collaborative?: boolean;
  }

  /**
   * The interface for a contents manager.
   */
  export interface IManager extends IDisposable {
    /**
     * A signal emitted when a file operation takes place.
     */
    readonly fileChanged: ISignal<IManager, IChangedArgs>;

    /**
     * The server settings associated with the manager.
     */
    readonly serverSettings: ServerConnection.ISettings;

    /**
     * Add an `IDrive` to the manager.
     */
    addDrive(drive: IDrive): void;

    /**
     * Given a path of the form `drive:local/portion/of/it.txt`
     * get the local part of it.
     *
     * @param path the path.
     *
     * @returns The local part of the path.
     */
    localPath(path: string): string;

    /**
     * Normalize a global path. Reduces '..' and '.' parts, and removes
     * leading slashes from the local part of the path, while retaining
     * the drive name if it exists.
     *
     * @param path the path.
     *
     * @returns The normalized path.
     */
    normalize(path: string): string;

    /**
     * Resolve a global path, starting from the root path. Behaves like
     * posix-path.resolve, with 3 differences:
     *  - will never prepend cwd
     *  - if root has a drive name, the result is prefixed with "<drive>:"
     *  - before adding drive name, leading slashes are removed
     *
     * @param path the path.
     *
     * @returns The normalized path.
     */
    resolvePath(root: string, path: string): string;

    /**
     * Given a path of the form `drive:local/portion/of/it.txt`
     * get the name of the drive. If the path is missing
     * a drive portion, returns an empty string.
     *
     * @param path the path.
     *
     * @returns The drive name for the path, or the empty string.
     */
    driveName(path: string): string;

    /**
     * Given a path, get a shared model IFactory from the
     * relevant backend. Returns `null` if the backend
     * does not provide one.
     */
    getSharedModelFactory(
      path: string,
      options?: IContentProvisionOptions
    ): ISharedFactory | null;

    /**
     * Get a file or directory.
     *
     * @param path The path to the file.
     *
     * @param options The options used to fetch the file.
     *
     * @returns A promise which resolves with the file content.
     */
    get(path: string, options?: IFetchOptions): Promise<IModel>;

    /**
     * Get an encoded download url given a file path.
     *
     * @param path A promise which resolves with the absolute POSIX
     *   file path on the server.
     *
     * #### Notes
     * The returned URL may include a query parameter.
     */
    getDownloadUrl(path: string): Promise<string>;

    /**
     * Create a new untitled file or directory in the specified directory path.
     *
     * @param options The options used to create the file.
     *
     * @returns A promise which resolves with the created file content when the
     *    file is created.
     */
    newUntitled(options?: ICreateOptions): Promise<IModel>;

    /**
     * Delete a file.
     *
     * @param path - The path to the file.
     *
     * @returns A promise which resolves when the file is deleted.
     */
    delete(path: string): Promise<void>;

    /**
     * Rename a file or directory.
     *
     * @param path - The original file path.
     *
     * @param newPath - The new file path.
     *
     * @returns A promise containing the new file contents model.  The promise
     * will reject if the newPath already exists.  Use [[overwrite]] to overwrite
     * a file.
     */
    rename(path: string, newPath: string): Promise<IModel>;

    /**
     * Overwrite a file.
     *
     * @param oldPath - The full path to the original file.
     *
     * @param newPath - The full path to the new file.
     *
     * @returns A promise containing the new file contents model.
     */
    overwrite?(oldPath: string, newPath: string): Promise<Contents.IModel>;

    /**
     * Save a file.
     *
     * @param path - The desired file path.
     *
     * @param options - Optional overrides to the model.
     *
     * @returns A promise which resolves with the file content model when the
     *   file is saved.
     */
    save(
      path: string,
      options?: Partial<IModel> & Partial<Contents.IContentProvisionOptions>
    ): Promise<IModel>;

    /**
     * Copy a file into a given directory.
     *
     * @param path - The original file path.
     *
     * @param toDir - The destination directory path.
     *
     * @returns A promise which resolves with the new content model when the
     *  file is copied.
     */
    copy(path: string, toDir: string): Promise<IModel>;

    /**
     * Create a checkpoint for a file.
     *
     * @param path - The path of the file.
     *
     * @returns A promise which resolves with the new checkpoint model when the
     *   checkpoint is created.
     */
    createCheckpoint(path: string): Promise<ICheckpointModel>;

    /**
     * List available checkpoints for a file.
     *
     * @param path - The path of the file.
     *
     * @returns A promise which resolves with a list of checkpoint models for
     *    the file.
     */
    listCheckpoints(path: string): Promise<ICheckpointModel[]>;

    /**
     * Restore a file to a known checkpoint state.
     *
     * @param path - The path of the file.
     *
     * @param checkpointID - The id of the checkpoint to restore.
     *
     * @returns A promise which resolves when the checkpoint is restored.
     */
    restoreCheckpoint(path: string, checkpointID: string): Promise<void>;

    /**
     * Delete a checkpoint for a file.
     *
     * @param path - The path of the file.
     *
     * @param checkpointID - The id of the checkpoint to delete.
     *
     * @returns A promise which resolves when the checkpoint is deleted.
     */
    deleteCheckpoint(path: string, checkpointID: string): Promise<void>;

    /**
     * Open a file and notify the server that it is being actively edited.
     *
     * @param path - The path to the file.
     *
     * @param options - Optional parameters such as access mode.
     *
     * @returns A promise which resolves when the server acknowledges the open.
     *
     * #### Notes
     * This can be used by server-side implementations to track which files
     * are currently open across clients, to prevent conflicting operations
     * such as renaming or deleting an open file.
     * If not implemented, the operation is treated as a no-op.
     */
    open?(path: string, options?: Contents.IOpenOptions): Promise<void>;

    /**
     * Close a file and notify the server that it is no longer being edited.
     *
     * @param path - The path to the file.
     *
     * @returns A promise which resolves when the server acknowledges the close.
     *
     * #### Notes
     * This is the counterpart to `open`. It should be called when the client
     * is done editing a file.
     * If not implemented, the operation is treated as a no-op.
     */
    close?(path: string): Promise<void>;
  }

  /**
   * The interface for a network drive that can be mounted
   * in the contents manager.
   */
  export interface IDrive extends IDisposable {
    /**
     * An optional content provider registry, consisting of all the
     * content providers that this drive can use to access files.
     */
    readonly contentProviderRegistry?: IContentProviderRegistry;

    /**
     * The name of the drive, which is used at the leading
     * component of file paths.
     */
    readonly name: string;

    /**
     * The server settings of the manager.
     */
    readonly serverSettings: ServerConnection.ISettings;

    /**
     * An optional shared model factory instance for the
     * drive.
     */
    readonly sharedModelFactory?: ISharedFactory;

    /**
     * A signal emitted when a file operation takes place.
     */
    fileChanged: ISignal<IDrive, IChangedArgs>;

    /**
     * Get a file or directory.
     *
     * @param localPath The path to the file.
     *
     * @param options The options used to fetch the file.
     *
     * @returns A promise which resolves with the file content.
     */
    get(localPath: string, options?: IFetchOptions): Promise<IModel>;

    /**
     * Get an encoded download url given a file path.
     *
     * @returns A promise which resolves with the absolute POSIX
     *   file path on the server.
     *
     * #### Notes
     * The returned URL may include a query parameter.
     */
    getDownloadUrl(localPath: string): Promise<string>;

    /**
     * Create a new untitled file or directory in the specified directory path.
     *
     * @param options The options used to create the file.
     *
     * @returns A promise which resolves with the created file content when the
     *    file is created.
     */
    newUntitled(options?: ICreateOptions): Promise<IModel>;

    /**
     * Delete a file.
     *
     * @param localPath - The path to the file.
     *
     * @returns A promise which resolves when the file is deleted.
     */
    delete(localPath: string): Promise<void>;

    /**
     * Rename a file or directory.
     *
     * @param oldLocalPath - The original file path.
     *
     * @param newLocalPath - The new file path.
     *
     * @returns A promise which resolves with the new file content model when the
     *   file is renamed.
     */
    rename(oldLocalPath: string, newLocalPath: string): Promise<IModel>;

    /**
     * Save a file.
     *
     * @param localPath - The desired file path.
     *
     * @param options - Optional overrides to the model.
     *
     * @returns A promise which resolves with the file content model when the
     *   file is saved.
     */
    save(
      localPath: string,
      options?: Partial<IModel> & Contents.IContentProvisionOptions
    ): Promise<IModel>;

    /**
     * Copy a file into a given directory.
     *
     * @param localPath - The original file path.
     *
     * @param toLocalDir - The destination directory path.
     *
     * @returns A promise which resolves with the new content model when the
     *  file is copied.
     */
    copy(localPath: string, toLocalDir: string): Promise<IModel>;

    /**
     * Create a checkpoint for a file.
     *
     * @param localPath - The path of the file.
     *
     * @returns A promise which resolves with the new checkpoint model when the
     *   checkpoint is created.
     */
    createCheckpoint(localPath: string): Promise<ICheckpointModel>;

    /**
     * List available checkpoints for a file.
     *
     * @param localPath - The path of the file.
     *
     * @returns A promise which resolves with a list of checkpoint models for
     *    the file.
     */
    listCheckpoints(localPath: string): Promise<ICheckpointModel[]>;

    /**
     * Restore a file to a known checkpoint state.
     *
     * @param localPath - The path of the file.
     *
     * @param checkpointID - The id of the checkpoint to restore.
     *
     * @returns A promise which resolves when the checkpoint is restored.
     */
    restoreCheckpoint(localPath: string, checkpointID: string): Promise<void>;

    /**
     * Delete a checkpoint for a file.
     *
     * @param localPath - The path of the file.
     *
     * @param checkpointID - The id of the checkpoint to delete.
     *
     * @returns A promise which resolves when the checkpoint is deleted.
     */
    deleteCheckpoint(localPath: string, checkpointID: string): Promise<void>;

    /**
     * Open a file and notify the server that it is being actively edited.
     *
     * @param localPath - The path to the file.
     *
     * @param options - Optional parameters such as access mode.
     *
     * @returns A promise which resolves when the server acknowledges the open.
     *
     * #### Notes
     * This can be used by server-side implementations to track which files
     * are currently open across clients, to prevent conflicting operations
     * such as renaming or deleting an open file.
     * If not implemented, the operation is treated as a no-op.
     */
    open?(localPath: string, options?: IOpenOptions): Promise<void>;

    /**
     * Close a file and notify the server that it is no longer being edited.
     *
     * @param localPath - The path to the file.
     *
     * @returns A promise which resolves when the server acknowledges the close.
     *
     * #### Notes
     * This is the counterpart to `open`. It should be called when the client
     * is done editing a file.
     * If not implemented, the operation is treated as a no-op.
     */
    close?(localPath: string): Promise<void>;
  }
}

/**
 * A contents manager that passes file operations to the server.
 * Multiple servers implementing the `IDrive` interface can be
 * attached to the contents manager, so that the same session can
 * perform file operations on multiple backends.
 *
 * This includes checkpointing with the normal file operations.
 */
export class ContentsManager implements Contents.IManager {
  /**
   * Construct a new contents manager object.
   *
   * @param options - The options used to initialize the object.
   */
  constructor(options: ContentsManager.IOptions = {}) {
    const serverSettings = (this.serverSettings =
      options.serverSettings ?? ServerConnection.makeSettings());
    this._defaultDrive = options.defaultDrive ?? new Drive({ serverSettings });
    this._defaultDrive.fileChanged.connect(this._onFileChanged, this);
  }

  /**
   * The default drive associated with the manager.
   */
  get defaultDrive(): Contents.IDrive {
    return this._defaultDrive;
  }

  /**
   * The server settings associated with the manager.
   */
  readonly serverSettings: ServerConnection.ISettings;

  /**
   * A signal emitted when a file operation takes place.
   */
  get fileChanged(): ISignal<this, Contents.IChangedArgs> {
    return this._fileChanged;
  }

  /**
   * Test whether the manager has been disposed.
   */
  get isDisposed(): boolean {
    return this._isDisposed;
  }

  /**
   * Dispose of the resources held by the manager.
   */
  dispose(): void {
    if (this.isDisposed) {
      return;
    }
    this._isDisposed = true;
    Signal.clearData(this);
  }

  /**
   * Add an `IDrive` to the manager.
   */
  addDrive(drive: Contents.IDrive): void {
    this._additionalDrives.set(drive.name, drive);
    drive.fileChanged.connect(this._onFileChanged, this);
  }

  /**
   * Given a path, get a shared model factory from the relevant backend.
   * The factory defined on content provider best matching the given path
   * takes precedence over the factory defined on the drive as a whole.
   * Returns `null` if the backend does not provide one.
   */
  getSharedModelFactory(
    path: string,
    options?: Contents.IContentProvisionOptions
  ): Contents.ISharedFactory | null {
    const [drive] = this._driveForPath(path);
    const provider = drive.contentProviderRegistry?.getProvider(
      options?.contentProviderId
    );
    if (provider?.sharedModelFactory) {
      return provider.sharedModelFactory;
    }
    return drive.sharedModelFactory ?? null;
  }

  /**
   * Given a path of the form `drive:local/portion/of/it.txt`
   * get the local part of it.
   *
   * @param path the path.
   *
   * @returns The local part of the path.
   */
  localPath(path: string): string {
    const parts = path.split('/');
    const firstParts = parts[0].split(':');
    if (firstParts.length === 1 || !this._additionalDrives.has(firstParts[0])) {
      return PathExt.removeSlash(path);
    }
    return PathExt.join(firstParts.slice(1).join(':'), ...parts.slice(1));
  }

  /**
   * Normalize a global path. Reduces '..' and '.' parts, and removes
   * leading slashes from the local part of the path, while retaining
   * the drive name if it exists.
   *
   * @param path the path.
   *
   * @returns The normalized path.
   */
  normalize(path: string): string {
    const parts = path.split(':');
    if (parts.length === 1) {
      return PathExt.normalize(path);
    }
    return `${parts[0]}:${PathExt.normalize(parts.slice(1).join(':'))}`;
  }

  /**
   * Resolve a global path, starting from the root path. Behaves like
   * posix-path.resolve, with 3 differences:
   *  - will never prepend cwd
   *  - if root has a drive name, the result is prefixed with "<drive>:"
   *  - before adding drive name, leading slashes are removed
   *
   * @param path the path.
   *
   * @returns The normalized path.
   */
  resolvePath(root: string, path: string): string {
    const driveName = this.driveName(root);
    const localPath = this.localPath(root);
    const resolved = PathExt.resolve('/', localPath, path);
    return driveName ? `${driveName}:${resolved}` : resolved;
  }

  /**
   * Given a path of the form `drive:local/portion/of/it.txt`
   * get the name of the drive. If the path is missing
   * a drive portion, returns an empty string.
   *
   * @param path the path.
   *
   * @returns The drive name for the path, or the empty string.
   */
  driveName(path: string): string {
    const parts = path.split('/');
    const firstParts = parts[0].split(':');
    if (firstParts.length === 1) {
      return '';
    }
    if (this._additionalDrives.has(firstParts[0])) {
      return firstParts[0];
    }
    return '';
  }

  /**
   * Get a file or directory.
   *
   * @param path The path to the file.
   *
   * @param options The options used to fetch the file.
   *
   * @returns A promise which resolves with the file content.
   */
  get(
    path: string,
    options?: Contents.IFetchOptions
  ): Promise<Contents.IModel> {
    const [drive, localPath] = this._driveForPath(path);
    return drive.get(localPath, options).then(model => {
      const deprecation = Private.getDeprecation(model);
      const contentsModel = deprecation?.model ?? model;
      const listing: Contents.IModel[] = [];
      if (contentsModel.type === 'directory' && contentsModel.content) {
        for (const item of contentsModel.content) {
          listing.push({ ...item, path: this._toGlobalPath(drive, item.path) });
        }
        const result = {
          ...contentsModel,
          path: this._toGlobalPath(drive, localPath),
          content: listing,
          serverPath: contentsModel.path
        } as Contents.IModel;
        return deprecation
          ? Private.deprecateContent(
              result,
              deprecation.provider,
              deprecation.caller
            )
          : result;
      } else {
        const result = {
          ...contentsModel,
          path: this._toGlobalPath(drive, localPath),
          serverPath: contentsModel.path
        } as Contents.IModel;
        return deprecation
          ? Private.deprecateContent(
              result,
              deprecation.provider,
              deprecation.caller
            )
          : result;
      }
    });
  }

  /**
   * Get an encoded download url given a file path.
   *
   * @param path - An absolute POSIX file path on the server.
   *
   * #### Notes
   * It is expected that the path contains no relative paths.
   *
   * The returned URL may include a query parameter.
   */
  getDownloadUrl(path: string): Promise<string> {
    const [drive, localPath] = this._driveForPath(path);
    return drive.getDownloadUrl(localPath);
  }

  /**
   * Create a new untitled file or directory in the specified directory path.
   *
   * @param options The options used to create the file.
   *
   * @returns A promise which resolves with the created file content when the
   *    file is created.
   */
  newUntitled(options: Contents.ICreateOptions = {}): Promise<Contents.IModel> {
    if (options.path) {
      const globalPath = this.normalize(options.path);
      const [drive, localPath] = this._driveForPath(globalPath);
      return drive
        .newUntitled({ ...options, path: localPath })
        .then(contentsModel => {
          return {
            ...contentsModel,
            path: PathExt.join(globalPath, contentsModel.name),
            serverPath: contentsModel.path
          } as Contents.IModel;
        });
    } else {
      return this._defaultDrive.newUntitled(options);
    }
  }

  /**
   * Delete a file.
   *
   * @param path - The path to the file.
   *
   * @returns A promise which resolves when the file is deleted.
   */
  delete(path: string): Promise<void> {
    const [drive, localPath] = this._driveForPath(path);
    return drive.delete(localPath);
  }

  /**
   * Rename a file or directory.
   *
   * @param path - The original file path.
   *
   * @param newPath - The new file path.
   *
   * @returns A promise which resolves with the new file contents model when
   *   the file is renamed.
   */
  rename(path: string, newPath: string): Promise<Contents.IModel> {
    const [drive1, path1] = this._driveForPath(path);
    const [drive2, path2] = this._driveForPath(newPath);
    if (drive1 !== drive2) {
      throw Error('ContentsManager: renaming files must occur within a Drive');
    }
    return drive1.rename(path1, path2).then(contentsModel => {
      return {
        ...contentsModel,
        path: this._toGlobalPath(drive1, path2),
        serverPath: contentsModel.path
      } as Contents.IModel;
    });
  }

  /**
   * Overwrite a file.
   *
   * @param oldPath - The full path to the original file.
   *
   * @param newPath - The full path to the new file.
   *
   * @returns A promise containing the new file contents model.
   */
  async overwrite(oldPath: string, newPath: string): Promise<Contents.IModel> {
    // Cleanly overwrite the file by moving it, making sure the original does
    // not exist, and then renaming to the new path.
    const tempPath = `${newPath}.${UUID.uuid4()}`;

    await this.rename(oldPath, tempPath);

    try {
      await this.delete(newPath);
    } finally {
      // no-op
    }

    return await this.rename(tempPath, newPath);
  }

  /**
   * Save a file.
   *
   * @param path - The desired file path.
   *
   * @param options - Optional overrides to the model.
   *
   * @returns A promise which resolves with the file content model when the
   *   file is saved.
   *
   * #### Notes
   * Ensure that `model.content` is populated for the file.
   */
  save(
    path: string,
    options: Partial<Contents.IModel> &
      Partial<Contents.IContentProvisionOptions> = {}
  ): Promise<Contents.IModel> {
    const globalPath = this.normalize(path);
    const [drive, localPath] = this._driveForPath(path);
    return drive
      .save(localPath, { ...options, path: localPath })
      .then(contentsModel => {
        return {
          ...contentsModel,
          path: globalPath,
          serverPath: contentsModel.path
        } as Contents.IModel;
      });
  }

  /**
   * Copy a file into a given directory.
   *
   * @param fromFile - The original file path.
   *
   * @param toDir - The destination directory path.
   *
   * @returns A promise which resolves with the new contents model when the
   *  file is copied.
   *
   * #### Notes
   * The server will select the name of the copied file.
   */
  copy(fromFile: string, toDir: string): Promise<Contents.IModel> {
    const [drive1, path1] = this._driveForPath(fromFile);
    const [drive2, path2] = this._driveForPath(toDir);
    if (drive1 === drive2) {
      return drive1.copy(path1, path2).then(contentsModel => {
        return {
          ...contentsModel,
          path: this._toGlobalPath(drive1, contentsModel.path),
          serverPath: contentsModel.path
        } as Contents.IModel;
      });
    } else {
      throw Error('Copying files between drives is not currently implemented');
    }
  }

  /**
   * Create a checkpoint for a file.
   *
   * @param path - The path of the file.
   *
   * @returns A promise which resolves with the new checkpoint model when the
   *   checkpoint is created.
   */
  createCheckpoint(path: string): Promise<Contents.ICheckpointModel> {
    const [drive, localPath] = this._driveForPath(path);
    return drive.createCheckpoint(localPath);
  }

  /**
   * List available checkpoints for a file.
   *
   * @param path - The path of the file.
   *
   * @returns A promise which resolves with a list of checkpoint models for
   *    the file.
   */
  listCheckpoints(path: string): Promise<Contents.ICheckpointModel[]> {
    const [drive, localPath] = this._driveForPath(path);
    return drive.listCheckpoints(localPath);
  }

  /**
   * Restore a file to a known checkpoint state.
   *
   * @param path - The path of the file.
   *
   * @param checkpointID - The id of the checkpoint to restore.
   *
   * @returns A promise which resolves when the checkpoint is restored.
   */
  restoreCheckpoint(path: string, checkpointID: string): Promise<void> {
    const [drive, localPath] = this._driveForPath(path);
    return drive.restoreCheckpoint(localPath, checkpointID);
  }

  /**
   * Delete a checkpoint for a file.
   *
   * @param path - The path of the file.
   *
   * @param checkpointID - The id of the checkpoint to delete.
   *
   * @returns A promise which resolves when the checkpoint is deleted.
   */
  deleteCheckpoint(path: string, checkpointID: string): Promise<void> {
    const [drive, localPath] = this._driveForPath(path);
    return drive.deleteCheckpoint(localPath, checkpointID);
  }

  /**
   * Open a file and notify the server that it is being actively edited.
   *
   * @param path - The path to the file.
   *
   * @param options - Optional parameters such as access mode.
   *
   * @returns A promise which resolves when the server acknowledges the open.
   */
  open(path: string, options?: Contents.IOpenOptions): Promise<void> {
    const [drive, localPath] = this._driveForPath(path);
    return drive.open?.(localPath, options) ?? Promise.resolve();
  }

  /**
   * Close a file and notify the server that it is no longer being edited.
   *
   * @param path - The path to the file.
   *
   * @returns A promise which resolves when the server acknowledges the close.
   */
  close(path: string): Promise<void> {
    const [drive, localPath] = this._driveForPath(path);
    return drive.close?.(localPath) ?? Promise.resolve();
  }

  /**
   * Given a drive and a local path, construct a fully qualified
   * path. The inverse of `_driveForPath`.
   *
   * @param drive an `IDrive`.
   *
   * @param localPath the local path on the drive.
   *
   * @returns the fully qualified path.
   */
  private _toGlobalPath(drive: Contents.IDrive, localPath: string): string {
    if (drive === this._defaultDrive) {
      return PathExt.removeSlash(localPath);
    } else {
      return `${drive.name}:${PathExt.removeSlash(localPath)}`;
    }
  }

  /**
   * Given a path, get the `IDrive to which it refers,
   * where the path satisfies the pattern
   * `'driveName:path/to/file'`. If there is no `driveName`
   * prepended to the path, it returns the default drive.
   *
   * @param path a path to a file.
   *
   * @returns A tuple containing an `IDrive` object for the path,
   * and a local path for that drive.
   */
  private _driveForPath(path: string): [Contents.IDrive, string] {
    const driveName = this.driveName(path);
    const localPath = this.localPath(path);
    if (driveName) {
      return [this._additionalDrives.get(driveName)!, localPath];
    } else {
      return [this._defaultDrive, localPath];
    }
  }

  /**
   * Respond to fileChanged signals from the drives attached to
   * the manager. This prepends the drive name to the path if necessary,
   * and then forwards the signal.
   */
  private _onFileChanged(sender: Contents.IDrive, args: Contents.IChangedArgs) {
    if (sender === this._defaultDrive) {
      this._fileChanged.emit(args);
    } else {
      let newValue: Partial<Contents.IModel> | null = null;
      let oldValue: Partial<Contents.IModel> | null = null;
      if (args.newValue?.path) {
        newValue = {
          ...args.newValue,
          path: this._toGlobalPath(sender, args.newValue.path)
        };
      }
      if (args.oldValue?.path) {
        oldValue = {
          ...args.oldValue,
          path: this._toGlobalPath(sender, args.oldValue.path)
        };
      }
      this._fileChanged.emit({
        type: args.type,
        newValue,
        oldValue
      });
    }
  }

  private _isDisposed = false;
  private _additionalDrives = new Map<string, Contents.IDrive>();
  private _defaultDrive: Contents.IDrive;
  private _fileChanged = new Signal<this, Contents.IChangedArgs>(this);
}

/**
 * A default implementation for an `IDrive`, talking to the
 * server using the Jupyter REST API.
 */
export class Drive implements Contents.IDrive {
  /**
   * Construct a new contents manager object.
   *
   * @param options - The options used to initialize the object.
   */
  constructor(options: Drive.IOptions = {}) {
    this.name = options.name ?? 'Default';
    this._apiEndpoint = options.apiEndpoint ?? SERVICE_DRIVE_URL;
    this.serverSettings =
      options.serverSettings ?? ServerConnection.makeSettings();
    this._restContentProvider = new RestContentProvider({
      ...options,
      apiEndpoint: this._apiEndpoint,
      serverSettings: this.serverSettings
    });

    if (options.defaultContentProvider) {
      this.contentProviderRegistry = new ContentProviderRegistry({
        defaultProvider: options.defaultContentProvider
      });
    } else {
      this.contentProviderRegistry = new ContentProviderRegistry();
    }
    this.contentProviderRegistry.fileChanged.connect(
      (registry, change: Contents.IChangedArgs) => {
        this._fileChanged.emit(change);
      }
    );
  }

  /**
   * Content provider registry.
   * @experimental
   */
  readonly contentProviderRegistry: IContentProviderRegistry;

  /**
   * The name of the drive, which is used at the leading
   * component of file paths.
   */
  readonly name: string;

  /**
   * A signal emitted when a file operation takes place.
   */
  get fileChanged(): ISignal<this, Contents.IChangedArgs> {
    return this._fileChanged;
  }

  /**
   * The server settings of the drive.
   */
  readonly serverSettings: ServerConnection.ISettings;

  /**
   * Test whether the manager has been disposed.
   */
  get isDisposed(): boolean {
    return this._isDisposed;
  }

  /**
   * Dispose of the resources held by the manager.
   */
  dispose(): void {
    if (this.isDisposed) {
      return;
    }
    this._isDisposed = true;
    Signal.clearData(this);
  }

  /**
   * Get a file or directory.
   *
   * @param localPath The path to the file.
   *
   * @param options The options used to fetch the file.
   *
   * @returns A promise which resolves with the file content.
   *
   * Uses the [Jupyter Server API](https://petstore.swagger.io/?url=https://raw.githubusercontent.com/jupyter-server/jupyter_server/main/jupyter_server/services/api/api.yaml#!/contents) and validates the response model.
   */
  async get(
    localPath: string,
    options?: Contents.IFetchOptions
  ): Promise<Contents.IModel> {
    const contentProvider = this.contentProviderRegistry.getProvider(
      options?.contentProviderId
    );

    if (contentProvider) {
      return contentProvider.get(localPath, options);
    }

    return await this._restContentProvider.get(localPath, options);
  }

  /**
   * Get an encoded download url given a file path.
   *
   * @param localPath - An absolute POSIX file path on the server.
   *
   * #### Notes
   * It is expected that the path contains no relative paths.
   *
   * The returned URL may include a query parameter.
   */
  async getDownloadUrl(localPath: string): Promise<string> {
    const baseUrl = this.serverSettings.baseUrl;
    let url = Private.joinUrl(
      URLExt.join(baseUrl, FILES_URL),
      URLExt.encodeParts(localPath)
    );
    let cookie = '';
    try {
      cookie = document.cookie;
    } catch (e) {
      // e.g. SecurityError in case of CSP Sandbox
    }
    const xsrfTokenMatch = cookie.match('\\b_xsrf=([^;]*)\\b');
    if (xsrfTokenMatch) {
      const fullUrl = new URL(url);
      fullUrl.searchParams.append('_xsrf', xsrfTokenMatch[1]);
      url = fullUrl.toString();
    }
    return url;
  }

  /**
   * Create a new untitled file or directory in the specified directory path.
   *
   * @param options The options used to create the file.
   *
   * @returns A promise which resolves with the created file content when the
   *    file is created.
   *
   * #### Notes
   * Uses the [Jupyter Server API](https://petstore.swagger.io/?url=https://raw.githubusercontent.com/jupyter-server/jupyter_server/main/jupyter_server/services/api/api.yaml#!/contents) and validates the response model.
   */
  async newUntitled(
    options: Contents.ICreateOptions = {}
  ): Promise<Contents.IModel> {
    let body = '{}';
    if (options) {
      if (options.ext) {
        options.ext = Private.normalizeExtension(options.ext);
      }
      body = JSON.stringify(options);
    }

    const settings = this.serverSettings;
    const url = this._getUrl(options.path ?? '');
    const init = {
      method: 'POST',
      body
    };
    const response = await ServerConnection.makeRequest(url, init, settings);
    if (response.status !== 201) {
      const err = await ServerConnection.ResponseError.create(response);
      throw err;
    }
    const data = await response.json();
    validate.validateContentsModel(data);
    this._fileChanged.emit({
      type: 'new',
      oldValue: null,
      newValue: data
    });
    return data;
  }

  /**
   * Delete a file.
   *
   * @param localPath - The path to the file.
   *
   * @returns A promise which resolves when the file is deleted.
   *
   * #### Notes
   * Uses the [Jupyter Server API](https://petstore.swagger.io/?url=https://raw.githubusercontent.com/jupyter-server/jupyter_server/main/jupyter_server/services/api/api.yaml#!/contents).
   */
  async delete(localPath: string): Promise<void> {
    const url = this._getUrl(localPath);
    const settings = this.serverSettings;
    const init = { method: 'DELETE' };
    const response = await ServerConnection.makeRequest(url, init, settings);
    // TODO: update IPEP27 to specify errors more precisely, so
    // that error types can be detected here with certainty.
    if (response.status !== 204) {
      const err = await ServerConnection.ResponseError.create(response);
      throw err;
    }
    this._fileChanged.emit({
      type: 'delete',
      oldValue: { path: localPath },
      newValue: null
    });
  }

  /**
   * Rename a file or directory.
   *
   * @param oldLocalPath - The original file path.
   *
   * @param newLocalPath - The new file path.
   *
   * @returns A promise which resolves with the new file contents model when
   *   the file is renamed.
   *
   * #### Notes
   * Uses the [Jupyter Server API](https://petstore.swagger.io/?url=https://raw.githubusercontent.com/jupyter-server/jupyter_server/main/jupyter_server/services/api/api.yaml#!/contents) and validates the response model.
   */
  async rename(
    oldLocalPath: string,
    newLocalPath: string
  ): Promise<Contents.IModel> {
    const settings = this.serverSettings;
    const url = this._getUrl(oldLocalPath);
    const init = {
      method: 'PATCH',
      body: JSON.stringify({ path: newLocalPath })
    };
    const response = await ServerConnection.makeRequest(url, init, settings);
    if (response.status !== 200) {
      const err = await ServerConnection.ResponseError.create(response);
      throw err;
    }
    const data = await response.json();
    validate.validateContentsModel(data);
    this._fileChanged.emit({
      type: 'rename',
      oldValue: { path: oldLocalPath },
      newValue: data
    });
    return data;
  }

  /**
   * Save a file.
   *
   * @param localPath - The desired file path.
   *
   * @param options - Optional overrides to the model.
   *
   * @returns A promise which resolves with the file content model when the
   *   file is saved.
   *
   * #### Notes
   * Ensure that `model.content` is populated for the file.
   *
   * Uses the [Jupyter Server API](https://petstore.swagger.io/?url=https://raw.githubusercontent.com/jupyter-server/jupyter_server/main/jupyter_server/services/api/api.yaml#!/contents) and validates the response model.
   */
  async save(
    localPath: string,
    options: Partial<Contents.IModel> & Contents.IContentProvisionOptions = {}
  ): Promise<Contents.IModel> {
    const contentProvider = this.contentProviderRegistry.getProvider(
      options?.contentProviderId
    );

    let data: Contents.IModel;

    if (contentProvider) {
      data = await contentProvider.save(localPath, options);
    } else {
      data = await this._restContentProvider.save(localPath, options);
    }

    this._fileChanged.emit({
      type: 'save',
      oldValue: null,
      newValue: data
    });
    return data;
  }

  /**
   * Copy a file into a given directory.
   *
   * @param fromFile - The original file path.
   *
   * @param toDir - The destination directory path.
   *
   * @returns A promise which resolves with the new contents model when the
   *  file is copied.
   *
   * #### Notes
   * The server will select the name of the copied file.
   *
   * Uses the [Jupyter Server API](https://petstore.swagger.io/?url=https://raw.githubusercontent.com/jupyter-server/jupyter_server/main/jupyter_server/services/api/api.yaml#!/contents) and validates the response model.
   */
  async copy(fromFile: string, toDir: string): Promise<Contents.IModel> {
    const settings = this.serverSettings;
    const url = this._getUrl(toDir);
    const init = {
      method: 'POST',
      body: JSON.stringify({ copy_from: fromFile })
    };
    const response = await ServerConnection.makeRequest(url, init, settings);
    if (response.status !== 201) {
      const err = await ServerConnection.ResponseError.create(response);
      throw err;
    }
    const data = await response.json();
    validate.validateContentsModel(data);
    this._fileChanged.emit({
      type: 'new',
      oldValue: null,
      newValue: data
    });
    return data;
  }

  /**
   * Create a checkpoint for a file.
   *
   * @param localPath - The path of the file.
   *
   * @returns A promise which resolves with the new checkpoint model when the
   *   checkpoint is created.
   *
   * #### Notes
   * Uses the [Jupyter Server API](https://petstore.swagger.io/?url=https://raw.githubusercontent.com/jupyter-server/jupyter_server/main/jupyter_server/services/api/api.yaml#!/contents) and validates the response model.
   */
  async createCheckpoint(
    localPath: string
  ): Promise<Contents.ICheckpointModel> {
    const url = this._getUrl(localPath, 'checkpoints');
    const init = { method: 'POST' };
    const response = await ServerConnection.makeRequest(
      url,
      init,
      this.serverSettings
    );
    if (response.status !== 201) {
      const err = await ServerConnection.ResponseError.create(response);
      throw err;
    }
    const data = await response.json();
    validate.validateCheckpointModel(data);
    return data;
  }

  /**
   * List available checkpoints for a file.
   *
   * @param localPath - The path of the file.
   *
   * @returns A promise which resolves with a list of checkpoint models for
   *    the file.
   *
   * #### Notes
   * Uses the [Jupyter Server API](https://petstore.swagger.io/?url=https://raw.githubusercontent.com/jupyter-server/jupyter_server/main/jupyter_server/services/api/api.yaml#!/contents) and validates the response model.
   */
  async listCheckpoints(
    localPath: string
  ): Promise<Contents.ICheckpointModel[]> {
    const url = this._getUrl(localPath, 'checkpoints');
    const response = await ServerConnection.makeRequest(
      url,
      {},
      this.serverSettings
    );
    if (response.status !== 200) {
      const err = await ServerConnection.ResponseError.create(response);
      throw err;
    }
    const data = await response.json();
    if (!Array.isArray(data)) {
      throw new Error('Invalid Checkpoint list');
    }
    for (let i = 0; i < data.length; i++) {
      validate.validateCheckpointModel(data[i]);
    }
    return data;
  }

  /**
   * Restore a file to a known checkpoint state.
   *
   * @param localPath - The path of the file.
   *
   * @param checkpointID - The id of the checkpoint to restore.
   *
   * @returns A promise which resolves when the checkpoint is restored.
   *
   * #### Notes
   * Uses the [Jupyter Server API](https://petstore.swagger.io/?url=https://raw.githubusercontent.com/jupyter-server/jupyter_server/main/jupyter_server/services/api/api.yaml#!/contents).
   */
  async restoreCheckpoint(
    localPath: string,
    checkpointID: string
  ): Promise<void> {
    const url = this._getUrl(localPath, 'checkpoints', checkpointID);
    const init = { method: 'POST' };
    const response = await ServerConnection.makeRequest(
      url,
      init,
      this.serverSettings
    );
    if (response.status !== 204) {
      const err = await ServerConnection.ResponseError.create(response);
      throw err;
    }
  }

  /**
   * Delete a checkpoint for a file.
   *
   * @param localPath - The path of the file.
   *
   * @param checkpointID - The id of the checkpoint to delete.
   *
   * @returns A promise which resolves when the checkpoint is deleted.
   *
   * #### Notes
   * Uses the [Jupyter Server API](https://petstore.swagger.io/?url=https://raw.githubusercontent.com/jupyter-server/jupyter_server/main/jupyter_server/services/api/api.yaml#!/contents).
   */
  async deleteCheckpoint(
    localPath: string,
    checkpointID: string
  ): Promise<void> {
    const url = this._getUrl(localPath, 'checkpoints', checkpointID);
    const init = { method: 'DELETE' };
    const response = await ServerConnection.makeRequest(
      url,
      init,
      this.serverSettings
    );
    if (response.status !== 204) {
      const err = await ServerConnection.ResponseError.create(response);
      throw err;
    }
  }

  /**
   * Open a file and notify the server that it is being actively edited.
   *
   * @param localPath - The path to the file.
   *
   * @param options - Optional parameters such as access mode.
   *
   * @returns A promise which resolves when the server acknowledges the open.
   *
   * #### Notes
   * Delegates to the REST content provider.
   */
  async open(
    localPath: string,
    options?: Contents.IOpenOptions
  ): Promise<void> {
    const contentProvider = this.contentProviderRegistry.getProvider(undefined);
    if (contentProvider?.open) {
      return contentProvider.open(localPath, options);
    }
    return this._restContentProvider.open(localPath, options);
  }

  /**
   * Close a file and notify the server that it is no longer being edited.
   *
   * @param localPath - The path to the file.
   *
   * @returns A promise which resolves when the server acknowledges the close.
   *
   * #### Notes
   * Delegates to the REST content provider.
   */
  async close(localPath: string): Promise<void> {
    const contentProvider = this.contentProviderRegistry.getProvider(undefined);
    if (contentProvider?.close) {
      return contentProvider.close(localPath);
    }
    return this._restContentProvider.close(localPath);
  }

  /**
   * Get a REST url for a file given a path.
   */
  private _getUrl(...args: string[]): string {
    const parts = args.map(path => URLExt.encodeParts(path));
    const baseUrl = this.serverSettings.baseUrl;
    return Private.joinUrl(URLExt.join(baseUrl, this._apiEndpoint), ...parts);
  }

  private _restContentProvider: RestContentProvider;
  private _apiEndpoint: string;
  private _isDisposed = false;
  private _fileChanged = new Signal<this, Contents.IChangedArgs>(this);
}

/**
 * A namespace for ContentsManager statics.
 */
export namespace ContentsManager {
  /**
   * The options used to initialize a contents manager.
   */
  export interface IOptions {
    /**
     * The default drive backend for the contents manager.
     */
    defaultDrive?: Contents.IDrive;

    /**
     * The server settings associated with the manager.
     */
    serverSettings?: ServerConnection.ISettings;
  }
}

/**
 * A namespace for Drive statics.
 */
export namespace Drive {
  /**
   * The options used to initialize a `Drive`.
   */
  export interface IOptions {
    /**
     * The name for the `Drive`, which is used in file
     * paths to disambiguate it from other drives.
     */
    name?: string;

    /**
     * The server settings for the server.
     */
    serverSettings?: ServerConnection.ISettings;

    /**
     * A REST endpoint for drive requests.
     * If not given, defaults to the Jupyter
     * REST API given by [Jupyter Server API](https://petstore.swagger.io/?url=https://raw.githubusercontent.com/jupyter-server/jupyter_server/main/jupyter_server/services/api/api.yaml#!/contents).
     */
    apiEndpoint?: string;

    /**
     * The default content provider.
     *
     * @deprecated since 4.5.1 and will be removed in 5.0
     */
    defaultContentProvider?: IContentProvider;
  }
}

/**
 * A namespace for module private data.
 */
namespace Private {
  /**
   * Normalize a file extension to be of the type `'.foo'`.
   *
   * Adds a leading dot if not present and converts to lower case.
   */
  export function normalizeExtension(extension: string): string {
    if (extension.length > 0 && extension.indexOf('.') !== 0) {
      extension = `.${extension}`;
    }
    return extension;
  }

  /**
   * Join encoded path parts onto the url of a contents endpoint.
   *
   * Throws an error if the joined url resolves outside of that endpoint
   * (e.g. a path containing `..`), as the other services do for their ids.
   */
  export function joinUrl(endpointUrl: string, ...parts: string[]): string {
    // `URLExt.join` collapses repeated slashes, so at most one trails.
    const base = endpointUrl.endsWith('/')
      ? endpointUrl.slice(0, -1)
      : endpointUrl;
    const result = URLExt.join(endpointUrl, ...parts);
    if (result !== base && !result.startsWith(`${base}/`)) {
      throw new Error('Can only be used for contents requests');
    }
    return result;
  }

  /**
   * Copy a model fetched without options, to warn when its content is read.
   *
   * Each provider warns once per extension, so the default drive names each
   * extension once per page load. The copy is a plain object, which
   * `structuredClone()` accepts.
   */
  export function deprecateContent(
    model: Contents.IModel,
    provider: IContentProvider,
    caller?: Error
  ): Contents.IModel {
    if (model.content === null || model.content === undefined) {
      return model;
    }
    let content = model.content;
    let read = false;
    const copy = { ...model };
    Object.defineProperty(copy, 'content', {
      configurable: true,
      enumerable: true,
      get() {
        if (!read) {
          read = true;
          warnContentDeprecated(copy.path, provider, caller);
        }
        return content;
      },
      set(value) {
        content = value;
      }
    });
    deprecatedModels.set(copy, { model, provider, caller });
    return copy;
  }

  /**
   * Get the model, provider and caller of a copy made by `deprecateContent()`.
   */
  export function getDeprecation(
    model: Contents.IModel
  ): IDeprecation | undefined {
    return deprecatedModels.get(model);
  }

  /**
   * The model copied by `deprecateContent()`, the provider that fetched it and
   * an error created by the caller of `get()`.
   */
  export interface IDeprecation {
    model: Contents.IModel;
    provider: IContentProvider;
    caller?: Error;
  }

  /**
   * Warn that content was fetched without options, once per provider and
   * extension.
   */
  function warnContentDeprecated(
    path: string,
    provider: IContentProvider,
    caller?: Error
  ): void {
    const extension = callerExtension(caller);
    let warned = warnedExtensions.get(provider);
    if (!warned) {
      warned = new Set();
      warnedExtensions.set(provider, warned);
    }
    if (warned.has(extension)) {
      return;
    }
    warned.add(extension);
    const fetched = extension
      ? `the ${extension} extension fetched the content of '${path}'`
      : `the content of '${path}' was fetched`;
    console.warn(
      `Deprecated: ${fetched} without options. In a future version, the ` +
        'content will only be returned if requested with `{ content: true }`.'
    );
  }

  /**
   * Get the package name of the first prebuilt extension in the caller stack.
   *
   * Prebuilt extensions are served from `<fullLabextensionsUrl>/<name>/static/`.
   */
  function callerExtension(caller?: Error): string | null {
    const url = PageConfig.getOption('fullLabextensionsUrl');
    const stack = caller?.stack;
    if (!url || !stack) {
      return null;
    }
    const prefix = `${url.replace(/\/+$/, '')}/`;
    const start = stack.indexOf(prefix);
    if (start === -1) {
      return null;
    }
    const match = /^((?:@[^/]+\/)?[^/]+)\/static\//.exec(
      stack.slice(start + prefix.length)
    );
    return match ? match[1] : null;
  }

  const deprecatedModels = new WeakMap<Contents.IModel, IDeprecation>();
  const warnedExtensions = new WeakMap<IContentProvider, Set<string | null>>();
}

/**
 * The default registry of content providers.
 */
export class ContentProviderRegistry implements IContentProviderRegistry {
  /**
   * Construct a new content provider registry.
   *
   * @param options - The options used to initialize the registry.
   */
  constructor(options?: ContentProviderRegistry.IOptions) {
    if (options?.defaultProvider) {
      this.register('default', options.defaultProvider);
    }
  }

  /**
   * Add a content provider to the registry.
   *
   * @param identifier - The identifier of the provider; it can be reused between drives.
   * @param provider - The content provider to register.
   */
  register(identifier: string, provider: IContentProvider): IDisposable {
    if (this._providers.has(identifier)) {
      throw Error(
        `Provider with ${identifier} identifier was already registered on this drive`
      );
    }
    this._providers.set(identifier, provider);

    const fileChangedProxy = (
      _provider: IContentProvider,
      change: Contents.IChangedArgs
    ) => {
      this._fileChanged.emit(change);
    };
    if (provider.fileChanged) {
      provider.fileChanged.connect(fileChangedProxy);
    }

    return new DisposableDelegate(() => {
      if (provider.fileChanged) {
        provider.fileChanged.disconnect(fileChangedProxy);
      }

      if (this._providers.has(identifier)) {
        this._providers.delete(identifier);
      }
    });
  }

  /**
   * Get a content provider matching provided identifier.
   *
   * If no identifier is provided, return the default provider.
   * Throws an error if a provider with given identifier is not found.
   *
   * @param identifier - identifier of the content provider.
   */
  getProvider(identifier?: string): IContentProvider | null {
    if (!identifier) {
      return null;
    }
    const provider = this._providers.get(identifier);
    if (!provider) {
      throw Error(`Provider ${identifier} is not registered`);
    }
    return provider;
  }

  /**
   * A proxy of the file changed signal for all the providers.
   */
  get fileChanged(): ISignal<IContentProviderRegistry, Contents.IChangedArgs> {
    return this._fileChanged;
  }

  private _providers: Map<string, IContentProvider> = new Map();
  private _fileChanged = new Signal<
    IContentProviderRegistry,
    Contents.IChangedArgs
  >(this);
}

export namespace ContentProviderRegistry {
  /**
   * Initialization options for `ContentProviderRegistry`.
   */
  export interface IOptions {
    /**
     * Default provider for the registry.
     * @deprecated Since 4.5.1 and will be removed in 5.0
     */
    defaultProvider?: IContentProvider;
  }
}

/**
 * A content provider using the Jupyter REST API.
 */
export class RestContentProvider implements IContentProvider {
  constructor(options: RestContentProvider.IOptions) {
    this._options = options;
  }

  /**
   * Get a file or directory.
   *
   * @param localPath The path to the file.
   *
   * @param options The options used to fetch the file.
   *
   * @returns A promise which resolves with the file content.
   *
   * Uses the [Jupyter Server API](https://petstore.swagger.io/?url=https://raw.githubusercontent.com/jupyter-server/jupyter_server/main/jupyter_server/services/api/api.yaml#!/contents) and validates the response model.
   */
  async get(
    localPath: string,
    options?: Contents.IFetchOptions
  ): Promise<Contents.IModel> {
    // The stack names the extension of the caller only before the first await.
    const caller = options ? undefined : new Error();
    let url = this._getUrl(localPath);
    if (options) {
      // The notebook type cannot take a format option.
      if (options.type === 'notebook') {
        delete options['format'];
      }
      const content = options.content ? '1' : '0';
      const hash = options.hash ? '1' : '0';
      const params: PartialJSONObject = { ...options, content, hash };
      url += URLExt.objectToQueryString(params);
    }

    const settings = this._options.serverSettings;
    const response = await ServerConnection.makeRequest(url, {}, settings);
    if (response.status !== 200) {
      const err = await ServerConnection.ResponseError.create(response);
      throw err;
    }
    const data = await response.json();
    validate.validateContentsModel(data);
    // The server returns the content when no option is given, but this
    // default will change to match the explicit `content: false` default.
    return options ? data : Private.deprecateContent(data, this, caller);
  }

  /**
   * Save a file.
   *
   * @param localPath - The desired file path.
   *
   * @param options - Optional overrides to the model.
   *
   * @returns A promise which resolves with the file content model when the
   *   file is saved.
   *
   * #### Notes
   * Ensure that `model.content` is populated for the file.
   *
   * Uses the [Jupyter Server API](https://petstore.swagger.io/?url=https://raw.githubusercontent.com/jupyter-server/jupyter_server/main/jupyter_server/services/api/api.yaml#!/contents) and validates the response model.
   */
  async save(
    localPath: string,
    options: Partial<Contents.IModel> = {}
  ): Promise<Contents.IModel> {
    const settings = this._options.serverSettings;
    const url = this._getUrl(localPath);
    const file = new File([JSON.stringify(options)], 'data.json', {
      type: 'application/json'
    });
    const init = {
      method: 'PUT',
      body: file
    };
    const response = await ServerConnection.makeRequest(url, init, settings);
    // will return 200 for an existing file and 201 for a new file
    if (response.status !== 200 && response.status !== 201) {
      const err = await ServerConnection.ResponseError.create(response);
      throw err;
    }
    const data = await response.json();
    validate.validateContentsModel(data);
    return data;
  }

  /**
   * Open a file and notify the server that it is being actively edited.
   *
   * @param localPath - The path to the file.
   *
   * @returns A promise which resolves when the server acknowledges the open.
   */
  async open(
    localPath: string,
    options?: Contents.IOpenOptions
  ): Promise<void> {
    if (!this._openCloseSupported) {
      return;
    }
    const settings = this._options.serverSettings;
    const url = this._getUrl(localPath);
    const body = JSON.stringify({
      operation: 'open',
      clientId: this._clientId,
      mode: options?.mode ?? 'write'
    });
    const init = { method: 'POST', body };
    const response = await ServerConnection.makeRequest(url, init, settings);
    if (response.status === 200 || response.status === 201) {
      this._openCloseSupported = true;
      return;
    }
    if (response.status === 409) {
      // Conflict — file is locked by another client.
      const err = await ServerConnection.ResponseError.create(response);
      this._openCloseSupported = false;
      throw err;
    }
    // Any other status means the server does not support open/close;
    // degrade gracefully.
    this._openCloseSupported = false;
  }

  /**
   * Close a file and notify the server that it is no longer being edited.
   *
   * @param localPath - The path to the file.
   *
   * @returns A promise which resolves when the server acknowledges the close.
   */
  async close(localPath: string): Promise<void> {
    if (!this._openCloseSupported) {
      return;
    }
    const settings = this._options.serverSettings;
    const url = this._getUrl(localPath);
    const body = JSON.stringify({
      operation: 'close',
      clientId: this._clientId
    });
    const init = { method: 'POST', body };
    const response = await ServerConnection.makeRequest(url, init, settings);
    if (response.status === 200 || response.status === 204) {
      this._openCloseSupported = true;
      return;
    }
    this._openCloseSupported = false;
  }

  /**
   * Get a REST url for a file given a path.
   */
  private _getUrl(...args: string[]): string {
    const parts = args.map(path => URLExt.encodeParts(path));
    const baseUrl = this._options.serverSettings.baseUrl;
    return Private.joinUrl(
      URLExt.join(baseUrl, this._options.apiEndpoint),
      ...parts
    );
  }

  private _options: RestContentProvider.IOptions;
  private _clientId = UUID.uuid4();
  private _openCloseSupported = true;
}

/**
 * The namespace for RestContentProvider statics.
 */
export namespace RestContentProvider {
  /**
   * Initialization options for the REST content provider.
   */
  export interface IOptions {
    /**
     * The API endpoint for the content provider.
     */
    apiEndpoint: string;

    /**
     * The server settings for the content provider.
     */
    serverSettings: ServerConnection.ISettings;
  }
}

/**
 * Registry of content providers.
 * @experimental
 */
export interface IContentProviderRegistry {
  /**
   * Add a content provider to the registry.
   *
   * @param identifier - The identifier of the provider; it can be reused between drives.
   * @param provider - The content provider to register.
   */
  register(identifier: string, provider: IContentProvider): IDisposable;

  /**
   * Get a content provider matching provided identifier.
   *
   * If no identifier is provided or the provider is not found, returns null.
   *
   * @param identifier - identifier of the content provider.
   */
  getProvider(identifier?: string): IContentProvider | null;

  /**
   * A proxy of the file changed signal for all the providers.
   */
  readonly fileChanged: ISignal<
    IContentProviderRegistry,
    Contents.IChangedArgs
  >;
}

/**
 * The content provider interface.
 *
 * Content providers are similar to drives, but instead of a data storage,
 * they represent the data retrieval method (think protocol). Each drive
 * can have multiple providers registered, and each provider ID can be
 * used to register an instance of such provider across multiple drives.
 *
 * To provision file contents via a content provider:
 * - register a widget factory with `contentProviderId` option
 * - register a file type with in the document registry with `contentProviderId` option
 *
 * @experimental
 */
export interface IContentProvider extends Pick<
  Contents.IDrive,
  'get' | 'save' | 'sharedModelFactory'
> {
  /**
   * A signal emitted when a file operation takes place.
   *
   * Content providers which perform save operations initiated on the backend
   * may emit this signal to communicate a change in the file contents.
   */
  readonly fileChanged?: ISignal<IContentProvider, Contents.IChangedArgs>;

  /**
   * Open a file and notify the server that it is being actively edited.
   *
   * @param localPath - The path to the file.
   *
   * @param options - Optional parameters such as access mode.
   *
   * @returns A promise which resolves when the server acknowledges the open.
   *
   * #### Notes
   * If not implemented, the drive will handle open/close via the default
   * REST content provider.
   */
  open?(localPath: string, options?: Contents.IOpenOptions): Promise<void>;

  /**
   * Close a file and notify the server that it is no longer being edited.
   *
   * @param localPath - The path to the file.
   *
   * @returns A promise which resolves when the server acknowledges the close.
   */
  close?(localPath: string): Promise<void>;
}
