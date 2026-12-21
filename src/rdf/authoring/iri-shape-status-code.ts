/**
 * The status code of a problem in the IRI and value shapes of a shape graph: a template that cannot
 * be parsed, a shape that is not complete or has invalid values, several IRI shapes or value shapes
 * that target the same class, templates that read each other, or terms of the minting vocabulary
 * this version of Mentor does not know.
 */
export type IriShapeStatusCode =
    | 'InvalidIriTemplate'
    | 'InvalidIriShape'
    | 'IriShapeConflict'
    | 'ValueShapeConflict'
    | 'IriTemplateCycle'
    | 'UnsupportedShapeFeature';
