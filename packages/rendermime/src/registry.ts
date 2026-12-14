/* -----------------------------------------------------------------------------
| Copyright (c) Jupyter Development Team.
| Distributed under the terms of the Modified BSD License.
|----------------------------------------------------------------------------*/
import { Sanitizer } from '@jupyterlab/apputils';
import { LruCache, PageConfig, PathExt, URLExt } from '@jupyterlab/coreutils';
import type { IRenderMime } from '@jupyterlab/rendermime-interfaces';
import { ServerConnection } from '@jupyterlab/services';
import type { Contents } from '@jupyterlab/services';
import type { ITranslator } from '@jupyterlab/translation';
import { nullTranslator } from '@jupyterlab/translation';
import type { ReadonlyPartialJSONObject } from '@lumino/coreutils';
import { MimeModel } from './mimemodel';
import type { IRenderMimeRegistry } from './tokens';

/**
 * How long the result of a path resolution stays usable, in milliseconds.
 *
 * A file named in an output may be created after it was rendered.
 */
const RESOLVE_PATH_CACHE_TTL = 60 * 1000;

/**
 * How many resolved paths one resolver keeps.
 */
const RESOLVE_PATH_CACHE_SIZE = 500;

/**
 * How many path resolutions one resolver runs at a time.
 *
 * Browsers allow about six connections per host, and an output can hold
 * thousands of distinct path-like strings; leaving connections free keeps such
 * an output from delaying the rest of the application.
 */
const RESOLVE_PATH_LANES = 4;

/**
 * An object which manages mime renderer factories.
 *
 * This object is used to render mime models using registered mime
 * renderers, selecting the preferred mime renderer to render the
 * model into a widget.
 *
 * #### Notes
 * This class is not intended to be subclassed.
 */
export class RenderMimeRegistry implements IRenderMimeRegistry {
  /**
   * Construct a new rendermime.
   *
   * @param options - The options for initializing the instance.
   */
  constructor(options: RenderMimeRegistry.IOptions = {}) {
    // Parse the options.
    this.translator = options.translator ?? nullTranslator;
    this.resolver = options.resolver ?? null;
    this.linkHandler = options.linkHandler ?? null;
    this.trustHandler = options.trustHandler ?? null;
    this.latexTypesetter = options.latexTypesetter ?? null;
    this.markdownParser = options.markdownParser ?? null;
    this.sanitizer = options.sanitizer ?? new Sanitizer();

    // Add the initial factories.
    if (options.initialFactories) {
      for (const factory of options.initialFactories) {
        this.addFactory(factory);
      }
    }
  }

  /**
   * The sanitizer used by the rendermime instance.
   */
  readonly sanitizer: IRenderMime.ISanitizer;

  /**
   * The object used to resolve relative urls for the rendermime instance.
   */
  readonly resolver: IRenderMime.IResolver | null;

  /**
   * The object used to handle path opening links.
   */
  readonly linkHandler: IRenderMime.ILinkHandler | null;

  /**
   * The object used to register trusted render boundaries.
   */
  readonly trustHandler: IRenderMime.ITrustHandler | null;

  /**
   * The LaTeX typesetter for the rendermime.
   */
  readonly latexTypesetter: IRenderMime.ILatexTypesetter | null;

  /**
   * The Markdown parser for the rendermime.
   */
  readonly markdownParser: IRenderMime.IMarkdownParser | null;

  /**
   * The application language translator.
   */
  readonly translator: ITranslator;

  /**
   * The ordered list of mimeTypes.
   */
  get mimeTypes(): ReadonlyArray<string> {
    return this._types || (this._types = Private.sortedTypes(this._ranks));
  }

  /**
   * Find the preferred mime type for a mime bundle.
   *
   * @param bundle - The bundle of mime data.
   *
   * @param safe - How to consider safe/unsafe factories. If 'ensure',
   *   it will only consider safe factories. If 'any', any factory will be
   *   considered. If 'prefer', unsafe factories will be considered, but
   *   only after the safe options have been exhausted.
   *
   * @returns The preferred mime type from the available factories,
   *   or `undefined` if the mime type cannot be rendered.
   */
  preferredMimeType(
    bundle: ReadonlyPartialJSONObject,
    safe: 'ensure' | 'prefer' | 'any' = 'ensure'
  ): string | undefined {
    // Try to find a safe factory first, if preferred.
    if (safe === 'ensure' || safe === 'prefer') {
      for (const mt of this.mimeTypes) {
        if (mt in bundle && this._factories[mt].safe) {
          return mt;
        }
      }
    }

    if (safe !== 'ensure') {
      // Otherwise, search for the best factory among all factories.
      for (const mt of this.mimeTypes) {
        if (mt in bundle) {
          return mt;
        }
      }
    }

    // Otherwise, no matching mime type exists.
    return undefined;
  }

