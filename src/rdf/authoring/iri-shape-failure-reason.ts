import { IriTemplateFailureReason } from "./iri-template-failure-reason";

/**
 * Why no IRI can be made or validated: a slot without one value, no namespace at all, or a text
 * that cannot be part of an IRI.
 */
export type IriShapeFailureReason =
    | IriTemplateFailureReason
    | { readonly kind: 'no-namespace' }
    | { readonly kind: 'invalid'; readonly part: 'namespace' | 'localPart'; readonly text: string };
