---
name: oracle-query
description: Run read-only queries and inspect schemas/tables on Oracle databases through the `oracle-readonly` MCP server (a REST-backed MCP, http://localhost:8003/mcp). Use this skill whenever the user needs to query Oracle, check data in a table, describe columns, list tables, verify records, or look up DB values in DEV, QC or STAG — even if they don't say "MCP" or name the environment. Always collects the target environment (default DEV) and schema before running anything.
---

# Oracle Query (oracle-readonly MCP)

The `oracle-readonly` MCP wraps a REST API over Oracle. Environment and schema are passed as **tool arguments** on each call, so choosing them wrongly means querying the wrong database. Collect them explicitly first.

## Workflow

1. **Resolve inputs** (use `ask_user`, never plain-text questions):
   - **Environment**: `DEV` (default), `QC`, `STAG`. Pre-select DEV. Skip asking only if the user already named one in the request.
   - **Schema**: always ask unless the user already gave it. There is no default; do not guess from table names.
   - Reuse values already confirmed earlier in the conversation; re-ask only if the user changes target.
2. **Discover tools**: tool names/parameters can change, so use `tool_search_tool` (pattern like `oracle`) to find the `oracle-readonly` tools and read their parameter names. Map environment and schema onto whichever parameters the tool exposes. If no tools appear, tell the user the MCP isn't loaded (check the `oracle-readonly` entry in `~/.copilot/mcp-config.json`, that the container is running on port 8003, and the auth header is valid; a bare `curl` returning 401 means the server is up) and stop — do not work around it.
3. **Explore before querying** when the table/columns are unknown: list tables, then describe the table, so queries use real column names.
4. **Run the query** read-only:
   - SELECT only. Refuse INSERT/UPDATE/DELETE/MERGE/DDL/PL-SQL even if asked; the server is read-only and these indicate the wrong tool.
   - Limit rows (`FETCH FIRST 50 ROWS ONLY`) and select needed columns, not `*`, on large tables. Avoid unfiltered scans of big tables.
   - Qualify tables with the schema (`SCHEMA.TABLE`) unless the tool takes schema as its own argument.
5. **Report**: state environment + schema used, show the SQL, then results as a compact table with a one-line takeaway. On error, show the Oracle error (e.g. ORA-00942 → wrong schema/table name or missing privilege) and suggest a fix or ask whether the schema/environment is right.

## Safety

- Never print the Authorization header or any credentials from `mcp-config.json`; read only its structure if you must inspect it.
- Treat QC/STAG data as potentially sensitive: do not paste large result dumps or PII into files, tickets or commits unless asked.
- When running against a different environment than the previous call, say so explicitly.
