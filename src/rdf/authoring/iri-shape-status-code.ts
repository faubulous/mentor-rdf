/**
 * The status code of a problem in the IRI shapes of a shape graph: a template that cannot be
 * parsed, an IRI shape that is not complete, or terms of a version of the extensions this one does
 * not support.
 */
export type IriShapeStatusCode = 'iri-template-invalid' | 'iri-shape-invalid' | 'iri-unsupported';
