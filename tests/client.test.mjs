import test from 'node:test';
import assert from 'node:assert/strict';
import { PrepBusiness, PrepBusinessError } from '../dist/index.js';

const options = { baseUrl: 'https://example.org/api/', accessToken: 'test-token' };

test('concurrent accounts have isolated headers and changing provider resets the merchant', async () => {
    const client = new PrepBusiness({ ...options, fetch: async request => {
        assert.equal(request.headers.get('authorization'), 'Bearer test-token');
        assert.equal(request.headers.get('accept'), 'application/json');
        assert.equal(request.redirect, 'error');
        return Response.json({ data: [
            request.headers.get('x-service-provider-id'), request.headers.get('x-selected-client-id'),
        ] });
    } });
    const provider = client.serviceProvider(1);
    const first = provider.merchant(2);
    const clients = [client, first, provider.merchant(3), provider, first.serviceProvider(4)];
    const responses = await Promise.all(clients.map(account => account.inventory.list()));

    assert.deepEqual(responses.map(result => result.data), [
        [null, null], ['1', '2'], ['1', '3'], ['1', null], ['4', null],
    ]);
});

test('pagination keeps exact SKU filters and encodes reserved characters', async () => {
    const pages = [];
    const client = new PrepBusiness({ ...options, fetch: async request => {
        const url = new URL(request.url);
        assert.equal(url.pathname, '/api/inventory');
        assert.deepEqual(url.searchParams.getAll('merchant_skus[]'), ['a+b', 'x&y']);
        const current = Number(url.searchParams.get('page'));
        return Response.json({ current_page: current, last_page: 3, data: [] });
    } });
    for await (const page of client.inventory.pages({ merchant_skus: ['a+b', 'x&y'], page: 2 })) {
        pages.push(page.current_page);
    }
    assert.deepEqual(pages, [2, 3]);
});

test('shipment filters and typed API path parameters', async () => {
    const urls = [];
    const client = new PrepBusiness({ ...options, fetch: async request => {
        urls.push(decodeURIComponent(request.url));
        return Response.json({});
    } });
    await client.inboundShipments.list({ notReceived: true, page: 3 });
    await client.outboundShipments.list({ notShipped: true });
    await client.api.GET('/inventory/{item}', { params: { path: { item: 5 } } });
    assert.deepEqual(urls, [
        'https://example.org/api/shipments/inbound?filters[not_received]=1&page=3',
        'https://example.org/api/shipments/outbound?filters[not_shipped]=1',
        'https://example.org/api/inventory/5',
    ]);
});

test('HTTP failures retain retry timing and the original response without replaying writes', async () => {
    let calls = 0;
    const client = new PrepBusiness({ ...options, fetch: async () => {
        calls++;
        return Response.json({ message: 'slow down' }, { status: 429, headers: { 'Retry-After': '12' } });
    } });
    await assert.rejects(client.api.POST('/inventory', { body: {} }), error =>
        error instanceof PrepBusinessError && error.status === 429 && error.retryAfter === '12');
    assert.equal(calls, 1);
});

test('rejects invalid IDs, insecure origins and a cross-origin base URL override', async () => {
    const client = new PrepBusiness({ ...options, fetch: async () => assert.fail('unexpected request') });
    for (const id of [0, -1, 2.5, NaN, Infinity]) assert.throws(() => client.merchant(id), RangeError);
    assert.throws(() => new PrepBusiness({ ...options, baseUrl: 'http://example.org/api' }));
    await assert.rejects(client.api.GET('/inventory', { baseUrl: 'https://other.example/api' }), /outside/);
});
