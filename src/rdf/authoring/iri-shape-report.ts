import { IriShapeProblem } from "./iri-shape-problem";
import { IriShapeSet } from "./iri-shape-set";

/**
 * The report of reading the IRI and value shapes of a shape graph: the shapes, and the problems
 * found.
 */
export interface IriShapeReport {
    /**
     * The shapes that could be read.
     */
    readonly shapes: IriShapeSet;

    /**
     * The problems found.
     */
    readonly problems: readonly IriShapeProblem[];
}
