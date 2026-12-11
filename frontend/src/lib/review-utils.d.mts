import type { ClinicalDocument, SearchResult, Finding } from '../types';
export function searchEvidence(documents: ClinicalDocument[], query: string): SearchResult[];
export function csvCell(value: unknown): string;
export function filterFindings(findings: Finding[], filter: 'all'|'unreviewed'|'resolved', query: string): Finding[];
