// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { IRenderMime } from '@jupyterlab/rendermime-interfaces';
import * as React from 'react';
import type { TableOfContents } from './tokens';
import type { TreeItemElement } from '@jupyter/react-components';
import { TreeItem } from '@jupyter/react-components';

/**
 * Interface describing component properties.
 */
export interface ITableOfContentsItemsProps {
  /**
   * Whether this item is active or not.
   */
  isActive: boolean;
  /**
   * Heading to render.
   */
  heading: TableOfContents.IHeading;

  /**
   * Typesetter used to render equations in the heading, if available.
   */
  latexTypesetter?: IRenderMime.ILatexTypesetter | null;

  /**
   * On `mouse-down` event callback.
   */
  onMouseDown: (heading: TableOfContents.IHeading) => void;

  /**
   * Collapse/Expand event callback.
   */
  onCollapse: (heading: TableOfContents.IHeading) => void;
}

/**
 * React component for a table of contents entry.
 */
export class TableOfContentsItem extends React.PureComponent<
  React.PropsWithChildren<ITableOfContentsItemsProps>
> {
  componentDidMount(): void {
    this._renderHeading();
  }

  componentDidUpdate(): void {
    this._renderHeading();
  }

  /**
   * Write the heading text into its node and typeset equations in it.
   *
   * The node is not managed by React, because the typesetter replaces
   * the equation source with rendered output.
   */
  private _renderHeading(): void {
    const node = this._headingNode;
    if (!node) {
      return;
    }
    const { heading, latexTypesetter } = this.props;
    const key = JSON.stringify([
      heading.text,
      heading.segments ?? null,
      heading.mathParseOptions ?? null
    ]);
    if (
      this._renderedKey === key &&
      this._renderedTypesetter === latexTypesetter
    ) {
      return;
    }
    this._renderedKey = key;
    this._renderedTypesetter = latexTypesetter;
    node.textContent = '';
    if (!heading.segments) {
      node.textContent = heading.text;
      if (latexTypesetter) {
        const result = latexTypesetter.typeset(node);
        if (result instanceof Promise) {
          result.catch(console.warn);
        }
      }
      return;
    }
    // Typeset only the math segments: literal text can contain
    // dollars, as in code spans or escaped dollars, that are not
    // equations and must not be paired up by the typesetter.
    const mathNodes: HTMLSpanElement[] = [];
    for (const segment of heading.segments) {
      if (segment.math) {
        const span = document.createElement('span');
        span.textContent = segment.text;
        node.appendChild(span);
        mathNodes.push(span);
      } else {
        node.appendChild(document.createTextNode(segment.text));
      }
    }
    if (!latexTypesetter || mathNodes.length === 0) {
      return;
    }
    const typesetter = heading.mathParseOptions
      ? (latexTypesetter.withParseOptions?.(heading.mathParseOptions) ??
        latexTypesetter)
      : latexTypesetter;
    void (async () => {
      for (const mathNode of mathNodes) {
        await typesetter.typeset(mathNode);
      }
    })().catch(console.warn);
  }

  private _headingNode: HTMLSpanElement | null = null;
  private _renderedKey: string | null = null;
  private _renderedTypesetter?: IRenderMime.ILatexTypesetter | null;

  /**
   * Renders a table of contents entry.
   *
   * @returns rendered entry
   */
  render(): JSX.Element | null {
    const { children, isActive, heading, onCollapse, onMouseDown } = this.props;

    // Handling toggle of collapse and expand
    const handleToggle = (event: CustomEvent) => {
      // This will toggle the state and call the appropriate collapse or expand function
      if (
        !event.defaultPrevented &&
        (event.target as TreeItemElement).expanded !== !heading.collapsed
      ) {
        event.preventDefault();
        onCollapse(heading);
      }
    };

    return (
      <TreeItem
        className={'jp-tocItem jp-TreeItem nested'}
        selected={isActive}
        expanded={!heading.collapsed}
        onExpand={handleToggle}
        onMouseDown={(event: React.SyntheticEvent<HTMLElement>) => {
          // React only on deepest item
          if (!event.defaultPrevented) {
            event.preventDefault();
            onMouseDown(heading);
          }
        }}
        onKeyUp={event => {
          // React on key up because key down is used for tree view navigation
          // and therefore key-down on Enter is default prevented to change the
          // selection state
          if (!event.defaultPrevented && event.key === 'Enter' && !isActive) {
            event.preventDefault();
            onMouseDown(heading);
          }
        }}
      >
        <div className="jp-tocItem-heading">
          <span
            className="jp-tocItem-content"
            title={heading.text}
            {...heading.dataset}
          >
            {heading.prefix}
            <span
              ref={node => {
                this._headingNode = node;
              }}
            />
          </span>
        </div>
        {children}
      </TreeItem>
    );
  }
}
