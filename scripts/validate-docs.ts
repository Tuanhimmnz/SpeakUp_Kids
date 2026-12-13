import { readFile, readdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { dirname, join, resolve } from 'node:path';

const manifest = JSON.parse(await readFile('docs/source/source-manifest.json', 'utf8')) as { source: string; sha256: string; tables: number; media: string[] };
assert.equal(createHash('sha256').update(await readFile(manifest.source)).digest('hex'), manifest.sha256);
assert.equal(manifest.tables, 17);
assert.equal(manifest.media.length, 5);
const proposal = await readFile('docs/proposal/SpeakUp_Kids_Proposal_v2.md', 'utf8');
const backlog = await readFile('docs/plan/backlog.md', 'utf8');
const ids = new Set([...backlog.matchAll(/\| (G[0-9]-\d\d) \|/g)].map(match => match[1]));
assert.equal(ids.size, 46);
for (let index = 1; index <= 15; index++) assert.ok(proposal.includes('R-' + String(index).padStart(2, '0')));
const hasLocalScratchIssues = await stat('.scratch/speakup/issues').then(entry => entry.isDirectory(), () => false);
if (hasLocalScratchIssues) {
  for (const id of ids) {
    const file = '.scratch/speakup/issues/' + id + '.md';
    assert.ok((await stat(file)).isFile());
    const row = backlog.split('\n').find(line => line.startsWith('| ' + id + ' |'))!;
    const status = row.split('|').map(cell => cell.trim())[8];
    const ticket = await readFile(file, 'utf8');
    if (ticket.includes('Trạng thái đối chiếu backlog:')) assert.ok(ticket.includes('Trạng thái đối chiếu backlog: ' + status + '.'), id + ' checkpoint status drift');
  }
}
for (let index = 0; index <= 9; index++) assert.ok((await stat('docs/plan/phases/G' + index + '.md')).isFile());
const design = await readFile('docs/architecture/system-design.md', 'utf8');
assert.ok((design.match(/sequenceDiagram/g) ?? []).length >= 5);
assert.equal(design.includes(String.fromCharCode(0)), false);
for (const file of ['README.md', 'docs/project-status.md', 'docs/handoff.md', 'docs/reviews/G1-implementation-review.md', 'docs/evidence/verification.json']) assert.ok((await stat(file)).isFile(), file);
const traceability = await readFile('docs/quality/traceability.md', 'utf8');
for (let index = 1; index <= 15; index++) assert.ok(traceability.includes('R-' + String(index).padStart(2, '0')));
const openapi = JSON.parse(await readFile('docs/contracts/generated/openapi.json', 'utf8')) as { paths: Record<string, Record<string, unknown>> };
const demoEndpoints = Object.keys(openapi.paths).filter(pathKey => /demo|sandbox/i.test(pathKey));
assert.equal(demoEndpoints.length, 0, `Unexpected demo/sandbox OpenAPI paths: ${demoEndpoints.join(', ')}`);
const openapiOperationCount = Object.values(openapi.paths).reduce((total, methods) => total + Object.keys(methods).filter(method => ['get', 'post', 'put', 'delete'].includes(method)).length, 0);
assert.equal(openapiOperationCount, 98);
const integrationDoc = await readFile('docs/contracts/integration.md', 'utf8');
for (const line of integrationDoc.split('\n')) {
  if (line.includes('chưa route/OpenAPI') || line.includes('đã gỡ bỏ khỏi OpenAPI')) continue;
  for (const match of line.matchAll(/\b(GET|POST|PUT|DELETE)\s+\/v1(\/[a-zA-Z0-9_./{}:-]+)/g)) {
    const method = match[1].toLowerCase();
    const rawSubPath = match[2].replace(/:([a-zA-Z0-9_]+)/g, '{$1}');
    if (rawSubPath === '/transcriptions') continue; // Internal Python speech service contract
    assert.ok(Object.hasOwn(openapi.paths, rawSubPath), `integration.md cites undocumented OpenAPI path /v1${rawSubPath}`);
    assert.ok(Object.hasOwn(openapi.paths[rawSubPath], method), `integration.md cites undocumented method ${match[1]} on /v1${rawSubPath}`);
  }
}
async function markdownFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    const file = join(directory, entry.name);
    const normalized = file.replace(/\\/g, '/');
    if (normalized === 'docs/agents' || normalized === 'docs/skills-manifest.md') continue;
    if (entry.isDirectory()) results.push(...await markdownFiles(file));
    else if (entry.name.endsWith('.md')) results.push(file);
  }
  return results;
}
let links = 0;
for (const file of ['README.md', 'GLOSSARY.md', ...await markdownFiles('docs')]) {
  const content = await readFile(file, 'utf8');
  for (const match of content.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
    const target = match[1].split('#')[0];
    if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
    assert.ok((await stat(resolve(dirname(file), decodeURIComponent(target)))).isFile(), file + ' -> ' + target);
    links++;
  }
}
console.log('Verified unchanged source hash, 17 tables/5 images, 15 requirements, 46 tickets/statuses, 10 phases, 5 sequences, ' + Object.values(openapi.paths).reduce((total, methods) => total + Object.keys(methods).filter(method => ['get', 'post', 'put', 'delete'].includes(method)).length, 0) + ' OpenAPI operations and ' + links + ' local links. Structural validation only, not clinical/native/Docker acceptance.');
