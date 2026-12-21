import * as rdfjs from "@rdfjs/types";
import { IndexedGraph } from "../indexed-graph";

/**
 * What a template is evaluated against: the resource being named and the document it is named in.
 */
export interface IriTemplateContext {
    /**
     * The resource being named; the paths of the slots start at it.
     */
    readonly subject: rdfjs.Term;

    /**
     * The statements the paths are followed in.
     */
    readonly graph: IndexedGraph;

    /**
     * The language of the literals a slot reads when it names none.
     */
    readonly language: string;

    /**
     * The namespaces of the prefixes the document declares, by prefix.
     */
    readonly prefixes: Readonly<Record<string, string>>;

    /**
     * The base IRI of the document, if it declares one.
     */
    readonly base?: string;

    /**
     * Applies the type rule to the types of the resource, for a slot whose path starts with
     * `rdf:type`: gives the one type to read, or several when the choice is ambiguous. Without it,
     * such a slot reads every type.
     */
    readonly selectTypes?: (types: readonly rdfjs.Term[]) => readonly rdfjs.Term[];
}
