import { IriShapeFailureReason } from "./iri-shape-failure-reason";

/**
 * The status of the IRI of a resource against its IRI shape: conforming, nonconforming, outside
 * the namespace of the shape, or why it cannot be validated.
 */
export type IriStatus =
    | { readonly kind: 'conforming' }
    | { readonly kind: 'nonconforming'; readonly expected?: string }
    | { readonly kind: 'external' }
    | IriShapeFailureReason;
