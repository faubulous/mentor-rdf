import { IndexedGraph } from "../indexed-graph";
import { ClassAncestry } from "./class-ancestry";

/**
 * What IRI shapes are evaluated against: the statements, prefixes and base of the document the
 * resources are named in.
 */
export interface IriShapeContext {
    /**
     * The statements of the document.
     */
    readonly graph: IndexedGraph;

    /**
     * The namespaces of the prefixes the document declares, by prefix; the empty prefix is `''`.
     */
    readonly prefixes: Readonly<Record<string, string>>;

    /**
     * The base IRI the document declares, if any.
     */
    readonly base?: string;

    /**
     * The class hierarchy, which the type rule of `{rdf:type}` slots reads; without one, a type
     * stands only for itself.
     */
    readonly classAncestry?: ClassAncestry;
}
