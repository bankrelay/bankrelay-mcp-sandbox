import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SERVER_PATH = resolve(__dirname, "../src/server.mjs");

class McpStdioClient {
  constructor() {
    this.proc = spawn(process.execPath, [SERVER_PATH], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.nextId = 1;
    this.pending = new Map();
    this.stderr = "";

    this.proc.stderr.on("data", (chunk) => {
      this.stderr += chunk.toString();
    });

    this.rl = createInterface({ input: this.proc.stdout });
    this.rl.on("line", (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      const msg = JSON.parse(trimmed);
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const { resolve: res } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        res(msg);
      }
    });
  }

  request(method, params) {
    const id = this.nextId++;
    const payload = { jsonrpc: "2.0", id, method };
    if (params !== undefined) payload.params = params;

    return new Promise((res, rej) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rej(new Error(`Timeout waiting for response to ${method} (id=${id}). stderr=${this.stderr}`));
      }, 5000);

      this.pending.set(id, {
        resolve: (msg) => {
          clearTimeout(timer);
          res(msg);
        },
      });

      this.proc.stdin.write(`${JSON.stringify(payload)}\n`);
    });
  }

  notify(method, params) {
    const payload = { jsonrpc: "2.0", method };
    if (params !== undefined) payload.params = params;
    this.proc.stdin.write(`${JSON.stringify(payload)}\n`);
  }

  async callTool(name, args = {}) {
    const resp = await this.request("tools/call", { name, arguments: args });
    assert.equal(resp.error, undefined, `Unexpected JSON-RPC error: ${JSON.stringify(resp.error)}`);
    assert.ok(Array.isArray(resp.result.content) && resp.result.content.length > 0);
    return {
      isError: resp.result.isError,
      data: JSON.parse(resp.result.content[0].text),
    };
  }

  async close() {
    this.rl.close();
    this.proc.stdin.end();
    await new Promise((res) => {
      if (this.proc.exitCode !== null) return res();
      this.proc.once("exit", res);
      setTimeout(() => {
        this.proc.kill();
        res();
      }, 1000);
    });
  }
}

