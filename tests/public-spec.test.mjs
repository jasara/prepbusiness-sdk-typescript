import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { downloadPublicSpec } from '../scripts/public-spec.mjs';

const bundle = '{"openapi":"3.1.0"}\n';
const digest = createHash('sha256').update(bundle).digest('hex');

test('a deployment refresh fetches the exact bundle from public docs', async () => {
    const document = await downloadPublicSpec(digest, async (url, options) => {
        assert.equal(url.href, 'https://docs.prepbusiness.com/openapi.json?sha256=' + digest);
        assert.equal(options.redirect, 'error');
        return new Response(bundle);
    });

    assert.equal(document, bundle);
});

test('a malformed checksum or stale bundle cannot replace the generated types', async () => {
    await assert.rejects(downloadPublicSpec('https://example.org', () => assert.fail('unexpected request')), /Invalid OpenAPI/);
    await assert.rejects(downloadPublicSpec(digest, async () => new Response('{}')), /does not match/);
});

test('manual and scheduled refreshes still fetch the current public bundle', async () => {
    const document = await downloadPublicSpec('', async url => {
        assert.equal(url.href, 'https://docs.prepbusiness.com/openapi.json');
        return new Response(bundle);
    });

    assert.equal(document, bundle);
});

test('consumers can read the bundled public document without importing SDK internals', async () => {
    const { default: specification } = await import('@prepbusiness/sdk/openapi.json', { with: { type: 'json' } });
    assert.equal(specification.paths['/inventory'].get['x-public'], true);
    for (const item of Object.values(specification.paths)) {
        for (const verb of ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace']) {
            if (item[verb]) assert.equal(item[verb]['x-public'], true);
        }
    }
});
