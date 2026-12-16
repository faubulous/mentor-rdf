import { IriShapeFailureReason } from "./iri-shape-failure-reason";

/**
 * The result of making the IRI of a resource: the IRI, or why it cannot be made.
 */
export type IriGenerationResult = { readonly kind: 'iri'; readonly iri: string } | IriShapeFailureReason;
