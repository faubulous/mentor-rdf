import * as rdfjs from "@rdfjs/types";
import { RdfDataFactory } from "../rdf/rdf-data-factory";
import { QuadIndex } from "./quad-index";

const { namedNode, literal, blankNode } = RdfDataFactory;

const EX = 'https://example.org/';

const TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';

const LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';

const PUMP = namedNode(EX + 'Pump');

/**
 * Create a quad in the default graph.
 */
const quad = (subject: rdfjs.Quad_Subject, predicate: rdfjs.Quad_Predicate, object: rdfjs.Quad_Object) => RdfDataFactory.quad(subject, predicate, object);

const INDEX = new QuadIndex([
    quad(PUMP, namedNode(TYPE), namedNode(EX + 'Equipment')),
    quad(PUMP, namedNode(TYPE), blankNode('b1')),
    quad(PUMP, namedNode(LABEL), literal('pump', 'en')),
    quad(namedNode(EX + 'Valve'), namedNode(TYPE), namedNode(EX + 'Equipment'))
]);

describe('QuadIndex', () => {
    it('finds the objects of a subject by a predicate', () => {
        expect(INDEX.getObjects(PUMP, LABEL).map(term => term.value)).toEqual(['pump']);
        expect(INDEX.getObjects(PUMP, EX + 'unknown')).toEqual([]);
    });

    it('finds the subjects of an object by a predicate', () => {
        expect(INDEX.getSubjects(TYPE, namedNode(EX + 'Equipment')).map(term => term.value)).toEqual([EX + 'Pump', EX + 'Valve']);
    });

    it('gives the named types of a subject', () => {
        expect(INDEX.getTypes(PUMP)).toEqual([EX + 'Equipment']);
    });

    it('knows the subjects it holds statements about, in the order they were first added', () => {
        expect(INDEX.hasSubject(PUMP)).toBe(true);
        expect(INDEX.hasSubject(namedNode(EX + 'Equipment'))).toBe(false);
        expect([...INDEX.getAllSubjects()].map(term => term.value)).toEqual([EX + 'Pump', EX + 'Valve']);
    });

    it('tells literals apart by their language and datatype', () => {
        expect(QuadIndex.getTermKey(literal('a', 'en'))).not.toBe(QuadIndex.getTermKey(literal('a')));
        expect(QuadIndex.getTermKey(namedNode(EX))).not.toBe(QuadIndex.getTermKey(literal(EX)));
    });
});
