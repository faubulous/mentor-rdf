import { IriShape } from "./iri-shape";

/**
 * The IRI shape a resource is named by, or the shapes that apply equally.
 */
export type IriShapeMatch = { readonly kind: 'shape'; readonly shape: IriShape } | { readonly kind: 'conflict'; readonly shapes: readonly IriShape[] };
