/**
 * The status code of a validation result: what is wrong with the IRI of a resource or with a value
 * a value shape makes.
 */
export type IriValidationStatusCode =
    | 'NonconformingIri'
    | 'IriCollision'
    | 'PendingIri'
    | 'AmbiguousIriTemplate'
    | 'InvalidIri'
    | 'MissingIriNamespace'
    | 'UndeclaredPrefix'
    | 'IriShapeConflict'
    | 'PendingValue'
    | 'NonconformingValue'
    | 'AmbiguousValueTemplate'
    | 'ValueCollision'
    | 'ValueShapeConflict';