  /**
   * Create a renderer for a mime type.
   *
   * @param mimeType - The mime type of interest.
   *
   * @returns A new renderer for the given mime type.
   *
   * @throws An error if no factory exists for the mime type.
   */
  createRenderer(mimeType: string): IRenderMime.IRenderer {
    // Throw an error if no factory exists for the mime type.
    if (!(mimeType in this._factories)) {
      throw new Error(`No factory for mime type: '${mimeType}'`);
    }

    // Invoke the best factory for the given mime type.
    return this._factories[mimeType].createRenderer({
      mimeType,
      resolver: this.resolver,
      sanitizer: this.sanitizer,
      linkHandler: this.linkHandler,
      trustHandler: this.trustHandler,
      latexTypesetter: this.latexTypesetter,
      markdownParser: this.markdownParser,
      translator: this.translator
    });
  }

  /**
   * Create a new mime model.  This is a convenience method.
   *
   * @options - The options used to create the model.
   *
   * @returns A new mime model.
   */
  createModel(options: MimeModel.IOptions = {}): MimeModel {
    return new MimeModel(options);
  }

  /**
   * Create a clone of this rendermime instance.
   *
   * @param options - The options for configuring the clone.
   *
   * @returns A new independent clone of the rendermime.
   */
  clone(options: IRenderMimeRegistry.ICloneOptions = {}): RenderMimeRegistry {
    // Create the clone.
    const clone = new RenderMimeRegistry({
      resolver: options.resolver ?? this.resolver ?? undefined,
      sanitizer: options.sanitizer ?? this.sanitizer ?? undefined,
      linkHandler: options.linkHandler ?? this.linkHandler ?? undefined,
      trustHandler: options.trustHandler ?? this.trustHandler ?? undefined,
      latexTypesetter:
        options.latexTypesetter ?? this.latexTypesetter ?? undefined,
      markdownParser:
        options.markdownParser ?? this.markdownParser ?? undefined,
      translator: this.translator
    });

    // Clone the internal state.
    clone._factories = { ...this._factories };
    clone._ranks = { ...this._ranks };
    clone._id = this._id;

    // Return the cloned object.
    return clone;
  }

  /**
   * Get the renderer factory registered for a mime type.
   *
   * @param mimeType - The mime type of interest.
   *
   * @returns The factory for the mime type, or `undefined`.
   */
  getFactory(mimeType: string): IRenderMime.IRendererFactory | undefined {
    return this._factories[mimeType];
  }

  /**
   * Add a renderer factory to the rendermime.
   *
   * @param factory - The renderer factory of interest.
   *
   * @param rank - The rank of the renderer. A lower rank indicates
   *   a higher priority for rendering. If not given, the rank will
   *   defer to the `defaultRank` of the factory.  If no `defaultRank`
   *   is given, it will default to 100.
   *
   * #### Notes
   * The renderer will replace an existing renderer for the given
   * mimeType.
   */
  addFactory(factory: IRenderMime.IRendererFactory, rank?: number): void {
    if (rank === undefined) {
      rank = factory.defaultRank;
      if (rank === undefined) {
        rank = 100;
      }
    }
    for (const mt of factory.mimeTypes) {
      this._factories[mt] = factory;
      this._ranks[mt] = { rank, id: this._id++ };
    }
    this._types = null;
  }

  /**
   * Remove a mime type.
   *
   * @param mimeType - The mime type of interest.
   */
  removeMimeType(mimeType: string): void {
    delete this._factories[mimeType];
    delete this._ranks[mimeType];
    this._types = null;
  }

  /**
   * Get the rank for a given mime type.
   *
   * @param mimeType - The mime type of interest.
   *
   * @returns The rank of the mime type or undefined.
   */
  getRank(mimeType: string): number | undefined {
    const rank = this._ranks[mimeType];
    return rank && rank.rank;
  }

  /**
   * Set the rank of a given mime type.
   *
   * @param mimeType - The mime type of interest.
   *
   * @param rank - The new rank to assign.
   *
   * #### Notes
   * This is a no-op if the mime type is not registered.
   */
  setRank(mimeType: string, rank: number): void {
    if (!this._ranks[mimeType]) {
      return;
    }
    const id = this._id++;
    this._ranks[mimeType] = { rank, id };
    this._types = null;
  }

