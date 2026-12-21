import { IndexedGraph } from "../indexed-graph";

/**
 * Options of an {@link IriValidator}: the class hierarchy, and the workspace graph that collisions
 * are looked up in.
 */
export interface IriValidationOptions {
    /**
     * Gives the direct super classes of a class, so that a shape targeting a class also names the
     * instances of its subclasses. By default, the `rdfs:subClassOf` objects of the class in the
     * workspace graph.
     */
    readonly getSuperClasses?: (classIri: string) => Iterable<string>;

    /**
     * The statements of the workspace graph, which collisions are looked up in besides the graph of
     * the document: an IRI a resource should get that is described there, and a value that must be
     * unique that another resource has there. It may include the document's own statements.
     */
    readonly workspaceGraph?: IndexedGraph;

    /**
     * Indicates whether an IRI is described anywhere the graph of the document does not cover, such
     * as in another file of the workspace, or in statements of the document its graph leaves out,
     * so that an IRI a resource should get but is taken is reported as a collision.
     * @deprecated Use {@link workspaceGraph}, which also finds the values that collide. Removed in
     * the next major.
     */
    readonly isDefinedElsewhere?: (iri: string) => boolean;
}
