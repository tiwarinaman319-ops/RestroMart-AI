import type { McpCallLog, McpResourceInfo, McpToolInfo } from '../src/types/procurement.ts';
import { procurementStore } from './procurementData.ts';

const SERVER_INFO = {
  name: 'restromart-procurement-mcp',
  version: '1.2.0',
  protocolVersion: '2025-03-26',
};

export const MCP_TOOLS: McpToolInfo[] = [
  {
    name: 'mcp_inventory_check',
    description:
      'Query real-time verified supplier batch inventory, FSSAI lot code, and chilled shelf-life across the active corridor.',
    inputSchema: {
      type: 'object',
      properties: {
        item: { type: 'string', description: 'Produce, dairy, or prep item (e.g. "paneer", "red onions", "chapati")' },
        locality: { type: 'string', description: 'Kitchen locality (e.g. "Vasai East")' },
      },
      required: ['item'],
    },
  },
  {
    name: 'mcp_slot_lock',
    description:
      'Inspect or check atomic reservation capacity for a scheduled wholesale delivery window.',
    inputSchema: {
      type: 'object',
      properties: {
        slotId: { type: 'string', description: 'Delivery slot ID (e.g. "SLOT-TDY-1700")' },
      },
      required: ['slotId'],
    },
  },
  {
    name: 'mcp_erp_invoice_sync',
    description:
      'Push a tenant-scoped 7-day Udhaar Khata invoice snapshot to the restaurant’s Tally/Zoho Books ERP ledger.',
    inputSchema: {
      type: 'object',
      properties: {
        invoiceId: { type: 'string', description: 'Khata invoice ID belonging to the active buyer (e.g. "KHT-2026-8841")' },
        erpTarget: { type: 'string', enum: ['TallyPrime', 'ZohoBooks', 'Petpooja'], description: 'Destination accounting system' },
      },
      required: ['invoiceId'],
    },
  },
  {
    name: 'mcp_dispatch_webhook',
    description:
      'Emit a structured delivery ETA update to the buyer kitchen display system (KDS) for an owned order.',
    inputSchema: {
      type: 'object',
      properties: {
        orderId: { type: 'string', description: 'Order or booking ID owned by the caller' },
        channel: { type: 'string', enum: ['KDS', 'WhatsAppOps', 'SlackKitchen'], description: 'Target kitchen channel' },
      },
      required: ['orderId'],
    },
  },
];

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: Record<string, unknown>;
  error?: { code: number; message: string; data?: Record<string, unknown> };
}

class McpRouter {
  private logs: McpCallLog[] = [];

  public getLogs(): McpCallLog[] {
    return this.logs.slice(0, 30);
  }

  public getResources(): McpResourceInfo[] {
    const articles = procurementStore.getKbArticles();
    return [
      {
        uri: 'restromart://corridors/vasai-virar',
        name: 'Vasai-Virar Corridor Status',
        mimeType: 'application/json',
        description: 'Live hub status, open delivery windows, and Instant Dispatch readiness.',
      },
      ...articles.map((a) => ({
        uri: `kb://articles/${a.id}`,
        name: `${a.id}: ${a.title}`,
        mimeType: 'text/plain',
        description: `Approved KB policy (${a.category}, v${a.version})`,
      })),
    ];
  }

