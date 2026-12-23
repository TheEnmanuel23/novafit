import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { fetchAll, type Db } from '../db'
import { safe, round2 } from '../util'

export function registerInventory(server: McpServer, db: Db) {
  server.registerTool(
    'get_inventory',
    {
      title: 'Inventory',
      description:
        'Products with stock, price, cost, margin and stock value (prices in C$). low_stock_only returns products at or below their low_stock_threshold.',
      inputSchema: {
        low_stock_only: z.boolean().optional(),
        out_of_stock_only: z.boolean().optional(),
        category: z.string().optional().describe('Category name fragment.'),
        search: z.string().optional().describe('Name / SKU / barcode fragment.'),
      },
      annotations: { readOnlyHint: true },
    },
    safe(async (a) => {
      const rows = await fetchAll<Record<string, any>>((f, t) =>
        db()
          .from('products')
          .select('id, name, sku, barcode, price, cost, quantity_available, low_stock_threshold, unit, show_in_catalog, category:product_categories(name)')
          .eq('deleted', false).order('name').range(f, t) as any
      )
      const s = a.search?.toLowerCase()
      const c = a.category?.toLowerCase()
      const items = rows
        .map((p) => {
          const qty = Number(p['quantity_available']), price = Number(p['price']), cost = Number(p['cost'])
          return {
            name: p['name'], sku: p['sku'], barcode: p['barcode'],
            category: p['category']?.name ?? null,
            unit: p['unit'], quantity: qty, low_stock_threshold: Number(p['low_stock_threshold']),
            price, cost,
            margin_pct: price > 0 ? round2(((price - cost) / price) * 100) : null,
            stock_cost_value: round2(qty * cost), stock_retail_value: round2(qty * price),
            low_stock: qty <= Number(p['low_stock_threshold']), in_catalog: p['show_in_catalog'],
          }
        })
        .filter((p) => {
          if (a.low_stock_only && !p.low_stock) return false
          if (a.out_of_stock_only && p.quantity > 0) return false
          if (c && !(p.category ?? '').toLowerCase().includes(c)) return false
          if (s && !`${p.name} ${p.sku ?? ''} ${p.barcode ?? ''}`.toLowerCase().includes(s)) return false
          return true
        })
      return {
        count: items.length,
        totals: {
          units_in_stock: round2(items.reduce((n, p) => n + Math.max(p.quantity, 0), 0)),
          stock_cost_value: round2(items.reduce((n, p) => n + Math.max(p.stock_cost_value, 0), 0)),
          stock_retail_value: round2(items.reduce((n, p) => n + Math.max(p.stock_retail_value, 0), 0)),
          low_stock_items: items.filter((p) => p.low_stock).length,
        },
        products: items,
      }
    })
  )
}
