import { RdfDataFactory } from "../rdf-data-factory";
import { CounterAllocator } from "./counter-allocator";
import { MintingResult } from "./minting-result";
import { ResourceMinter } from "./resource-minter";
import { DOCUMENT_PREFIXES, parseTurtle, PLANT_NAMESPACE, readShapes, SHAPE_PREFIXES } from "./tests/helpers";

const { namedNode } = RdfDataFactory;

const ASSET_NAMESPACE = 'https://example.org/asset/';

/**
 * Create a minter for shapes written in Turtle.
 * @param shapes The shapes, after the prefixes of the shape graphs.
 * @returns The minter.
 */
function createMinter(shapes: string): ResourceMinter {
    return new ResourceMinter(readShapes(SHAPE_PREFIXES + shapes).shapes);
}

/**
 * Describe a minting result in short: the IRI, and each value as its property's local name and
 * value, or the kind of failure.
 * @param result The result.
 * @returns The IRI or its failure kind, followed by the values.
 */
function summarize(result: MintingResult): string[] {
    const local = (iri: string) => iri.replace(PLANT_NAMESPACE, ':').replace('http://www.w3.org/2004/02/skos/core#', 'skos:').replace('http://www.w3.org/2000/01/rdf-schema#', 'rdfs:');
    const iri = result.iri === undefined ? '-' : result.iri.kind === 'iri' ? local(result.iri.iri) : result.iri.kind;
    const values = result.values.map(({ shape, result: value }) => `${local(shape.path)} ${value.kind === 'value' ? value.value.value : value.kind}`);

    return [iri, ...values];
}

/**
 * Mint the resource `:New` of a document.
 * @param minter The minter.
 * @param body The statements of the document, after its prefixes.
 * @param allocator The allocator of counter numbers; by default over the document.
 * @returns The result.
 */
function mint(minter: ResourceMinter, body: string, allocator?: CounterAllocator): MintingResult {
    const document = parseTurtle(DOCUMENT_PREFIXES + body);

    return minter.mint(namedNode(`${PLANT_NAMESPACE}New`), document, allocator);
}

