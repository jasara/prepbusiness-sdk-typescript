import createClient, { type Client } from 'openapi-fetch';
import type { paths } from './schema.js';

export type { paths, components, operations } from './schema.js';

export interface PrepBusinessOptions {
    /** HTTPS instance URL including /api. */
    baseUrl: string;
    accessToken: string;
    fetch?: (request: Request) => Promise<Response>;
}

export class PrepBusinessError extends Error {
    readonly status: number;
    readonly retryAfter: string | null;

    constructor(readonly response: Response) {
        super(`PrepBusiness returned HTTP ${response.status}`);
        this.status = response.status;
        this.retryAfter = response.headers.get('retry-after');
    }
}

function accountId(id: number): number {
    if (!Number.isSafeInteger(id) || id <= 0) throw new RangeError('Expected a positive account ID');
    return id;
}

function serializeQuery(query: Record<string, unknown>): string {
    const search = new URLSearchParams();
    function append(key: string, value: unknown): void {
        if (value === null || value === undefined) return;
        if (Array.isArray(value)) {
            for (const item of value) append(key.endsWith('[]') ? key : key + '[]', item);
        } else if (typeof value === 'object') {
            for (const [field, item] of Object.entries(value)) append(`${key}[${field}]`, item);
        } else {
            search.append(key, typeof value === 'boolean' ? String(Number(value)) : String(value));
        }
    }
    for (const [key, value] of Object.entries(query)) append(key, value);
    return search.toString();
}

type Query<Path extends keyof paths> = paths[Path]['get'] extends {
    parameters: { query?: infer Parameters }
} ? Parameters : never;

async function dataOf<Data>(result: Promise<{ data?: Data }>): Promise<Data> {
    const { data } = await result;
    if (data === undefined) throw new Error('Missing PrepBusiness response body');
    return data;
}

export class PrepBusiness {
    readonly api: Client<paths>;
    readonly #options: PrepBusinessOptions;
    readonly #providerId?: number;

    constructor(options: PrepBusinessOptions, providerId?: number, merchantId?: number) {
        const url = new URL(options.baseUrl);
        if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash
            || !/^\/api\/?$/.test(url.pathname)) {
            throw new Error('Expected an HTTPS instance URL ending in /api');
        }
        if (!options.accessToken?.trim()) throw new Error('Missing PrepBusiness access token');
        this.#options = { ...options };
        this.#providerId = providerId;

        const headers = new Headers({
            Authorization: `Bearer ${options.accessToken}`,
            Accept: 'application/json',
        });
        if (providerId !== undefined) headers.set('X-Service-Provider-Id', String(accountId(providerId)));
        if (merchantId !== undefined) headers.set('X-Selected-Client-Id', String(accountId(merchantId)));

        this.api = createClient<paths>({
            baseUrl: url.href.replace(/\/$/, ''),
            headers,
            redirect: 'error',
            querySerializer: serializeQuery,
            fetch: options.fetch,
        });
        this.api.use({
            onRequest({ request }) {
                const target = new URL(request.url);
                if (target.origin !== url.origin || !target.pathname.startsWith('/api/')) {
                    throw new Error('Request outside configured PrepBusiness API');
                }
            },
            onResponse({ response }) {
                if (!response.ok) throw new PrepBusinessError(response);
            },
        });
    }

    serviceProvider(id: number): PrepBusiness {
        return new PrepBusiness(this.#options, id);
    }

    merchant(id: number): PrepBusiness {
        return new PrepBusiness(this.#options, this.#providerId, id);
    }

    readonly inventory = {
        list: (query: Query<'/inventory'> = {}) =>
            dataOf(this.api.GET('/inventory', { params: { query } })),

        pages: (query: Query<'/inventory'> = {}) => this.inventoryPages(query),
    };

    private async *inventoryPages(query: Query<'/inventory'>) {
        let page = query.page ?? 1;
        while (true) {
            const result = await this.inventory.list({ ...query, page });
            if (result.current_page !== page) throw new Error('Unexpected inventory page');
            yield result;
            if (page >= result.last_page) return;
            page++;
        }
    }

    readonly inboundShipments = {
        list: ({ notReceived, page }: { notReceived?: boolean; page?: number } = {}) =>
            dataOf(this.api.GET('/shipments/inbound', {
                params: { query: { 'filters[not_received]': notReceived ? '1' : undefined, page } },
            })),
    };

    readonly outboundShipments = {
        list: ({ notShipped, page }: { notShipped?: boolean; page?: number } = {}) =>
            dataOf(this.api.GET('/shipments/outbound', {
                params: { query: { 'filters[not_shipped]': notShipped ? '1' : undefined, page } },
            })),
    };

    readonly merchants = { list: () => dataOf(this.api.GET('/merchants')) };
    readonly warehouses = { list: () => dataOf(this.api.GET('/warehouses')) };
    readonly orders = {
        list: (query: Query<'/orders'> = {}) => dataOf(this.api.GET('/orders', { params: { query } })),
    };
}
