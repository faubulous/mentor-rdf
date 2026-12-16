import * as rdfjs from "@rdfjs/types";
import type * as rdflib from "rdflib";
import { RdfDataFactory } from "./rdf-data-factory";

/**
 * Converts an rdflib term to an RDFJS term.
 * @param term The rdflib term to convert.
 * @returns The corresponding RDFJS term.
 */
export const toRdfjsTerm = (term: rdflib.Node): rdfjs.Term => {
    switch (term.termType) {
        case 'NamedNode':
            return RdfDataFactory.namedNode(term.value);
        case 'BlankNode':
            return RdfDataFactory.blankNode(term.value);
        case 'Literal': {
            const literal = term as rdflib.Literal;

            if (literal.language) {
                return RdfDataFactory.literal(term.value, literal.language);
            } else if (literal.datatype) {
                return RdfDataFactory.literal(term.value, RdfDataFactory.namedNode(literal.datatype.value));
            } else {
                return RdfDataFactory.literal(term.value);
            }
        }
        default: {
            throw new Error(`Unsupported RDF termType: ${term.termType}`);
        }
    }
}

/**
 * The rdflib module. It is loaded on demand, so its functions are passed in.
 */
export type Rdflib = typeof rdflib;

/**
 * Converts an RDFJS term to an rdflib term adding compareTerm methods required by rdflib serializers.
 * @param term The RDFJS term to convert.
 * @param rdflib The rdflib module.
 * @returns The corresponding rdflib term.
 */
export const toRdflibTerm = (term: rdfjs.Term, rdflib: Rdflib) => {
    switch (term.termType) {
        case 'NamedNode':
            return rdflib.namedNode(term.value);
        case 'BlankNode':
            return rdflib.blankNode(term.value);
        case 'Literal': {
            const literal = term as rdfjs.Literal;

            if (literal.language) {
                return rdflib.lit(term.value, literal.language);
            } else if (literal.datatype) {
                return rdflib.lit(term.value, undefined, rdflib.namedNode(literal.datatype.value));
            } else {
                return rdflib.lit(term.value);
            }
        }
        default: {
            throw new Error(`Unsupported RDF termType: ${term.termType}`);
        }
    }
};

/**
 * Escape a text so that a regular expression matches it literally.
 * @param text The text.
 * @returns The text with the characters that have a meaning in regular expressions escaped.
 */
export function escapeRegExp(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}