  public handleJsonRpc(
    req: JsonRpcRequest,
    activeBuyerId: string,
  ): { response: JsonRpcResponse; durationMs: number; summary: string } {
    const started = Date.now();
    const id = req.id ?? `rpc-${Date.now()}`;
    const method = String(req.method || '');
    const params = req.params && typeof req.params === 'object' ? req.params : {};

    let response: JsonRpcResponse;
    let summary = '';
    let toolName: string | undefined;

    if (req.jsonrpc !== '2.0') {
      response = {
        jsonrpc: '2.0',
        id,
        error: { code: -32600, message: 'Invalid Request: jsonrpc must be "2.0".' },
      };
      summary = 'Invalid JSON-RPC version';
    } else if (method === 'initialize') {
      response = {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: SERVER_INFO.protocolVersion,
          serverInfo: { name: SERVER_INFO.name, version: SERVER_INFO.version },
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: true },
          },
        },
      };
      summary = `Initialized ${SERVER_INFO.name} v${SERVER_INFO.version}`;
    } else if (method === 'tools/list') {
      response = {
        jsonrpc: '2.0',
        id,
        result: { tools: MCP_TOOLS },
      };
      summary = `Listed ${MCP_TOOLS.length} MCP tools`;
    } else if (method === 'resources/list') {
      const resources = this.getResources();
      response = {
        jsonrpc: '2.0',
        id,
        result: { resources },
      };
      summary = `Listed ${resources.length} MCP resources`;
    } else if (method === 'resources/read') {
      const uri = String(params.uri || '');
      if (uri === 'restromart://corridors/vasai-virar') {
        const slots = procurementStore.getDeliverySlots('main');
        const payload = {
          corridor: 'Vasai-Virar & Mumbai Western Suburbs',
          hubStatus: 'operational',
          openSlots: slots.filter((s) => s.status === 'available').length,
          totalSlots: slots.length,
          instantDispatchAvgEtaMins: 24,
        };
        response = {
          jsonrpc: '2.0',
          id,
          result: {
            contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(payload, null, 2) }],
          },
        };
        summary = `Read corridor resource (${payload.openSlots} open slots)`;
      } else if (uri.startsWith('kb://articles/')) {
        const kbId = uri.replace('kb://articles/', '').trim();
        const art = procurementStore.getKbArticles().find((a) => a.id === kbId);
        if (!art) {
          response = {
            jsonrpc: '2.0',
            id,
            error: { code: -32004, message: `KB resource ${kbId} not found.` },
          };
          summary = `Missing resource ${kbId}`;
        } else {
          response = {
            jsonrpc: '2.0',
            id,
            result: {
              contents: [{ uri, mimeType: 'text/plain', text: `${art.title}\n\n${art.content}` }],
            },
          };
          summary = `Read ${art.id}: ${art.title}`;
        }
      } else {
        response = {
          jsonrpc: '2.0',
          id,
          error: { code: -32004, message: `Unknown resource URI: ${uri}` },
        };
        summary = 'Unknown MCP resource URI';
      }
    } else if (method === 'tools/call') {
      toolName = String(params.name || '');
      const args =
        params.arguments && typeof params.arguments === 'object'
          ? (params.arguments as Record<string, unknown>)
          : {};

      const exec = this.executeTool(toolName, args, activeBuyerId);
      if (exec.error) {
        response = {
          jsonrpc: '2.0',
          id,
          error: exec.error,
        };
        summary = exec.summary;
      } else {
        response = {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(exec.data) }],
            structuredContent: exec.data,
            isError: false,
          },
        };
        summary = exec.summary;
      }
    } else {
      response = {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      };
      summary = `Unknown method ${method}`;
    }

    const durationMs = Math.max(3, Date.now() - started);
    const logEntry: McpCallLog = {
      id: String(id),
      timestamp: new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }),
      method,
      toolName,
      tenantId: activeBuyerId,
      durationMs,
      ok: !response.error,
      request: { jsonrpc: req.jsonrpc, id, method, params },
      response: response as unknown as Record<string, unknown>,
    };
    this.logs = [logEntry, ...this.logs].slice(0, 40);

    return { response, durationMs, summary };
  }

  private executeTool(
    toolName: string,
    args: Record<string, unknown>,
    activeBuyerId: string,
  ): {
    data?: Record<string, unknown>;
    error?: { code: number; message: string; data?: Record<string, unknown> };
    summary: string;
  } {
    switch (toolName) {
      case 'mcp_inventory_check': {
        const item = String(args.item || 'Red Onions').slice(0, 80);
        const locality = String(args.locality || 'Vasai East').slice(0, 80);
        const quotes = procurementStore.queryMandiRates({ item, locality });
        const lots = quotes.map((q, idx) => ({
          vendorName: q.vendorName,
          item: q.item,
          grade: q.grade,
          availableUnits: q.minOrderQty * (6 - idx),
          unit: q.unit,
          rateInr: q.pricePerUnit,
          fssaiLot: `FSSAI-MH-${202604 + idx * 17}`,
          coldChainTempC: q.item.toLowerCase().includes('paneer') || q.item.toLowerCase().includes('broiler') ? 3.8 : 18.2,
          instantDispatch: q.instantDispatch,
        }));
        return {
          data: { item, locality, lotCount: lots.length, lots },
          summary:
            lots.length > 0
              ? `Verified ${lots.length} FSSAI lot(s) for ${item} in ${locality}`
              : `No live lots found for ${item} in ${locality}`,
        };
      }

      case 'mcp_slot_lock': {
        const slotId = String(args.slotId || '').trim();
        const slot = procurementStore.getDeliverySlots().find((s) => s.id === slotId);
        if (!slot) {
          return {
            error: { code: -32004, message: `Delivery slot ${slotId} does not exist.` },
            summary: `Slot ${slotId} not found`,
          };
        }
        return {
          data: {
            slotId: slot.id,
            label: slot.label,
            status: slot.status,
            capacityLeft: slot.capacityLeft,
            holdToken: slot.status === 'available' ? `HLD-${slot.id}-${Math.floor(100 + Math.random() * 899)}` : null,
            holdTtlSeconds: slot.status === 'available' ? 180 : 0,
          },
          summary: `${slot.label} — ${slot.status} (${slot.capacityLeft} bays left)`,
        };
      }

      case 'mcp_erp_invoice_sync': {
        const invoiceId = String(args.invoiceId || '').trim();
        const erpTarget = String(args.erpTarget || 'TallyPrime');
        const check = procurementStore.getInvoiceScoped(invoiceId, activeBuyerId);
        if (check.forbidden) {
          return {
            error: {
              code: -32003,
              message: 'Access denied: requested invoice belongs to another buyer account.',
              data: { code: 'CROSS_TENANT_BLOCKED' },
            },
            summary: `Blocked cross-tenant ERP sync for ${invoiceId}`,
          };
        }
        if (!check.invoice) {
          return {
            error: { code: -32004, message: `Invoice ${invoiceId} not found.` },
            summary: `Invoice ${invoiceId} not found`,
          };
        }
        const voucherId = `${erpTarget.slice(0, 3).toUpperCase()}-${Math.floor(100000 + Math.random() * 899999)}`;
        return {
          data: {
            synced: true,
            erpTarget,
            voucherId,
            invoiceId: check.invoice.id,
            vendorName: check.invoice.vendorName,
            amountInr: check.invoice.amountInr,
            status: check.invoice.status,
            tenantId: activeBuyerId,
          },
          summary: `Synced ${check.invoice.id} (₹${check.invoice.amountInr.toLocaleString('en-IN')}) to ${erpTarget} (${voucherId})`,
        };
      }

      case 'mcp_dispatch_webhook': {
        const orderId = String(args.orderId || '').trim();
        const channel = String(args.channel || 'KDS');
        const check = procurementStore.getOrderScoped(orderId, activeBuyerId);
        if (check.forbidden) {
          return {
            error: {
              code: -32003,
              message: 'Access denied: cannot emit dispatch webhook for another customer’s order.',
              data: { code: 'CROSS_TENANT_BLOCKED' },
            },
            summary: `Blocked cross-tenant webhook for ${orderId}`,
          };
        }
        if (!check.order) {
          return {
            error: { code: -32004, message: `Order ${orderId} not found for buyer ${activeBuyerId}.` },
            summary: `Order ${orderId} not found`,
          };
        }
        const deliveryEventId = `EVT-${Math.floor(40000 + Math.random() * 59999)}`;
        return {
          data: {
            delivered: true,
            eventId: deliveryEventId,
            channel,
            orderId: check.order.orderId,
            vendorName: check.order.vendorName,
            etaMins: check.order.etaMins,
            status: check.order.status,
          },
          summary: `Dispatched ${channel} event ${deliveryEventId} for ${check.order.orderId}`,
        };
      }

      default:
        return {
          error: { code: -32601, message: `Unknown MCP tool: ${toolName}` },
          summary: `Unknown MCP tool ${toolName}`,
        };
    }
  }
}

export const mcpRouter = new McpRouter();
