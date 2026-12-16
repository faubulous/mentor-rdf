/**
 * The status code of a validation result: what is wrong with the IRI of a resource.
 */
export type IriValidationStatusCode =
    | 'iri-nonconforming'
    | 'iri-collision'
    | 'iri-pending'
    | 'iri-template-ambiguous'
    | 'iri-invalid'
    | 'iri-no-namespace'
    | 'iri-shape-conflict';
