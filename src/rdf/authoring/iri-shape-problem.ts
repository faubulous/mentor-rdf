import * as rdfjs from "@rdfjs/types";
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
     * The property whose value the problem is in, such as `mint:localPart` for a template that
     * cannot be parsed; the IRI shape or value shape states it, not the focus node.
     */
    readonly path?: string;

    /**
     * The value the problem is in, such as the literal of a template that cannot be parsed.
     */
    readonly value?: rdfjs.Term;

    /**
     * Where the text the problem is about starts in the value, counted in UTF-16 code units from 0.
     */
    readonly start?: number;

    /**
     * Where the text the problem is about ends in the value, after its last code unit.
     */
    readonly end?: number;

    /**
     * What is wrong, in a sentence for the author of the shapes.
     */
    readonly message: string;
}
