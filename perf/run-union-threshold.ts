import { UnionThresholdBenchmark } from './union-threshold-benchmark';
import { WorkspaceCorpus } from './workspace-corpus';

/**
 * The vocabularies the synthetic workspace is made of.
 */
const VOCABULARIES = ['unesco', 'emmo', 'schema', 'lob', 'gist', 'cidoc-crm', 'dcat', 'bfo', 'prov-o', 'org']
    .map(name => `src/rdf/tests/vocabularies/${name}.ttl`);

const corpus = WorkspaceCorpus.load(VOCABULARIES, Number(process.env.PERF_GRAPHS ?? 400));

console.log(JSON.stringify(new UnionThresholdBenchmark(corpus, Number(process.env.PERF_REPETITIONS ?? 5)).run()));
