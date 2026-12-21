import * as rdfjs from "@rdfjs/types";

/**
 * Options of an {@link IriValidator}: the class hierarchy, and the IRIs and values defined
 * elsewhere.
 */
export interface IriValidationOptions {
    /**
     * Gives the direct super classes of a class, so that a shape targeting a class also names the
     * instances of its subclasses.
     */
    readonly getSuperClasses?: (classIri: string) => Iterable<string>;

    /**
     * Indicates whether an IRI is described anywhere the graph of the document does not cover, such
     * as in another file of the workspace, or in statements of the document its graph leaves out,
     * so that an IRI a resource should get but is taken is reported as a collision.
     */
    readonly isDefinedElsewhere?: (iri: string) => boolean;

    /**
     * Indicates whether a resource described anywhere the graph of the document does not cover has
     * a value for a property, so that a value that must be unique but is taken is reported as a
     * collision.
     */
    readonly isValueUsedElsewhere?: (predicate: string, value: rdfjs.Term) => boolean;
}
