# mRNA Folding

Single-page Vue interface for submitting linear and circular mRNA folding requests and viewing the CDS and dot-bracket structure.

## Run locally

```sh
pnpm install
pnpm dev
```

To run the folding form against Mockoon, override `VITE_API_URL` as described below.

## Test input

Select **Circular** and enter `MGAS` as the protein sequence. Paste these two lines into the IRES input.

```text
GGGAAACCC
(((...)))
```

Upload [codon-usage.csv](examples/codon-usage.csv) or click **Use example CSV**. Set λ to `1` and κ to `0`. To test **Linear**, switch the topology and submit again. The request sends `k: 0` and empty strings for both IRES fields.

## Connect a folding API

The production build reads `VITE_API_URL=https://140.114.85.167` from `.env.production`. The client appends `/fold`. To use a different API during local development, set `VITE_API_URL` in `.env.development.local` and restart Vite.

Set `FRONTEND_ORIGIN=https://beck049.github.io` in the deployed Go backend's environment and restart the service. The backend uses this value to return `Access-Control-Allow-Origin: https://beck049.github.io` for matching `/fold` requests, including the `OPTIONS` preflight.

For a Mockoon server with a `POST /api/fold` route on port 3001, set `VITE_API_URL=http://localhost:3001/api` in `.env.development.local`. In Mockoon's logs, inspect the body of the latest `POST /api/fold` entry after submitting the form. Browsers may also send a CORS preflight `OPTIONS` request, which has no form body.

The frontend sends a JSON POST request with the following fields.

| Field | Value |
| --- | --- |
| `type` | `Linear` or `Circular` |
| `p_seq` | Protein sequence, 1–3,000 uppercase English letters |
| `i_seq` | RNA sequence from line 1 of the IRES input. Linear mode sends an empty string. |
| `i_struct` | Dot-bracket structure from line 2 of the IRES input. In circular mode the two fields must have equal lengths, with a combined maximum of 1,200 characters. Linear mode sends an empty string. |
| `cai` | CSV string starting with `#,,`, followed by one `codon,amino acid,frequency` row for each of the 64 codons. Use `*` for a stop codon and a frequency between 0 and 1. DNA codons are converted to RNA notation. |
| `l` | Numeric coefficient λ |
| `k` | Numeric CT coefficient κ in Circular mode. Linear mode sends `0`. |

The response should contain string fields `CDS` and `Struct`. The aliases `cds` and `struct` are also accepted. The local Forna viewer renders an interactive RNA secondary structure diagram from these fields. When their lengths differ, the viewer uses `N` as the base label at every position. The viewer bundles the supplied `fornac.js` with D3 3.5.17 and jQuery 3.7.1.

For a circular run, the API returns a response like this.

```json
{
  "CDS": "AUCGAAUCGGG",
  "Struct": "..((...))..",
  "MFE": -2321,
  "CAI": 0.8232,
  "CT": 44
}
```

The frontend displays `CT` as **Cross-Talk Count** for circular results. A linear response can omit `CT`. Metrics also accept numeric strings, and a missing value displays as `—`.

```sh
pnpm build
pnpm exec eslint .
```
