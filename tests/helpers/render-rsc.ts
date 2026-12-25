import { Fragment, Suspense, cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';

export async function resolveServerComponent(node: ReactNode | Promise<ReactNode>): Promise<ReactElement> {
  return (await resolveNode(await node)) as ReactElement;
}

async function resolveNode(node: ReactNode): Promise<ReactNode> {
  if (node == null || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') {
    return node;
  }

  if (Array.isArray(node)) {
    return Promise.all(node.map((child) => resolveNode(child)));
  }

  if (!isValidElement(node)) {
    return node;
  }

  const element = node as ReactElement<Record<string, unknown>>;

  if (element.type === Suspense || element.type === Fragment) {
    const resolvedChildren = await resolveNode(element.props.children as ReactNode);
    return Array.isArray(resolvedChildren)
      ? cloneElement(element, undefined, ...resolvedChildren)
      : cloneElement(element, undefined, resolvedChildren);
  }

  if (typeof element.type === 'function') {
    const fn = element.type as (props: Record<string, unknown>) => ReactNode | Promise<ReactNode>;
    if (fn.constructor.name === 'AsyncFunction') {
      const rendered = await fn(element.props);
      return resolveNode(rendered);
    }
  }

  if ('children' in element.props && element.props.children !== undefined) {
    const resolvedChildren = await resolveNode(element.props.children as ReactNode);
    return Array.isArray(resolvedChildren)
      ? cloneElement(element, undefined, ...resolvedChildren)
      : cloneElement(element, undefined, resolvedChildren);
  }

  return element;
}