  private _id = 0;
  private _ranks: Private.RankMap = {};
  private _types: string[] | null = null;
  private _factories: Private.FactoryMap = {};
}

/**
 * The namespace for `RenderMimeRegistry` class statics.
 */
export namespace RenderMimeRegistry {
  /**
   * The options used to initialize a rendermime instance.
   */
  export interface IOptions {
    /**
     * Initial factories to add to the rendermime instance.
     */
    initialFactories?: ReadonlyArray<IRenderMime.IRendererFactory>;

    /**
     * The sanitizer used to sanitize untrusted html inputs.
     *
     * If not given, a default sanitizer will be used.
     */
    sanitizer?: IRenderMime.ISanitizer;

    /**
     * The initial resolver object.
     *
     * The default is `null`.
     */
    resolver?: IRenderMime.IResolver;

    /**
     * An optional path handler.
     */
    linkHandler?: IRenderMime.ILinkHandler;

    /**
     * An optional trust handler.
     */
    trustHandler?: IRenderMime.ITrustHandler;

    /**
     * An optional LaTeX typesetter.
     */
    latexTypesetter?: IRenderMime.ILatexTypesetter;

    /**
     * An optional Markdown parser.
     */
    markdownParser?: IRenderMime.IMarkdownParser;

    /**
     * The application language translator.
     */
    translator?: ITranslator;
  }

  export interface IUrlResolver extends IRenderMime.IResolver {
    /**
     * The path of the object, from which local urls can be derived.
     */
    path: string;
  }

  /**
   * A default resolver that uses a given reference path and a contents manager.
   */
  export class UrlResolver implements IUrlResolver {
    /**
     * Create a new url resolver.
     */
    constructor(options: IUrlResolverOptions) {
      this._path = options.path;
      this._contents = options.contents;
      this._getKernelId = options.getKernelId;
    }

    /**
     * The path of the object, from which local urls can be derived.
     */
    get path(): string {
      return this._path;
    }
    set path(value: string) {
      this._path = value;
    }

    /**
     * Resolve a relative url to an absolute url path.
     */
    async resolveUrl(url: string): Promise<string> {
      if (this.isLocal(url)) {
        const cwd = encodeURI(PathExt.dirname(this.path));
        url = PathExt.resolve(cwd, url);
      }
      return url;
    }

    /**
     * Get the download url of a given absolute url path.
     *
     * #### Notes
     * The returned URL may include a query parameter.
     */
    async getDownloadUrl(urlPath: string): Promise<string> {
      if (this.isLocal(urlPath)) {
        // decode url->path before passing to contents api
        const path = decodeURIComponent(urlPath);
        // Escaped parent segments (`..%2F`) stop at the drive root, like plain ones.
        const resolved = this._contents.resolvePath(path, '');
        return this._contents.getDownloadUrl(resolved);
      }
      return urlPath;
    }

    /**
     * Whether the URL should be handled by the resolver
     * or not.
     *
     * @param allowRoot - Whether the paths starting at Unix-style filesystem root (`/`) are permitted.
     *
     * #### Notes
     * This is similar to the `isLocal` check in `URLExt`,
     * but it also checks whether the path points to any
     * of the `IDrive`s that may be registered with the contents
     * manager.
     */
    isLocal(url: string, allowRoot: boolean = false): boolean {
      if (this.isMalformed(url)) {
        return false;
      }
      return (
        URLExt.isLocal(url, allowRoot) ||
        !!this._contents.driveName(decodeURI(url))
      );
    }

    /**
     * Resolve a path from Jupyter kernel to a path:
     * - relative to `root_dir` (preferably) this is in jupyter-server scope,
     * - path understood and known by kernel (if such a path exists).
     * Returns `null` if there is no file matching provided path in neither
     * kernel nor jupyter-server contents manager.
     *
     * #### Notes
     * Results are cached: resolution asks the server, and an output can hold
     * thousands of path-like strings.
     */
    async resolvePath(
      path: string
    ): Promise<IRenderMime.IResolvedLocation | null> {
      const kernelId = this._getKernelId?.() ?? '';
      if (kernelId !== this._resolvePathCacheKernelId) {
        // A path can resolve to a file which only the kernel can see.
        this._resolvePathCache.clear();
        this._resolvePathCacheKernelId = kernelId;
      }
      const cached = this._resolvePathCache.get(path);
      if (
        cached &&
        (cached.pending || Date.now() - cached.time < RESOLVE_PATH_CACHE_TTL)
      ) {
        return cached.result;
      }
      return this._resolveAndRememberPath(path);
    }

