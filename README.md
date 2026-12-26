# BankRelay Sandbox MCP Server

[![BankRelay Sandbox MCP Server on Glama](https://glama.ai/mcp/servers/bankrelay/bankrelay-mcp-sandbox/badges/score.svg)](https://glama.ai/mcp/servers/bankrelay/bankrelay-mcp-sandbox)

A clean, zero-dependency, **strictly read-only** [Model Context Protocol (MCP)](https://modelcontextprotocol.io) sandbox server with made-up EEA & Polish business banking data — built by **[BankRelay](https://bankrelay.io)** (listed on [Glama MCP Directory](https://glama.ai/mcp/servers/bankrelay/bankrelay-mcp-sandbox)).

Test AI finance workflows (account overview, multi-currency balances, PII-minimized transaction inspection, booked-only proforma/invoice reconciliation, and 30-day cashflow & recurring charge analysis) directly inside **Claude Desktop**, **Cursor**, or any MCP-compatible client using realistic synthetic fixtures for **mBank**, **PKO Bank Polski**, **ING**, **Revolut**, and **Wise** — no API keys or bank credentials required.

> **This is a test version. It works only with made-up data, and no real bank can be connected today.** The bank names only label made-up accounts. They do not mean any partnership with, or approval by, these banks.
>
> Live, read-only bank access is planned. It would run through a licensed partner and only with the user's consent. No partner agreement is signed yet. BankRelay is not licensed or registered as an account information service provider.
>
> **Interested in live access when it is ready?** Join the waitlist at **[https://bankrelay.io](https://bankrelay.io)**.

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

## How the Sandbox Handles Data

1. **Strictly Read-Only, Made-Up Data**
   - The server runs locally and reads only the made-up data in this repository. It has no payment function, cannot make transfers, and cannot change any data.
   - Finance teams and SMB founders can use it to test how an AI assistant works with cashflow and invoice data, without using a real bank account.
2. **Optional PII-Minimized Mode (`pii_minimized: true`)**
   - When enabled on `bank_list_transactions`, counterparty names are pseudonymized into deterministic tokens (`COUNTERPARTY_<HASH>`), IBANs are masked to country code + last 4 digits (`PL****1234`), and emails/phone numbers/free-text personal data are stripped from remittance descriptions while preserving invoice references, amounts, currencies, and booking dates.
3. **Booked-Only Invoice & Proforma Matching Guard**
   - `bank_match_proforma` strictly reconciles against `BOOKED` incoming (`CREDIT`) transactions using exact amount, currency, and reference matching.
   - Pending/unsettled transfers are **never** marked reconciled; if a matching transfer is still `PENDING`, the tool returns `matched: false` (`UNMATCHED_PENDING_ONLY`) with an explicit guard note.

---

## Synthetic Sandbox Fixtures

The sandbox includes deterministic synthetic data across 5 made-up EEA/Polish business accounts. Bank and company names are used only as labels and do not mean any partnership:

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

You cannot connect a real bank account today. We plan to offer live, read-only access to EEA & Polish business bank accounts through a licensed partner, and only with the user's consent. No partner agreement is signed yet, and there is no launch date. Join the waitlist if you are interested.

👉 **Join the BankRelay waitlist:** [https://bankrelay.io](https://bankrelay.io)

## License

[MIT](./LICENSE) © 2026 BankRelay
