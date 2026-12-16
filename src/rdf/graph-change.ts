import * as rdfjs from "@rdfjs/types";

/**
 * A change of a graph: the quads an edit added to it and deleted from it.
 */
export interface GraphChange {
    /**
     * The quads the change added.
     */
    readonly added: Iterable<rdfjs.Quad>;

    /**
     * The quads the change deleted.
     */
    readonly deleted: Iterable<rdfjs.Quad>;
}