    /**
     * Whether the URL can be decoded using `decodeURI`.
     */
    isMalformed(url: string): boolean {
      try {
        decodeURI(url);
        return false;
      } catch (error: unknown) {
        if (error instanceof URIError) {
          return true;
        }
        throw error;
      }
    }

    /**
     * Resolve a path and keep the result for the callers which follow.
     */
    private _resolveAndRememberPath(
      path: string
    ): Promise<IRenderMime.IResolvedLocation | null> {
      const entry: Private.IResolvePathCacheEntry = {
        pending: true,
        time: Date.now(),
        result: this._resolveInLane(path)
      };
      entry.result = entry.result.then(
        result => {
          entry.pending = false;
          entry.time = Date.now();
          return result;
        },
        error => {
          // A failed lookup does not show whether the file exists, so it is
          // reported as unresolved and left expired: a server hiccup must not
          // hide a link until the entry ages out.
          console.warn(`Could not resolve location of ${path}`, error);
          entry.pending = false;
          entry.time = 0;
          return null;
        }
      );
      this._resolvePathCache.set(path, entry);
      return entry.result;
    }

    /**
     * Resolve a path in one of the lanes, each of which runs the resolutions
     * given to it one after another.
     */
    private _resolveInLane(
      path: string
    ): Promise<IRenderMime.IResolvedLocation | null> {
      const lane = (this._resolvePathLane + 1) % RESOLVE_PATH_LANES;
      this._resolvePathLane = lane;
      const result = this._resolvePathLanes[lane].then(() =>
        this._resolveUncachedPath(path)
      );
      // A rejection must not stop the lane from taking the next resolution.
      this._resolvePathLanes[lane] = result.catch(() => undefined);
      return result;
    }

    private async _resolveUncachedPath(
      path: string
    ): Promise<IRenderMime.IResolvedLocation | null> {
      const resolved = await this._resolvePathUsingServerApi(path);
      if (resolved !== undefined) {
        return resolved;
      }
      return this._resolvePathUsingLegacyHeuristics(path);
    }

    private async _resolvePathUsingServerApi(
      path: string
    ): Promise<IRenderMime.IResolvedLocation | null | undefined> {
      if (this._resolvePathApiAvailable === false) {
        return undefined;
      }

      const params: Private.IResolvePathQuery = { path };
      const kernelId = this._getKernelId?.();
      if (kernelId) {
        // `kernel` is expected by jupyter-server resolvePath handler.
        params.kernel = kernelId;
      }

      let response = await this._makeResolvePathRequest(params);
      if (!response) {
        throw new Error(`Could not reach the server to resolve ${path}`);
      }

      if (response.status === 404) {
        this._resolvePathApiAvailable = false;
        return undefined;
      }
      if (!response.ok) {
        throw new Error(
          `Server answered ${response.status} when resolving ${path}`
        );
      }
      this._resolvePathApiAvailable = true;

      try {
        const data =
          (await response.json()) as Private.IResolvePathResponse | null;
        const resolved =
          data?.resolved?.filter(Private.isResolvedLocation) ?? [];
        const hasUnresolvedKernelScope =
          data?.unresolved?.some(
            item =>
              !!item &&
              typeof item === 'object' &&
              (item as { scope?: unknown }).scope === 'kernel'
          ) ?? false;
        if (!resolved.length) {
          if (hasUnresolvedKernelScope) {
            return null;
          }
          return null;
        }

        // Prefer server-scoped paths when both scopes are available.
        return resolved.find(item => item.scope === 'server') ?? resolved[0];
      } catch {
        throw new Error(`Could not read the resolution of ${path}`);
      }
    }

    private async _makeResolvePathRequest(
      params: Private.IResolvePathQuery
    ): Promise<Response | null> {
      const serverSettings = this._contents.serverSettings;
      const url =
        URLExt.join(serverSettings.baseUrl, 'api', 'resolvePath') +
        URLExt.objectToQueryString(params);
      try {
        return await ServerConnection.makeRequest(url, {}, serverSettings);
      } catch {
        return null;
      }
    }

