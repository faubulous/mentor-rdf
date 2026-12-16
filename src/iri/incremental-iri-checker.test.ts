import * as rdfjs from "@rdfjs/types";
import { IncrementalIriChecker } from "./incremental-iri-checker";
import { IriDocumentChecker, IriReport } from "./iri-document-checker";
import { IriShape } from "./iri-shape";
import { QuadIndex } from "./quad-index";
import { parseTurtle, readShapes, SHAPE_PREFIXES } from "./tests/helpers";

const SHAPES = readShapes(`${SHAPE_PREFIXES}
:ClassShape a sh:NodeShape ;
    sh:targetClass owl:Class ;
    shx:iri [ a shx:IriShape ; shx:localPart "{rdfs:label|pascal}" ] .

:ConceptShape a sh:NodeShape ;
    sh:targetClass skos:Concept ;
    shx:iri [ a shx:IriShape ; shx:localPart "{skos:prefLabel|kebab}" ] .

:PropertyShapeShape a sh:NodeShape ;
    sh:targetClass sh:PropertyShape ;
    shx:iri [ a shx:IriShape ; shx:localPart "{^sh:property/sh:targetClass}-{sh:path|camel}" ] .
`).shapes;

const PREFIXES = `
PREFIX owl: <http://www.w3.org/2002/07/owl#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
PREFIX sh: <http://www.w3.org/ns/shacl#>
PREFIX : <https://example.org/plant#>
`;

const NO_SUPER_CLASSES = { getSuperClasses: () => [] };

/**
 * Get the key of a statement by its subject, predicate and object.
 * @param quad The statement.
 * @returns The key.
 */
function tripleKey(quad: rdfjs.Quad): string {
    return [quad.subject, quad.predicate, quad.object].map(term => QuadIndex.getTermKey(term)).join(" ");
}

/**
 * Get the statements an edit adds and deletes, as the reload of a document finds them: each
 * statement once, as the graph holds it once.
 * @param before The statements before the edit.
 * @param after The statements after the edit.
 * @returns The change.
 */
function diff(before: readonly rdfjs.Quad[], after: readonly rdfjs.Quad[]) {
    const beforeQuads = new Map(before.map(quad => [tripleKey(quad), quad]));
    const afterQuads = new Map(after.map(quad => [tripleKey(quad), quad]));

    return {
        added: [...afterQuads].filter(([key]) => !beforeQuads.has(key)).map(([, quad]) => quad),
        deleted: [...beforeQuads].filter(([key]) => !afterQuads.has(key)).map(([, quad]) => quad)
    };
}

/**
 * Describe reports in short, in a stable order.
 * @param reports The reports.
 * @returns The code, the subject and the expected IRI of each.
 */
function summarize(reports: readonly IriReport[]): string[] {
    return reports.map(report => `${report.code} ${report.subject?.value ?? ""} ${report.expected ?? ""}`.trim()).sort();
}

/**
 * A document that is edited step by step, checked incrementally and, for comparison, in full.
 */
class EditedDocument {
    /**
     * The incremental checker.
     */
    readonly checker: IncrementalIriChecker;

    /**
     * The statements of the current text.
     */
    private _quads: rdfjs.Quad[];

    /**
     * Create the document.
     * @param body The statements of the first text, after the prefixes.
     */
    constructor(body: string) {
        const parsed = parseTurtle(PREFIXES + body);

        this._quads = parsed.quads;
        this.checker = new IncrementalIriChecker(SHAPES, NO_SUPER_CLASSES, parsed.quads, parsed.prefixes);
    }

    /**
     * Replace the text, and check that the incremental check gives what a full check gives.
     * @param body The statements of the new text, after the prefixes.
     * @returns The reports of the incremental check, in short.
     */
    edit(body: string): string[] {
        const parsed = parseTurtle(PREFIXES + body);
        const incremental = summarize(this.update(body));

        expect(incremental).toEqual(summarize(new IriDocumentChecker(SHAPES, NO_SUPER_CLASSES).check(parsed)));

        return incremental;
    }

    /**
     * Replace the text and check it incrementally only.
     * @param body The statements of the new text, after the prefixes.
     * @returns The reports of the incremental check.
     */
    update(body: string): IriReport[] {
        const parsed = parseTurtle(PREFIXES + body);

        this.checker.update(diff(this._quads, parsed.quads));
        this._quads = parsed.quads;

        return this.checker.check();
    }
}