test("BankRelay Sandbox MCP Server stdio end-to-end verification", async (t) => {
  const client = new McpStdioClient();
  t.after(async () => {
    await client.close();
  });

  await t.test("initialize, notifications/initialized, and ping", async () => {
    const init = await client.request("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "test-suite", version: "1.0.0" },
    });

    assert.equal(init.jsonrpc, "2.0");
    assert.equal(init.result.protocolVersion, "2025-03-26");
    assert.equal(init.result.serverInfo.name, "bankrelay-sandbox-mcp");
    assert.ok(init.result.capabilities.tools);

    client.notify("notifications/initialized");

    const ping = await client.request("ping");
    assert.deepEqual(ping.result, {});
  });

  await t.test("tools/list exposes exactly 5 strictly read-only tools", async () => {
    const resp = await client.request("tools/list");
    const tools = resp.result.tools;
    assert.equal(tools.length, 5);

    const names = tools.map((tool) => tool.name);
    assert.deepEqual(names, [
      "bank_list_accounts",
      "bank_get_balances",
      "bank_list_transactions",
      "bank_match_proforma",
      "bank_cashflow_summary",
    ]);

    for (const tool of tools) {
      assert.equal(tool.annotations.readOnlyHint, true, `${tool.name} must be readOnlyHint=true`);
      assert.equal(tool.annotations.destructiveHint, false, `${tool.name} must be destructiveHint=false`);
    }
  });

  await t.test("bank_list_accounts returns all 5 synthetic EEA/Polish banks and supports filters", async () => {
    const { isError, data } = await client.callTool("bank_list_accounts");
    assert.equal(isError, false);
    assert.equal(data.count, 5);
    assert.equal(data.access_scope, "AIS_READ_ONLY");

    const institutions = data.accounts.map((a) => a.institution);
    for (const bank of ["mBank", "PKO Bank Polski", "ING", "Revolut", "Wise"]) {
      assert.ok(institutions.includes(bank), `Expected bank ${bank} in accounts`);
    }

    const eurOnly = await client.callTool("bank_list_accounts", { currency: "EUR" });
    assert.equal(eurOnly.data.count, 2);
    assert.ok(eurOnly.data.accounts.every((a) => a.currency === "EUR"));
  });

  await t.test("bank_get_balances returns balances and per-currency totals", async () => {
    const all = await client.callTool("bank_get_balances");
    assert.equal(all.isError, false);
    assert.equal(all.data.count, 5);
    assert.ok(all.data.totals_by_currency.some((t) => t.currency === "PLN" && t.booked === 237650.4));
    assert.ok(all.data.totals_by_currency.some((t) => t.currency === "EUR" && t.booked === 52490.2));

    const single = await client.callTool("bank_get_balances", { account_id: "acc_mbank_pln" });
    assert.equal(single.isError, false);
    assert.equal(single.data.count, 1);
    assert.equal(single.data.balances[0].booked, 148250.4);
    assert.equal(single.data.balances[0].pending_delta, 6700);
  });

  await t.test("bank_list_transactions supports booked_only and pii_minimized redaction", async () => {
    const raw = await client.callTool("bank_list_transactions", { account_id: "acc_mbank_pln" });
    assert.equal(raw.isError, false);
    assert.ok(raw.data.transactions.some((tx) => tx.status === "PENDING"));
    assert.ok(raw.data.transactions.some((tx) => tx.status === "BOOKED"));

    // Verify booked_only guard
    const booked = await client.callTool("bank_list_transactions", {
      account_id: "acc_mbank_pln",
      booked_only: true,
    });
    assert.equal(booked.isError, false);
    assert.ok(booked.data.count > 0);
    assert.ok(booked.data.transactions.every((tx) => tx.status === "BOOKED"));
    assert.ok(booked.data.count < raw.data.count);

    // Verify pii_minimized redaction
    const minimized = await client.callTool("bank_list_transactions", {
      account_id: "acc_mbank_pln",
      pii_minimized: true,
    });
    assert.equal(minimized.isError, false);
    const serialized = JSON.stringify(minimized.data.transactions);

    // Must redact counterparty names, emails, phone numbers, and full IBANs
    assert.ok(!serialized.includes("Anna Nowak"), "Personal name must be redacted");
    assert.ok(!serialized.includes("Jan Kowalski"), "Personal name must be redacted");
    assert.ok(!serialized.includes("@krakowlog.example"), "Email must be redacted");
    assert.ok(!serialized.includes("+48 601 234 567"), "Phone must be redacted");
    assert.ok(!serialized.includes("PL49102028922276300500001234"), "Full IBAN must be masked");

    // Must preserve masked IBANs, pseudonymized counterparty IDs, and proforma references
    const sample = minimized.data.transactions.find((tx) => tx.reference === "PF/2026/11/0042");
    assert.ok(sample, "Proforma reference must be preserved in pii_minimized mode");
    assert.match(sample.counterparty_name, /^COUNTERPARTY_[A-F0-9]{8}$/);
    assert.match(sample.counterparty_iban, /^PL\*{4}\d{4}$/);
    assert.ok(sample.remittance_info.includes("PF/2026/11/0042"));
  });

  await t.test("bank_match_proforma matches booked transfers and blocks pending transfers", async () => {
    // 1. Exact booked match (PLN on mBank)
    const matched = await client.callTool("bank_match_proforma", {
      amount: 12500,
      currency: "PLN",
      reference: "PF/2026/11/0042",
    });
    assert.equal(matched.isError, false);
    assert.equal(matched.data.matched, true);
    assert.equal(matched.data.reconciliation_status, "MATCHED_BOOKED");
    assert.equal(matched.data.match.transaction_id, "tx_mbank_003");
    assert.equal(matched.data.match.status, "BOOKED");

    // 2. Booked-only guard: exact amount+currency+ref exists ONLY as PENDING
    const pendingBlocked = await client.callTool("bank_match_proforma", {
      amount: 8400,
      currency: "PLN",
      reference: "PF/2026/11/0099",
    });
    assert.equal(pendingBlocked.isError, false);
    assert.equal(pendingBlocked.data.matched, false);
    assert.equal(pendingBlocked.data.reconciliation_status, "UNMATCHED_PENDING_ONLY");
    assert.equal(pendingBlocked.data.match, null);
    assert.equal(pendingBlocked.data.pending_candidates_excluded, 1);
    assert.match(pendingBlocked.data.guard_note, /PENDING/i);

    // 3. Wrong amount does not match
    const wrongAmount = await client.callTool("bank_match_proforma", {
      amount: 12501,
      currency: "PLN",
      reference: "PF/2026/11/0042",
    });
    assert.equal(wrongAmount.isError, false);
    assert.equal(wrongAmount.data.matched, false);
    assert.equal(wrongAmount.data.reconciliation_status, "UNMATCHED");
  });

  await t.test("bank_cashflow_summary computes 30d inflows/outflows/net and detects recurring charges", async () => {
    const { isError, data } = await client.callTool("bank_cashflow_summary", { days: 30 });
    assert.equal(isError, false);
    assert.equal(data.window.days, 30);
    assert.equal(data.window.booked_only, true);

    const pln = data.cashflow_by_currency.find((c) => c.currency === "PLN");
    assert.ok(pln);
    // Booked PLN inflows in Nov: 12500 + 24600 + 15000 = 52100
    assert.equal(pln.inflows, 52100);
    // Booked PLN outflows in Nov: 3200 + 6800 + 9450 = 19450
    assert.equal(pln.outflows, 19450);
    assert.equal(pln.net, 32650);

    const eur = data.cashflow_by_currency.find((c) => c.currency === "EUR");
    assert.ok(eur);
    // Booked EUR inflows in Nov: 4800 + 7200 = 12000; outflows: 2400; net: 9600
    assert.equal(eur.inflows, 12000);
    assert.equal(eur.outflows, 2400);
    assert.equal(eur.net, 9600);

    const usd = data.cashflow_by_currency.find((c) => c.currency === "USD");
    assert.ok(usd);
    // Booked USD outflows in Nov: 842.5 + 180 + 125 = 1147.5 (pending -320 excluded)
    assert.equal(usd.inflows, 0);
    assert.equal(usd.outflows, 1147.5);
    assert.equal(usd.net, -1147.5);

    // Recurring charge detection
    assert.ok(data.recurring_charges.length >= 5, "Expected at least 5 recurring charges detected");
    const aws = data.recurring_charges.find((r) => r.counterparty_name.includes("Amazon Web Services"));
    assert.ok(aws);
    assert.equal(aws.cadence, "MONTHLY");
    assert.equal(aws.occurrences, 2);
    assert.equal(aws.currency, "USD");
  });

  await t.test("JSON-RPC error handling for unknown method and unknown tool", async () => {
    const unknownMethod = await client.request("nonexistent/method");
    assert.equal(unknownMethod.error.code, -32601);

    const unknownTool = await client.request("tools/call", { name: "bank_initiate_payment", arguments: {} });
    assert.equal(unknownTool.error.code, -32602);
  });
});
