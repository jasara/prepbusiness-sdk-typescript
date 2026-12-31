# PrepBusiness TypeScript SDK

Typed access to the [PrepBusiness warehouse and fulfilment API](https://docs.prepbusiness.com) from Node.js 22+.

```sh
npm install @prepbusiness/sdk
```

## Check stock for a merchant

Use your instance's HTTPS API URL. Supply a server-side API token or a current OAuth access token. Keep it out of browser code, source control and prompts.

```ts
import { PrepBusiness } from '@prepbusiness/sdk';

const accessToken = process.env.PREPBUSINESS_TOKEN;
if (!accessToken) throw new Error('Missing PREPBUSINESS_TOKEN');

const client = new PrepBusiness({
    baseUrl: 'https://portal.yourcompany.com/api',
    accessToken,
});
const provider = client.serviceProvider(123);
const merchant = provider.merchant(405);
const inventory = await merchant.inventory.list({ merchant_skus: ['WIDGET-001'] });
const inbound = await merchant.inboundShipments.list({ notReceived: true });
const outbound = await merchant.outboundShipments.list({ notShipped: true });
```

Use the numeric IDs of accounts your credential can access. Each selection returns a new client. Selecting another provider clears the merchant. Account selection sets the request headers and the API checks access. For OAuth, the caller manages consent and refresh. Construct a new client when the token changes.

## Pagination and other operations

```ts
for await (const page of merchant.inventory.pages({ per_page: 20 })) {
    for (const item of page.data) {
        process.stdout.write(`${item.merchant_sku} ${item.available_quantity}\n`);
    }
}

const { data } = await provider.api.GET('/warehouses');
```

Use `client.api` for the full generated API, including path, query and body types. This uses [openapi-fetch](https://openapi-ts.dev/openapi-fetch/) and returns the response alongside parsed data. The list helpers return the parsed body directly. The package exports `paths`, `operations` and `components` types.

Non-success responses throw `PrepBusinessError`. Inspect `status`, `response` and `retryAfter` (the original header value). Requests are never automatically retried. Respect the retry interval on HTTP 429. Resolve uncertain writes before trying again to avoid duplicate shipments.

## OpenAPI for code generators

The package exports the public OpenAPI document used to generate its types. Pin the SDK version to keep code generation reproducible. Loading the client alone never loads this JSON.

```js
import specification from '@prepbusiness/sdk/openapi.json' with { type: 'json' };
```

## Development

After a successful documentation deployment, the [refresh workflow](.github/workflows/refresh.yml) downloads [the public OpenAPI bundle](https://docs.prepbusiness.com/openapi.json) and checks its SHA-256 against the deployed file. It saves the public document as `openapi.json`, regenerates `src/schema.ts` and runs the SDK tests. The `automation/refresh-api` review branch includes changes to either file, including metadata that leaves TypeScript types unchanged. The workflow also runs weekly and on demand. Publishing to npm still requires a reviewed release.

Run `npm ci` and `npm test`. The generated schema is committed, so normal builds do not need network access after installation. Use `npm run generate` to refresh it from the public documentation or `npm run generate -- /path/to/openapi-bundled.json` to test a local bundle. Review the schema diff and test before releasing a new version. Run `npm pack` to exercise the package before publication.
