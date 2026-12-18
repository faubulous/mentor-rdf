/**
 * The status code of a validation result: what is wrong with the IRI of a resource.
 */
export type IriValidationStatusCode =
    | 'NonconformingIri'
    | 'IriCollision'
    | 'PendingIri'
    | 'AmbiguousIriTemplate'
    | 'InvalidIri'
    | 'MissingIriNamespace'
    | 'IriShapeConflict';
