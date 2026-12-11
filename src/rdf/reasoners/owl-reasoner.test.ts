import { RdfStore } from "rdf-stores";
import { OWL, RDFS } from "../../ontologies";
import { RdfDataFactory } from "../rdf-data-factory";
import { Store } from "../store";
import { createStoreFromFile, createStoreFromString, loadFile } from "../tests/helpers";
import { OwlReasoner } from "./owl-reasoner";

const { namedNode } = RdfDataFactory;

describe("OwlReasoner", () => {
    it('can load string data in Turtle format', async () => {
        const reasoner = new OwlReasoner();

        await createStoreFromString('src/rdf/tests/vocabularies/emmo.ttl', reasoner);

        expect(reasoner.errors.length).toBe(0);
    });

    it('expands a plain RDF/JS dataset that is not a Store', async () => {
        const source = await createStoreFromFile('src/rdf/tests/vocabularies/gist.ttl');
        const dataGraph = source.getGraphs()[0];
        const dataset = RdfStore.createDefault().asDataset();

        for (const quad of source) {
            dataset.add(quad);
        }

        const sizeBefore = dataset.size;

        new OwlReasoner().expand(dataset, dataGraph);

        expect(dataset.size).toBeGreaterThan(sizeBefore);
    });

    it('infers a member of a union to be a sub class of the union only where the union is a named class, or a named class is equivalent to it', async () => {
        const reasoner = new OwlReasoner();
        const store = new Store(reasoner);
        const fileUri = await loadFile(store, 'src/rdf/tests/cases/valid-anonymous-union.ttl');
        const inferenceUri = reasoner.targetUriGenerator.getGraphUri(fileUri);

        for (const member of ['Person', 'Organization']) {
            const superClasses = Array.from(store.matchAll(inferenceUri, namedNode(`file://valid-anonymous-union.ttl#${member}`), namedNode(RDFS.subClassOf), null)).map(q => q.object);

            expect(superClasses.filter(c => c.termType === 'BlankNode')).toEqual([]);
            expect(superClasses.map(c => c.value)).toEqual(expect.arrayContaining([
                'file://valid-anonymous-union.ttl#Agent',
                'file://valid-anonymous-union.ttl#Party'
            ]));
        }

        expect(reasoner.errors).toEqual([]);
    });
});
