/**
 * The shape whose target classes apply most specifically to a resource, or the shapes that apply
 * equally.
 */
export type TargetClassMatch<T> = { readonly kind: 'shape'; readonly shape: T } | { readonly kind: 'conflict'; readonly shapes: readonly T[] };