describe("IncrementalIriChecker", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("checks a document in full at first", () => {
        const document = new EditedDocument(':pump a owl:Class ; rdfs:label "Pump" .');

        expect(summarize(document.checker.check())).toEqual(["iri-nonconforming https://example.org/plant#pump https://example.org/plant#Pump"]);
    });

    it("checks a resource again when its values change", () => {
        const document = new EditedDocument(':Pump a owl:Class ; rdfs:label "Pump" .');

        document.checker.check();

        expect(document.edit(':Pump a owl:Class ; rdfs:label "Main Pump" .')).toEqual(["iri-nonconforming https://example.org/plant#Pump https://example.org/plant#MainPump"]);
        expect(document.edit(':Pump a owl:Class ; rdfs:label "Pump" .')).toEqual([]);
    });

    it("evaluates the templates of the resources an edit does not touch only once", () => {
        const document = new EditedDocument(':Pump a owl:Class ; rdfs:label "Pump" .\n:Valve a owl:Class ; rdfs:label "Valve" .');

        document.checker.check();

        const check = vi.spyOn(IriShape.prototype, "check");

        document.update(':Pump a owl:Class ; rdfs:label "Pumps" .\n:Valve a owl:Class ; rdfs:label "Valve" .');

        expect(check.mock.calls.map(call => call[0].value)).toEqual(["https://example.org/plant#Pump"]);
    });

    it("checks a resource again when a resource its path passes through changes", () => {
        const before = ':PumpShape sh:targetClass :Pump ; sh:property :Pump-power .\n:Pump-power a sh:PropertyShape ; sh:path :power .';

        const document = new EditedDocument(before);

        expect(document.edit(before)).toEqual([]);
        expect(document.edit(before.replace("sh:targetClass :Pump", "sh:targetClass :Valve"))).toEqual(["iri-nonconforming https://example.org/plant#Pump-power https://example.org/plant#Valve-power"]);
    });

    it("checks a resource again when the statement that points to it changes", () => {
        const before = ':PumpShape sh:targetClass :Pump ; sh:property :Pump-power .\n:Pump-power a sh:PropertyShape ; sh:path :power .';
        const document = new EditedDocument(before);

        document.checker.check();

        expect(document.edit(before.replace(":PumpShape sh:targetClass :Pump ; sh:property :Pump-power .", ""))).toEqual(["iri-pending https://example.org/plant#Pump-power"]);
    });

    it("matches the shapes again when the types of a resource change", () => {
        const document = new EditedDocument(':pump a owl:Class ; rdfs:label "Pump" ; skos:prefLabel "pump" .');

        document.checker.check();

        expect(document.edit(':pump a skos:Concept ; rdfs:label "Pump" ; skos:prefLabel "pump" .')).toEqual([]);
        expect(document.edit(':pump rdfs:label "Pump" ; skos:prefLabel "pump" .')).toEqual([]);
        expect(document.edit(':pump a owl:Class ; rdfs:label "Pump" .')).toEqual(["iri-nonconforming https://example.org/plant#pump https://example.org/plant#Pump"]);
    });

    it("matches the shapes again when the class hierarchy changes elsewhere", () => {
        let superClasses: string[] = [];
        const parsed = parseTurtle(PREFIXES + ':pump a :Equipment ; rdfs:label "Pump" .');
        const checker = new IncrementalIriChecker(SHAPES, { getSuperClasses: () => superClasses }, parsed.quads, parsed.prefixes);

        expect(checker.check()).toEqual([]);

        superClasses = ["http://www.w3.org/2002/07/owl#Class"];

        expect(summarize(checker.check())).toEqual(["iri-nonconforming https://example.org/plant#pump https://example.org/plant#Pump"]);
    });

    it("forgets a statement the document wrote twice when an edit deletes it", () => {
        const document = new EditedDocument(':Pump a owl:Class ; rdfs:label "Pump", "Pump" .');

        expect(document.checker.check()).toEqual([]);
        expect(document.edit(':Pump a owl:Class ; rdfs:label "Water pump" .')).toEqual(["iri-nonconforming https://example.org/plant#Pump https://example.org/plant#WaterPump"]);
    });

    it("gives the reports of a full check over a series of edits", () => {
        const texts = [
            ':Pump a owl:Class ; rdfs:label "Pump" .\n:valve a owl:Class ; rdfs:label "Valve" .',
            ':Pump a owl:Class ; rdfs:label "Pump" .\n:valve a owl:Class ; rdfs:label "Valve" .\n:Pipe a owl:Class .',
            ':Pump a owl:Class ; rdfs:label "Pump", "Pumpe" .\n:Pipe a owl:Class ; rdfs:label "Pipe" .',
            ':Pump a owl:Class ; rdfs:label "Pump", "Pump" .\n:Pipe a owl:Class ; rdfs:label "Pipe", "Tube" .',
            ':Pump a owl:Class ; rdfs:label "Pump" .\n:Pipe a owl:Class ; rdfs:label "Pipe" .',
            ':PumpShape sh:targetClass :Pump ; sh:property :Pump-power .\n:Pump-power a sh:PropertyShape ; sh:path :power .\n:Pump a owl:Class ; rdfs:label "Pump" .',
            ':PumpShape sh:targetClass :Pump, :Valve ; sh:property :Pump-power .\n:Pump-power a sh:PropertyShape ; sh:path :power .',
            ''
        ];
        const document = new EditedDocument(texts[0]);

        document.checker.check();

        for (const text of [...texts, ...texts.reverse()]) {
            document.edit(text);
        }
    });
});
