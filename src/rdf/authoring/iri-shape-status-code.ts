/**
 * The status code of a problem in the IRI shapes of a shape graph: a template that cannot be
 * parsed, an IRI shape that is not complete or has invalid values, several IRI shapes that target
 * the same class, or terms of a version of the extensions this one does not support.
 */
export type IriShapeStatusCode = 'InvalidIriTemplate' | 'InvalidIriShape' | 'IriShapeConflict' | 'UnsupportedShapeFeature';
