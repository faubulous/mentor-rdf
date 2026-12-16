import { NamedNode } from '@rdfjs/types';

/** Namespace URI of the SHX vocabulary. */
export const _SHX = 'https://w3id.org/mentor-vscode/shacl/1.0#';

export const SHX = {
	'_1_0': 'https://w3id.org/mentor-vscode/shacl/1.0',
	/** How the IRIs of the focus nodes of a node shape are made: a namespace and a template for the local part. A named IRI shape can be shared by several node shapes. */
	'IriShape': 'https://w3id.org/mentor-vscode/shacl/1.0#IriShape',
	/** Links a node shape to the IRI shape its focus nodes are named by. At most one per node shape. */
	'iri': 'https://w3id.org/mentor-vscode/shacl/1.0#iri',
	/** The language of the literals a slot reads when it names none. Defaults to "en". */
	'language': 'https://w3id.org/mentor-vscode/shacl/1.0#language',
	/** Template for the local part of the IRI: literal text with slots in braces. A slot reads values along a property path from the named resource, e.g. {rdfs:label|pascal} or {^sh:property}, or is one of {counter|6}, {uuid} and {ulid}. Transforms follow the path after '|': pascal, camel, snake, kebab, lower, upper, ascii, iri, namespace. */
	'localPart': 'https://w3id.org/mentor-vscode/shacl/1.0#localPart',
	/** The namespace of the IRI: an IRI when it is fixed, a string when it is a template. A namespace template takes the slots of a local part template except counters and identifiers, and {prefix:}, {prefix:name} and {base} of the document. Without a namespace, the document's empty prefix is used, then its base. */
	'namespace': 'https://w3id.org/mentor-vscode/shacl/1.0#namespace',
	/** The severity of a validation result about an IRI that does not follow the IRI shape. Defaults to sh:Warning. */
	'severity': 'https://w3id.org/mentor-vscode/shacl/1.0#severity',
}

/** Namespace URI of the shx vocabulary. */
export const _shx = { termType: 'NamedNode', value: 'https://w3id.org/mentor-vscode/shacl/1.0#', equals: (other: any) => other && (other.termType === 'NamedNode' || other.type === 'NamedNode') && other.value === 'https://w3id.org/mentor-vscode/shacl/1.0#' } as NamedNode;

export const shx = {
	'_1_0': { termType: 'NamedNode', value: 'https://w3id.org/mentor-vscode/shacl/1.0', equals: (other: any) => other && (other.termType === 'NamedNode' || other.type === 'NamedNode') && other.value === 'https://w3id.org/mentor-vscode/shacl/1.0' } as NamedNode,
	/** How the IRIs of the focus nodes of a node shape are made: a namespace and a template for the local part. A named IRI shape can be shared by several node shapes. */
	'IriShape': { termType: 'NamedNode', value: 'https://w3id.org/mentor-vscode/shacl/1.0#IriShape', equals: (other: any) => other && (other.termType === 'NamedNode' || other.type === 'NamedNode') && other.value === 'https://w3id.org/mentor-vscode/shacl/1.0#IriShape' } as NamedNode,
	/** Links a node shape to the IRI shape its focus nodes are named by. At most one per node shape. */
	'iri': { termType: 'NamedNode', value: 'https://w3id.org/mentor-vscode/shacl/1.0#iri', equals: (other: any) => other && (other.termType === 'NamedNode' || other.type === 'NamedNode') && other.value === 'https://w3id.org/mentor-vscode/shacl/1.0#iri' } as NamedNode,
	/** The language of the literals a slot reads when it names none. Defaults to "en". */
	'language': { termType: 'NamedNode', value: 'https://w3id.org/mentor-vscode/shacl/1.0#language', equals: (other: any) => other && (other.termType === 'NamedNode' || other.type === 'NamedNode') && other.value === 'https://w3id.org/mentor-vscode/shacl/1.0#language' } as NamedNode,
	/** Template for the local part of the IRI: literal text with slots in braces. A slot reads values along a property path from the named resource, e.g. {rdfs:label|pascal} or {^sh:property}, or is one of {counter|6}, {uuid} and {ulid}. Transforms follow the path after '|': pascal, camel, snake, kebab, lower, upper, ascii, iri, namespace. */
	'localPart': { termType: 'NamedNode', value: 'https://w3id.org/mentor-vscode/shacl/1.0#localPart', equals: (other: any) => other && (other.termType === 'NamedNode' || other.type === 'NamedNode') && other.value === 'https://w3id.org/mentor-vscode/shacl/1.0#localPart' } as NamedNode,
	/** The namespace of the IRI: an IRI when it is fixed, a string when it is a template. A namespace template takes the slots of a local part template except counters and identifiers, and {prefix:}, {prefix:name} and {base} of the document. Without a namespace, the document's empty prefix is used, then its base. */
	'namespace': { termType: 'NamedNode', value: 'https://w3id.org/mentor-vscode/shacl/1.0#namespace', equals: (other: any) => other && (other.termType === 'NamedNode' || other.type === 'NamedNode') && other.value === 'https://w3id.org/mentor-vscode/shacl/1.0#namespace' } as NamedNode,
	/** The severity of a validation result about an IRI that does not follow the IRI shape. Defaults to sh:Warning. */
	'severity': { termType: 'NamedNode', value: 'https://w3id.org/mentor-vscode/shacl/1.0#severity', equals: (other: any) => other && (other.termType === 'NamedNode' || other.type === 'NamedNode') && other.value === 'https://w3id.org/mentor-vscode/shacl/1.0#severity' } as NamedNode,
}