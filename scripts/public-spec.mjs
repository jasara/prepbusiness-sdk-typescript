import { createHash } from 'node:crypto';

export async function downloadPublicSpec(expectedDigest, request = fetch) {
    const url = new URL('https://docs.prepbusiness.com/openapi.json');
    if (expectedDigest) {
        if (!/^[a-f0-9]{64}$/.test(expectedDigest)) throw new Error('Invalid OpenAPI SHA-256');
        // The docs site caches openapi.json for an hour. Key the request by deployment.
        url.searchParams.set('sha256', expectedDigest);
    }

    const response = await request(url, { redirect: 'error', signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`OpenAPI download failed (${response.status})`);

    const bytes = Buffer.from(await response.arrayBuffer());
    if (expectedDigest && createHash('sha256').update(bytes).digest('hex') !== expectedDigest) {
        throw new Error('Public OpenAPI download does not match the deployed bundle');
    }
    return bytes.toString('utf8');
}
