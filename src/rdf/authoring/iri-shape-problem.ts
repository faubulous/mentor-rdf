import { IriShapeStatusCode } from "./iri-shape-status-code";

/**
 * A problem in the IRI shapes of a shape graph.
 */
export interface IriShapeProblem {
    /**
     * What is wrong.
     */
    readonly code: IriShapeStatusCode;

    /**
     * The IRI or blank node label of the resource the problem is about: a node shape, a property
     * shape, an IRI shape or, for a term of the minting vocabulary this version does not know, the
     * term.
     */
    readonly focusNode: string;

    /**
     * What is wrong, in a sentence for the author of the shapes.
     */
    readonly message: string;
}