describe("ResourceMinter", () => {
    it('makes a value first when the IRI reads it', () => {
        const minter = createMinter(`
:AssetShape a sh:NodeShape ; sh:targetClass <${PLANT_NAMESPACE}Asset> ;
    mint:iri [ mint:namespace <${ASSET_NAMESPACE}> ; mint:localPart "a-{skos:notation}" ] ;
    sh:property [ sh:path skos:notation ; mint:value [ mint:lexicalForm "{uuid}" ] ] .
`);
        const result = mint(minter, ':New a :Asset .');
        const value = result.values[0].result;

        expect(value.kind).toBe('value');
        expect(result.iri).toEqual({ kind: 'iri', iri: `${ASSET_NAMESPACE}a-${value.kind === 'value' ? value.value.value : ''}` });
    });

    it('makes a value that reads the resource itself after the IRI', () => {
        const minter = createMinter(`
:TermShape a sh:NodeShape ; sh:targetClass <${PLANT_NAMESPACE}Term> ;
    mint:iri [ mint:localPart "T{counter|7}" ] ;
    sh:property [ sh:path skos:notation ; mint:value [ mint:lexicalForm "PLANT:{$this|digits}" ] ] .
`);

        expect(summarize(mint(minter, ':T0000041 a :Term .\n:New a :Term .'))).toEqual([':T0000042', 'skos:notation PLANT:0000042']);
    });

    it('makes values in the order they read each other, whatever the order of the shapes', () => {
        const minter = createMinter(`
:TermShape a sh:NodeShape ; sh:targetClass <${PLANT_NAMESPACE}Term> ;
    mint:iri [ mint:localPart "{rdfs:comment}" ] ;
    sh:property [ sh:path rdfs:comment ; mint:value [ mint:lexicalForm "{skos:notation}-{rdfs:label|kebab}" ] ] ;
    sh:property [ sh:path skos:notation ; mint:value [ mint:lexicalForm "N{counter|2}" ] ] .
`);

        expect(summarize(mint(minter, ':New a :Term ; rdfs:label "Main Pump" .'))).toEqual([':N01-main-pump', 'skos:notation N01', 'rdfs:comment N01-main-pump']);
    });

    it('keeps the values a resource has and reads them as they are', () => {
        const minter = createMinter(`
:AssetShape a sh:NodeShape ; sh:targetClass <${PLANT_NAMESPACE}Asset> ;
    mint:iri [ mint:namespace <${ASSET_NAMESPACE}> ; mint:localPart "a-{skos:notation}" ] ;
    sh:property [ sh:path skos:notation ; mint:value [ mint:lexicalForm "{uuid}" ] ] .
`);

        expect(summarize(mint(minter, ':New a :Asset ; skos:notation "given" .'))).toEqual([`${ASSET_NAMESPACE}a-given`]);
    });

    it('makes no value that reads the resource itself while its IRI cannot be made', () => {
        const minter = createMinter(`
:TermShape a sh:NodeShape ; sh:targetClass <${PLANT_NAMESPACE}Term> ;
    mint:iri [ mint:localPart "{rdfs:label|pascal}" ] ;
    sh:property [ sh:path skos:notation ; mint:value [ mint:lexicalForm "{$this|iri}" ] ] ;
    sh:property [ sh:path rdfs:comment ; mint:value [ mint:lexicalForm "a term" ] ] .
`);

        expect(summarize(mint(minter, ':New a :Term .'))).toEqual(['pending', 'rdfs:comment a term', 'skos:notation pending']);
    });

    it('reads the IRI the resource has when no IRI shape names it', () => {
        const minter = createMinter(`
:TermShape a sh:NodeShape ; sh:targetClass <${PLANT_NAMESPACE}Term> ;
    sh:property [ sh:path skos:notation ; mint:value [ mint:lexicalForm "{$this}" ] ] .
`);

        expect(summarize(mint(minter, ':New a :Term .'))).toEqual(['-', 'skos:notation New']);
    });

    it('gives resources minted with one allocator numbers of their own', () => {
        const minter = createMinter(`
:TermShape a sh:NodeShape ; sh:targetClass <${PLANT_NAMESPACE}Term> ;
    mint:iri [ mint:localPart "T{counter|3}" ] ;
    sh:property [ sh:path skos:notation ; mint:value [ mint:lexicalForm "{counter|2}" ] ] .
`);
        const document = parseTurtle(`${DOCUMENT_PREFIXES}:T007 a :Term ; skos:notation "07" .\n:New1 a :Term .\n:New2 a :Term .`);
        const allocator = new CounterAllocator([document.graph]);
        const results = ['New1', 'New2'].map(name => minter.mint(namedNode(PLANT_NAMESPACE + name), document, allocator));

        expect(results.map(summarize)).toEqual([[':T008', 'skos:notation 08'], [':T009', 'skos:notation 09']]);
    });

    it('makes nothing for a resource no shape applies to, and does not change the document', () => {
        const minter = createMinter(`
:TermShape a sh:NodeShape ; sh:targetClass <${PLANT_NAMESPACE}Term> ;
    mint:iri [ mint:localPart "{rdfs:label|pascal}" ] .
`);
        const document = parseTurtle(`${DOCUMENT_PREFIXES}:New a :Term ; rdfs:label "pump" .\n:Other a :Thing .`);

        expect(summarize(minter.mint(namedNode(`${PLANT_NAMESPACE}Other`), document))).toEqual(['-']);
        expect(summarize(minter.mint(namedNode(`${PLANT_NAMESPACE}New`), document))).toEqual([':Pump']);
        expect(document.graph.hasSubject(namedNode(`${PLANT_NAMESPACE}Pump`))).toBe(false);
    });
});
