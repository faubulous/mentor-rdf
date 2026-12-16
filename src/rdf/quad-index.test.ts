import * as rdfjs from "@rdfjs/types";
import { RDF, RDFS } from "../ontologies";
import { RdfDataFactory } from "./rdf-data-factory";
import { QuadIndex } from "./quad-index";

const { namedNode, literal, blankNode } = RdfDataFactory;

const EX = 'https://example.org/';

const PUMP = namedNode(EX + 'Pump');

/**
 * Create a quad in the default graph.
 */
const quad = (subject: rdfjs.Quad_Subject, predicate: rdfjs.Quad_Predicate, object: rdfjs.Quad_Object) => RdfDataFactory.quad(subject, predicate, object);

const INDEX = new QuadIndex([
    quad(PUMP, namedNode(RDF.type), namedNode(EX + 'Equipment')),
    quad(PUMP, namedNode(RDF.type), blankNode('b1')),
    quad(PUMP, namedNode(RDFS.label), literal('pump', 'en')),
    quad(namedNode(EX + 'Valve'), namedNode(RDF.type), namedNode(EX + 'Equipment'))
]);

describe('QuadIndex', () => {
    it('finds the objects of a subject by a predicate', () => {
        expect(INDEX.getObjects(PUMP, RDFS.label).map(term => term.value)).toEqual(['pump']);
        expect(INDEX.getObjects(PUMP, EX + 'unknown')).toEqual([]);
    });

    it('finds the subjects of an object by a predicate', () => {
        expect(INDEX.getSubjects(RDF.type, namedNode(EX + 'Equipment')).map(term => term.value)).toEqual([EX + 'Pump', EX + 'Valve']);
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

    it('adds and deletes quads, also in the subjects already indexed backwards', () => {
        const label = quad(PUMP, namedNode(RDFS.label), literal('pump', 'en'));
        const index = new QuadIndex([label]);

        expect(index.getSubjects(RDFS.label, literal('pump', 'en'))).toEqual([PUMP]);

        index.add(quad(namedNode(EX + 'Pump2'), namedNode(RDFS.label), literal('pump', 'en')));

        expect(index.getSubjects(RDFS.label, literal('pump', 'en')).map(term => term.value)).toEqual([EX + 'Pump', EX + 'Pump2']);
        expect(index.delete(label)).toBe(true);
        expect(index.delete(label)).toBe(false);
        expect(index.getSubjects(RDFS.label, literal('pump', 'en')).map(term => term.value)).toEqual([EX + 'Pump2']);
        expect(index.hasSubject(PUMP)).toBe(false);
        expect([...index.getAllSubjects()].map(term => term.value)).toEqual([EX + 'Pump2']);
    });

    it('deletes a statement with all its equal quads, as a graph holds it once', () => {
        const label = quad(PUMP, namedNode(RDFS.label), literal('pump', 'en'));
        const index = new QuadIndex([label, quad(PUMP, namedNode(RDFS.label), literal('pump', 'en')), quad(PUMP, namedNode(RDFS.label), literal('Pumpe', 'de'))]);

        expect(index.getSubjects(RDFS.label, literal('pump', 'en'))).toHaveLength(2);

        index.delete(label);

        expect(index.getObjects(PUMP, RDFS.label).map(term => term.value)).toEqual(['Pumpe']);
        expect(index.getSubjects(RDFS.label, literal('pump', 'en'))).toEqual([]);
    });

    it('records the terms a function looks up, also for recordings around it', () => {
        const outer = INDEX.recordReads(() => {
            const inner = INDEX.recordReads(() => INDEX.getObjects(PUMP, RDFS.label));

            INDEX.getSubjects(RDF.type, namedNode(EX + 'Equipment'));

            return inner.reads;
        });

        expect([...outer.result]).toEqual([EX + 'Pump']);
        expect([...outer.reads].sort()).toEqual([EX + 'Equipment', EX + 'Pump']);
        expect(INDEX.getObjects(PUMP, RDFS.label)).toHaveLength(1);
    });

    it('leaves the ignored key out of the reads and stops recording after the outermost recording', () => {
        const recorded = INDEX.recordReads(() => {
            INDEX.getObjects(PUMP, RDFS.label);
            INDEX.getObjects(PUMP, RDF.type);
        }, EX + 'Pump');

        expect(recorded.reads).toEqual([]);

        INDEX.getObjects(PUMP, RDFS.label);

        expect(INDEX.recordReads(() => INDEX.getSubjects(RDF.type, namedNode(EX + 'Equipment'))).reads).toEqual([EX + 'Equipment']);
    });
});