    private async _resolvePathUsingLegacyHeuristics(
      path: string
    ): Promise<IRenderMime.IResolvedLocation | null> {
      const rootDir = PageConfig.getOption('rootUri').replace('file://', '');
      // Workaround: expand `~` path using root dir (if it matches).
      if (path.startsWith('~/') && rootDir.startsWith('/home/')) {
        // For now we assume that kernel is in root dir.
        path = rootDir.split('/').slice(0, 3).join('/') + path.substring(1);
      }
      if (path.startsWith(rootDir) || path.startsWith('./')) {
        try {
          const relativePath = path.replace(rootDir, '');
          // If file exists on the server we have guessed right.
          const response = await this._contents.get(relativePath, {
            content: false
          });
          return {
            path: response.path,
            scope: 'server'
          };
        } catch (error) {
          if (
            error instanceof ServerConnection.ResponseError &&
            error.response.status === 404
          ) {
            // The file seems like it should be on the server but is not.
            return null;
          }
          throw error;
        }
      }
      // The file is not accessible from jupyter-server but maybe it is
      // available from DAP `source`; we assume the path is available
      // from kernel because currently we have no way of checking this
      // without introducing a cycle (unless we were to set the debugger
      // service instance on the resolver later).
      return {
        path: path,
        scope: 'kernel'
      };
    }

    private _path: string;
    private _contents: Contents.IManager;
    private _getKernelId?: () => string | null | undefined;
    private _resolvePathApiAvailable: boolean | null = null;
    private _resolvePathCache = new LruCache<
      string,
      Private.IResolvePathCacheEntry
    >({ maxSize: RESOLVE_PATH_CACHE_SIZE });
    private _resolvePathCacheKernelId = '';
    private _resolvePathLanes: Promise<unknown>[] = Array.from(
      { length: RESOLVE_PATH_LANES },
      () => Promise.resolve()
    );
    private _resolvePathLane = 0;
  }

  /**
   * The options used to create a UrlResolver.
   */
  export interface IUrlResolverOptions {
    /**
     * The path providing context for local urls.
     *
     * #### Notes
     * Either session or path must be given, and path takes precedence.
     */
    path: string;

    /**
     * The contents manager used by the resolver.
     */
    contents: Contents.IManager;

    /**
     * Get the current kernel id used by the `resolvePath` endpoint.
     */
    getKernelId?: () => string | null | undefined;
  }

  /**
   * The factory of resolvers.
   */
  export interface IUrlResolverFactory {
    /**
     * Create an URL resolver.
     */
    createResolver(
      options: RenderMimeRegistry.IUrlResolverOptions
    ): IUrlResolver;
  }
}

/**
 * The namespace for the module implementation details.
 */
namespace Private {
  export interface IResolvePathQuery {
    [key: string]: string | undefined;
    path: string;
    kernel?: string;
  }

  export interface IResolvePathResponse {
    resolved?: unknown[];
    unresolved?: unknown[];
  }

  /**
   * A remembered path resolution.
   */
  export interface IResolvePathCacheEntry {
    /**
     * The resolution, shared by every caller asking for the same path.
     */
    result: Promise<IRenderMime.IResolvedLocation | null>;
    /**
     * When the request finished, or when it started while it is pending.
     */
    time: number;
    /**
     * Whether the request is still in flight; a pending entry never expires.
     */
    pending: boolean;
  }

  export function isResolvedLocation(
    item: unknown
  ): item is IRenderMime.IResolvedLocation {
    if (!item || typeof item !== 'object') {
      return false;
    }
    const candidate = item as Partial<IRenderMime.IResolvedLocation>;
    return (
      typeof candidate.path === 'string' &&
      (candidate.scope === 'server' || candidate.scope === 'kernel')
    );
  }

  /**
   * A type alias for a mime rank and tie-breaking id.
   */
  export type RankPair = { readonly id: number; readonly rank: number };

  /**
   * A type alias for a mapping of mime type -> rank pair.
   */
  export type RankMap = { [key: string]: RankPair };

  /**
   * A type alias for a mapping of mime type -> ordered factories.
   */
  export type FactoryMap = { [key: string]: IRenderMime.IRendererFactory };

  /**
   * Get the mime types in the map, ordered by rank.
   */
  export function sortedTypes(map: RankMap): string[] {
    return Object.keys(map).sort((a, b) => {
      const p1 = map[a];
      const p2 = map[b];
      if (p1.rank !== p2.rank) {
        return p1.rank - p2.rank;
      }
      return p1.id - p2.id;
    });
  }
}
