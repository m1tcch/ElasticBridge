# ElasticBridge

A lightweight webapp for querying Elasticsearch / Elastic SIEM instances.
Enter a base URL and API key, browse indices, build queries visually, and inspect results as JSON or table - all from your browser.

## Prerequisites

- **Node.js** 18 or later (uses `node --watch` for dev mode, available since Node 18.11)
- **npm** (ships with Node.js)
- An **Elasticsearch** instance with API key authentication enabled

## Dependencies

ElasticBridge has a single runtime dependency:

| Package | Version | Purpose |
|---------|---------|---------|
| [express](https://expressjs.com/) | ^5.3.0 | HTTP server and reverse proxy to Elasticsearch |

The frontend is vanilla HTML/CSS/JS with zero dependencies - no React, no build tools, no bundler.

All dependencies are listed in `package.json` and installed via `npm install`.

## Setup

```bash
git clone <repo-url> && cd elastic_api
npm install
```

That's it - `npm install` pulls Express and you're ready to go.

## Launch

**Production mode:**

```bash
npm start
```

**Development mode** (auto-restarts on file changes):

```bash
npm run dev
```

**Custom port:**

```bash
PORT=8080 npm start
```

The app starts at `http://localhost:3000` by default (or whatever port you set).

## Generating an Elasticsearch API Key

You need an API key from your Elasticsearch instance.
There are two ways to create one:

### Option A - Kibana UI

1. Open Kibana and go to **Stack Management > API keys**.
2. Click **Create API key**.
3. Give it a name (e.g. `bridge-read`) and set the role descriptors / privileges you need.
4. Copy the **Base64-encoded** key that Kibana shows you - this is what you paste into the app.

### Option B - Elasticsearch API

```bash
curl -X POST "https://your-elastic-host:9243/_security/api_key" \
  -H "Content-Type: application/json" \
  -u "elastic:YOUR_PASSWORD" \
  -d '{
    "name": "bridge-read",
    "role_descriptors": {
      "read_all": {
        "indices": [
          {
            "names": ["*"],
            "privileges": ["read", "view_index_metadata"]
          }
        ]
      }
    }
  }'
```

The response includes an `encoded` field - that is your API key.

### Minimum privileges

For read-only exploration, the key needs:

- `read` and `view_index_metadata` on the indices you want to query
- Cluster privilege `monitor` if you want to use the Cluster Health template

## Connecting in the App

1. Open `http://localhost:3000` in your browser.
2. Click the **Connection** button in the top-right corner.
3. Enter your **Base URL** - the root URL of your Elasticsearch instance, e.g. `https://my-deployment.es.us-east-1.aws.elastic.cloud:9243`.
4. Enter your **API Key** - the base64-encoded key from the step above.
5. Click **Connect & Load Indices**.

A green dot next to "Connection" means you're connected.
Your credentials are saved to `localStorage` so you don't have to re-enter them on reload.

## Usage

### Browsing indices

The left sidebar shows all indices, aliases, and data streams.
Use the type filter buttons at the top to show only a specific type:

- **All** - show everything
- **IDX** - indices only
- **DS** - data streams only
- **ALI** - aliases only

Type in the filter box below to narrow further by name.
Click an index to set it as the query target.
Double-click an index to open its full field schema.

### Running queries

1. Select an HTTP method (GET, POST, PUT, DELETE).
2. Enter the path - e.g. `my-index/_search` or `_cluster/health`.
3. Type a JSON body in the Body tab (for POST/PUT).
4. Click **Execute** or press **Ctrl+Enter**.

### Query converter (KQL / Splunk)

Switch to the **Convert** tab to translate queries from other syntaxes into Elasticsearch DSL.

**KQL (Kibana Query Language):**

- `host.name: web-01` - match query
- `host.name: "exact phrase"` - match_phrase
- `status > 400` - range query
- `event.action: login AND source.ip: 10.*` - bool must
- `NOT user.name: admin` - bool must_not
- `field: *` - exists query

**Splunk SPL:**

- `index=myindex sourcetype=syslog` - term filters (index sets target)
- `source.ip=10.0.0.1 OR source.ip=10.0.0.2` - bool should
- `status!=200` - must_not
- `bytes>1000` - range query
- `| head 50` - sets query size
- `| sort -@timestamp` - sort descending
- `| table user, host, message` - _source field selection
- `| stats count by user.name` - terms aggregation

Type or paste your query, select the source syntax, and click **Convert to Elasticsearch DSL** (or Ctrl+Enter).
Then click **Copy to Body** to move it to the editor for execution.

### Query builder

After selecting an index, switch to the **Query Builder** tab:

1. Pick a field from the dropdown (populated from the index mapping).
2. Choose a condition - match, term, range, exists, wildcard, or prefix.
3. Enter a value and click **+ Add**.
4. Add more clauses as needed.
5. Choose how to combine them (must / should / must_not / filter) and set a result size.
6. Click **Build & Copy to Body** to generate the JSON and switch to the Body tab for execution.

### Templates

The **Templates** tab has prebuilt queries for common tasks:

- Match All, Recent Events, Count Documents
- Field Stats, Top Values, Date Histogram
- Search by IP, SIEM Alerts
- Cluster Health, Index Settings, Resolve All Indices, Multi-field Search

Click a template to load it into the editor.
If you have an index selected, the template path is prefixed with that index.

### Working with results

Toggle between **JSON** and **Table** view using the buttons in the results toolbar.

**JSON view:**

- Collapsible, syntax-highlighted tree with color-coded types.
- **Wrap** toggle enables line wrapping for wide values.
- **Collapse** toggle collapses nested objects by default (useful for large responses).

**Table view:**

- Flattens `hits.hits[]._source` documents into a sortable table.
- Click any column header to sort ascending/descending.
- Click any cell to expand its full content.
- Aggregation results render as rows too (buckets become rows with key + doc_count columns).
- Priority columns (`@timestamp`, `_id`, `_index`, `_score`) appear first.

**Both views:**

- **Copy** copies the raw JSON to your clipboard.
- **Download** saves the result as a timestamped `.json` file.

### History

Click **History** in the toolbar to see your last 100 queries.
Each entry shows the method, path, status code, and response time.
Click an entry to reload it into the editor.
History is persisted in `localStorage`.

## Architecture

```
elastic_api/
  server.js          Express proxy - forwards requests to Elasticsearch
  public/
    index.html       Single-page app shell
    style.css        Dark theme styles
    app.js           Client-side logic (vanilla JS, no dependencies)
  package.json
```

The Express server does two things:

1. Serves the static frontend files.
2. Proxies all requests under `/proxy/` to the target Elasticsearch instance, attaching the API key as an `Authorization` header.

This avoids CORS issues and keeps the API key out of direct browser-to-Elasticsearch traffic.
Self-signed TLS certificates are accepted (`rejectUnauthorized: false`) since lab and dev environments commonly use them.

## Security Notes

- Credentials are stored in your browser's `localStorage` - they never leave the machine except when sent to your Elasticsearch instance through the proxy.
- The proxy runs on `localhost` only - it is not exposed to the network by default.
- For production use, consider adding authentication to the proxy itself or binding to a specific interface.
- Do not commit your API key to version control.
