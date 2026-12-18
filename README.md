# BankRelay Sandbox MCP Server
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-bankrelay-bankrelay-mcp-sandbox-3cf83fd4/badge.svg)](https://www.tensorblock.co/mcp/servers/github-bankrelay-bankrelay-mcp-sandbox-3cf83fd4)


[![BankRelay Sandbox MCP Server on Glama](https://glama.ai/mcp/servers/bankrelay/bankrelay-mcp-sandbox/badges/score.svg)](https://glama.ai/mcp/servers/bankrelay/bankrelay-mcp-sandbox)

A clean, zero-dependency, **strictly read-only** [Model Context Protocol (MCP)](https://modelcontextprotocol.io) sandbox server for EEA & Polish business banking — built by **[BankRelay](https://bankrelay.io)** (listed on [Glama MCP Directory](https://glama.ai/mcp/servers/bankrelay/bankrelay-mcp-sandbox)).

Test AI finance workflows (account overview, multi-currency balances, PII-minimized transaction inspection, booked-only proforma/invoice reconciliation, and 30-day cashflow & recurring charge analysis) directly inside **Claude Desktop**, **Cursor**, or any MCP-compatible client using realistic synthetic fixtures for **mBank**, **PKO Bank Polski**, **ING**, **Revolut**, and **Wise** — no API keys or bank credentials required.

> **Want live EEA & Polish bank connections (PSD2 AIS)?** Join the early-access waitlist at **[https://bankrelay.io](https://bankrelay.io)**.

---

## Quick Start (1-Click MCP Config)

### Claude Desktop

Add this to your `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "bankrelay-sandbox": {
      "command": "npx",
      "args": ["-y", "@bankrelay/sandbox-mcp"]
    }
  }
}
```

### Cursor

Add this to `.cursor/mcp.json` (project) or `~/.cursor/mcp.json` (global):

```json
{
  "mcpServers": {
    "bankrelay-sandbox": {
      "command": "npx",
      "args": ["-y", "@bankrelay/sandbox-mcp"]
    }
  }
}
```

### Run Locally from Source (Zero Dependencies)

Requires Node.js `>=18`. No `npm install` needed:

```json
{
  "mcpServers": {
    "bankrelay-sandbox": {
      "command": "node",
      "args": ["/absolute/path/to/bankrelay-mcp-sandbox/src/server.mjs"]
    }
  }
}
```

---

## Read-Only Tools (5)

Every tool is annotated with `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, and `openWorldHint: false`.

| Tool | Description | Key Parameters |
| --- | --- | --- |
| `bank_list_accounts` | Lists connected synthetic EEA/Polish business accounts (`mBank`, `PKO Bank Polski`, `ING`, `Revolut`, `Wise`). | `institution?`, `currency?` |
| `bank_get_balances` | Returns booked, available, and pending-delta balances plus per-currency totals. | `account_id?`, `currency?` |
| `bank_list_transactions` | Lists transactions with optional booked-only filtering and PII-minimized redaction. | `account_id?`, `booked_only?`, `pii_minimized?`, `direction?`, `limit?` |
| `bank_match_proforma` | Reconciles a proforma/invoice by exact amount, currency, and reference against **booked** incoming transfers only. | `amount`, `currency`, `reference`, `account_id?` |
| `bank_cashflow_summary` | Computes 30-day inflows, outflows, and net cashflow by currency, plus automatic recurring charge detection. | `days?`, `account_id?`, `currency?`, `include_pending?` |

---

## Security & Compliance Guarantees

1. **Strictly Read-Only AIS (Account Information Service)**
   - Zero payment initiation (PIS), zero transfers, zero write mutations.
   - Designed so finance teams and SMB founders can safely give AI assistants visibility into cashflow and invoice settlement without ever granting money-movement permissions.
2. **Optional PII-Minimized Mode (`pii_minimized: true`)**
   - When enabled on `bank_list_transactions`, counterparty names are pseudonymized into deterministic tokens (`COUNTERPARTY_<HASH>`), IBANs are masked to country code + last 4 digits (`PL****1234`), and emails/phone numbers/free-text personal data are stripped from remittance descriptions while preserving invoice references, amounts, currencies, and booking dates.
3. **Booked-Only Invoice & Proforma Matching Guard**
   - `bank_match_proforma` strictly reconciles against `BOOKED` incoming (`CREDIT`) transactions using exact amount, currency, and reference matching.
   - Pending/unsettled transfers are **never** marked reconciled; if a matching transfer is still `PENDING`, the tool returns `matched: false` (`UNMATCHED_PENDING_ONLY`) with an explicit guard note.

---

## Synthetic Sandbox Fixtures

The sandbox includes deterministic synthetic data across 5 EEA/Polish business accounts:

- **mBank** (`acc_mbank_pln`, `PLN`) — Operating account with booked & pending proforma payments, office rent, and accounting retainer
- **PKO Bank Polski** (`acc_pko_pln`, `PLN`) — VAT & tax reserve account
- **ING** (`acc_ing_eur`, `EUR`) — EU SEPA receivables account
- **Revolut** (`acc_revolut_usd`, `USD`) — Cloud & SaaS spend account (AWS, Google Workspace, Slack, pending card auth)
- **Wise** (`acc_wise_eur`, `EUR`) — Multi-currency treasury & contractor retainers

---

## Testing

Run the automated stdio JSON-RPC 2.0 test suite:

```bash
node test/server.test.mjs
```

---

## Live Bank Access Waitlist

Ready to connect real EEA & Polish business bank accounts to Claude, Cursor, or your internal finance agents with read-only AIS access?

👉 **Join the BankRelay waitlist:** [https://bankrelay.io](https://bankrelay.io)

## License

[MIT](./LICENSE) © 2026 BankRelay
