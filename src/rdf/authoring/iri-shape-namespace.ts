import { IriTemplate } from "./iri-template";

/**
 * The namespace of an IRI shape: fixed, or made by a template.
 */
export type IriShapeNamespace = { readonly kind: 'fixed'; readonly iri: string } | { readonly kind: 'template'; readonly template: IriTemplate };
