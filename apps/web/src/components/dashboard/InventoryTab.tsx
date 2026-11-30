"use client";

import React, { useCallback, useEffect, useState } from "react";
import { apiRequest } from "@dineos/api-client";
import { formatMinorCurrency } from "@dineos/ui";
import { ArrowDownUp, BookOpen, Boxes, CheckCircle2, History, Plus, Truck } from "lucide-react";
import { API_V1 } from "@/lib/config";

interface Props {
  accessToken: string;
  branchId: string;
  currency: string;
  canWrite: boolean;
  onFeedback: (msg: string | null, err: string | null) => void;
}

export function InventoryTab({ accessToken, branchId, currency, canWrite, onFeedback }: Props) {
  const [subTab, setSubTab] = useState<"stock" | "recipes" | "procurement" | "movements">("stock");
  const [inventory, setInventory] = useState<any>(null);
  const [recipes, setRecipes] = useState<any[]>([]);
  const [menuItems, setMenuItems] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<any[]>([]);
  const [movements, setMovements] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);

  // Add ingredient (cleanly empty — zero hardcoded stock or cost)
  const [ingName, setIngName] = useState("");
  const [ingUnit, setIngUnit] = useState("kg");
  const [ingStock, setIngStock] = useState("");
  const [ingThreshold, setIngThreshold] = useState("");
  const [ingCostRupees, setIngCostRupees] = useState("");

  // Stock adjustment
  const [adjusting, setAdjusting] = useState<any>(null);
  const [adjType, setAdjType] = useState("ADJUSTMENT");
  const [adjDelta, setAdjDelta] = useState("");
  const [adjReason, setAdjReason] = useState("");

  // Recipe link
  const [recMenuId, setRecMenuId] = useState("");
  const [recIngId, setRecIngId] = useState("");
  const [recQty, setRecQty] = useState("");

  // Supplier & PO
  const [supName, setSupName] = useState("");
  const [supPhone, setSupPhone] = useState("");
  const [supEmail, setSupEmail] = useState("");
  const [supGstin, setSupGstin] = useState("");

  const [poSupplierId, setPoSupplierId] = useState("");
  const [poIngId, setPoIngId] = useState("");
  const [poQty, setPoQty] = useState("");
  const [poUnitCostRupees, setPoUnitCostRupees] = useState("");

  const loadData = useCallback(async () => {
    if (!accessToken || !branchId) return;
    try {
      const [inv, recs, items, sups, pos, movs] = await Promise.all([
        apiRequest<any>(API_V1, `/inventory/ingredients?branch_id=${branchId}`, { token: accessToken }),
        apiRequest<any[]>(API_V1, "/inventory/recipes", { token: accessToken }).catch(() => []),
        apiRequest<any[]>(API_V1, "/menu/items", { token: accessToken }).catch(() => []),
        apiRequest<any[]>(API_V1, "/inventory/suppliers", { token: accessToken }).catch(() => []),
        apiRequest<any[]>(API_V1, `/inventory/purchase-orders?branch_id=${branchId}`, { token: accessToken }).catch(() => []),
        apiRequest<any[]>(API_V1, `/inventory/movements?branch_id=${branchId}`, { token: accessToken }).catch(() => []),
      ]);
      setInventory(inv);
      setRecipes(recs);
      setMenuItems(items);
      setSuppliers(sups);
      setPurchaseOrders(pos);
      setMovements(movs);
    } catch (e: any) {
      onFeedback(null, e?.detail || "Failed to load inventory data.");
    }
  }, [accessToken, branchId, onFeedback]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const run = async (fn: () => Promise<void>, okMsg: string) => {
    setBusy(true);
    onFeedback(null, null);
    try {
      await fn();
      await loadData();
      onFeedback(okMsg, null);
    } catch (e: any) {
      onFeedback(null, e?.detail || e?.message || "Inventory action failed.");
    } finally {
      setBusy(false);
    }
  };

  const ingredients = inventory?.ingredients || [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Inventory &amp; Procurement</h1>
          <p className="text-xs text-slate-500 mt-0.5">{inventory?.recipe_accuracy_note || "Track live ingredient stock, wastage, recipes, and supplier purchase orders."}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 px-4 py-2.5 text-right shadow-xs">
          <div className="text-[11px] font-semibold uppercase text-slate-500">Total Stock Valuation</div>
          <div className="text-lg font-extrabold font-mono text-slate-900">
            {formatMinorCurrency(inventory?.total_stock_valuation_minor || 0, currency)}
          </div>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: "stock", label: `Ingredients (${ingredients.length})`, icon: Boxes },
          { id: "recipes", label: `Dish Recipes (${recipes.length})`, icon: BookOpen },
          { id: "procurement", label: `Suppliers & POs (${purchaseOrders.length})`, icon: Truck },
          { id: "movements", label: `Stock Ledger (${movements.length})`, icon: History },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id as any)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                subTab === t.id
                  ? "bg-slate-900 text-white"
                  : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* STOCK TAB */}
      {subTab === "stock" && (
        <div className="space-y-4">
          {canWrite && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  await apiRequest(API_V1, "/inventory/ingredients", {
                    method: "POST",
                    token: accessToken,
                    body: {
                      branch_id: branchId,
                      name: ingName.trim(),
                      unit: ingUnit,
                      initial_stock: ingStock || "0",
                      low_stock_threshold: ingThreshold || "0",
                      unit_cost_minor: Math.round(parseFloat(ingCostRupees || "0") * 100),
                    },
                  });
                  setIngName("");
                  setIngStock("");
                  setIngThreshold("");
                  setIngCostRupees("");
                }, "Ingredient added to branch inventory.");
              }}
              className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3"
            >
              <div className="text-xs font-bold text-slate-900">Add Tracked Ingredient</div>
              <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5">
                <input
                  required
                  value={ingName}
                  onChange={(e) => setIngName(e.target.value)}
                  placeholder="Ingredient name"
                  className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
                <input
                  required
                  type="number"
                  step="0.001"
                  min="0"
                  value={ingStock}
                  onChange={(e) => setIngStock(e.target.value)}
                  placeholder="Opening qty"
                  className="px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                />
                <select
                  value={ingUnit}
                  onChange={(e) => setIngUnit(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="kg">kg</option>
                  <option value="g">g</option>
                  <option value="l">liters</option>
                  <option value="ml">ml</option>
                  <option value="pcs">pieces</option>
                </select>
                <input
                  required
                  type="number"
                  step="0.001"
                  min="0"
                  value={ingThreshold}
                  onChange={(e) => setIngThreshold(e.target.value)}
                  placeholder="Alert below"
                  className="px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                />
                <input
                  required
                  type="number"
                  step="0.01"
                  min="0"
                  value={ingCostRupees}
                  onChange={(e) => setIngCostRupees(e.target.value)}
                  placeholder="Cost / unit ₹"
                  className="px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                />
              </div>
              <button
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add Ingredient
              </button>
            </form>
          )}

          {adjusting && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  await apiRequest(API_V1, `/inventory/ingredients/${adjusting.id}/adjust`, {
                    method: "POST",
                    token: accessToken,
                    body: {
                      movement_type: adjType,
                      quantity_delta: adjDelta,
                      reason: adjReason.trim(),
                    },
                  });
                  setAdjusting(null);
                  setAdjDelta("");
                  setAdjReason("");
                }, `Stock adjusted for ${adjusting.name}.`);
              }}
              className="bg-amber-50/70 rounded-2xl border border-amber-300 p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <div className="text-sm font-bold text-slate-900">
                  Adjust Stock / Record Wastage — {adjusting.name} (Current: {adjusting.current_stock} {adjusting.unit})
                </div>
                <button type="button" onClick={() => setAdjusting(null)} className="text-xs text-slate-500">
                  Close
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <select
                  value={adjType}
                  onChange={(e) => setAdjType(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
                >
                  <option value="ADJUSTMENT">Manual Stock Adjustment (+/-)</option>
                  <option value="WASTAGE">Record Wastage / Spoilage</option>
                  <option value="PURCHASE">Direct Cash Purchase (+)</option>
                </select>
                <input
                  required
                  type="number"
                  step="0.001"
                  value={adjDelta}
                  onChange={(e) => setAdjDelta(e.target.value)}
                  placeholder={adjType === "WASTAGE" ? `Qty wasted (${adjusting.unit})` : `Delta e.g. 5 or -2 (${adjusting.unit})`}
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                />
                <input
                  required
                  minLength={2}
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  placeholder="Audit reason (required)"
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
                />
                <button disabled={busy} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">
                  Save Adjustment
                </button>
              </div>
            </form>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 shadow-xs">
            {ingredients.length === 0 ? (
              <p className="p-10 text-center text-sm text-slate-500">
                No ingredients tracked yet. Add your real kitchen raw materials above.
              </p>
            ) : (
              ingredients.map((i: any) => (
                <div key={i.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-sm text-slate-900">{i.name}</div>
                    <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap gap-x-3">
                      <span>
                        On hand: <strong className="font-mono text-slate-800">{i.current_stock} {i.unit}</strong>
                      </span>
                      <span>Alert ≤ {i.low_stock_threshold} {i.unit}</span>
                      <span>Unit cost: <span className="font-mono">{formatMinorCurrency(i.unit_cost_minor, currency)}</span></span>
                      <span>Value: <strong className="font-mono">{formatMinorCurrency(i.valuation_minor, currency)}</strong></span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                        i.is_low_stock ? "bg-rose-100 text-rose-800" : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {i.is_low_stock ? "Low Stock" : "Healthy"}
                    </span>
                    {canWrite && (
                      <button
                        onClick={() => {
                          setAdjusting(i);
                          setAdjType("ADJUSTMENT");
                          setAdjDelta("");
                          setAdjReason("");
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700"
                      >
                        <ArrowDownUp className="w-3.5 h-3.5" /> Adjust / Wastage
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* RECIPES TAB */}
      {subTab === "recipes" && (
        <div className="space-y-4">
          {canWrite && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!recMenuId || !recIngId || !recQty) return;
                run(async () => {
                  await apiRequest(API_V1, "/inventory/recipes", {
                    method: "POST",
                    token: accessToken,
                    body: {
                      menu_item_id: recMenuId,
                      ingredient_id: recIngId,
                      quantity_required: recQty,
                    },
                  });
                  setRecQty("");
                }, "Recipe ingredient linked for automatic order stock deduction.");
              }}
              className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs grid grid-cols-1 sm:grid-cols-4 gap-3"
            >
              <select
                required
                value={recMenuId}
                onChange={(e) => setRecMenuId(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="">Select Menu Dish...</option>
                {menuItems.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
              <select
                required
                value={recIngId}
                onChange={(e) => setRecIngId(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="">Select Ingredient...</option>
                {ingredients.map((i: any) => (
                  <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>
                ))}
              </select>
              <input
                required
                type="number"
                step="0.001"
                min="0.001"
                value={recQty}
                onChange={(e) => setRecQty(e.target.value)}
                placeholder="Qty per dish (e.g. 0.15)"
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
              />
              <button disabled={busy} className="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-bold">
                Link Recipe
              </button>
            </form>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 shadow-xs">
            {recipes.length === 0 ? (
              <p className="p-10 text-center text-sm text-slate-500">
                No recipes linked yet. Link menu dishes to raw ingredients to enable automatic stock deduction on every order.
              </p>
            ) : (
              recipes.map((r) => (
                <div key={r.id} className="p-4 flex items-center justify-between text-sm">
                  <div>
                    <span className="font-bold text-slate-900">{r.menu_item_name}</span>
                    <span className="text-slate-400 mx-2">→</span>
                    <span className="text-slate-700">{r.ingredient_name}</span>
                  </div>
                  <span className="font-mono font-bold text-teal-800 text-xs bg-teal-50 px-2.5 py-1 rounded-full">
                    {r.quantity_required} {r.unit} / serving
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* SUPPLIERS & PURCHASE ORDERS TAB */}
      {subTab === "procurement" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Suppliers */}
          <div className="space-y-4">
            {canWrite && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  run(async () => {
                    await apiRequest(API_V1, "/inventory/suppliers", {
                      method: "POST",
                      token: accessToken,
                      body: {
                        name: supName.trim(),
                        phone: supPhone.trim() || undefined,
                        email: supEmail.trim() || undefined,
                        gstin: supGstin.trim() || undefined,
                      },
                    });
                    setSupName("");
                    setSupPhone("");
                    setSupEmail("");
                    setSupGstin("");
                  }, "Supplier added.");
                }}
                className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-2.5"
              >
                <div className="text-xs font-bold text-slate-900">Add Supplier</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input required value={supName} onChange={(e) => setSupName(e.target.value)} placeholder="Supplier Name" className="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                  <input value={supPhone} onChange={(e) => setSupPhone(e.target.value)} placeholder="Phone (optional)" className="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                  <input value={supEmail} onChange={(e) => setSupEmail(e.target.value)} placeholder="Email (optional)" className="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                  <input value={supGstin} onChange={(e) => setSupGstin(e.target.value)} placeholder="GSTIN (optional)" className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono" />
                </div>
                <button disabled={busy} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">
                  + Save Supplier
                </button>
              </form>
            )}

            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-2">
              <div className="font-bold text-sm text-slate-900">Suppliers ({suppliers.length})</div>
              {suppliers.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">No suppliers registered yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {suppliers.map((s) => (
                    <div key={s.id} className="py-2.5 text-xs">
                      <div className="font-bold text-slate-900">{s.name}</div>
                      <div className="text-slate-500">
                        {[s.phone, s.email, s.gstin ? `GSTIN: ${s.gstin}` : null].filter(Boolean).join(" · ") || "No contact details"}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Purchase Orders */}
          <div className="space-y-4">
            {canWrite && suppliers.length > 0 && ingredients.length > 0 && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!poSupplierId || !poIngId || !poQty) return;
                  run(async () => {
                    await apiRequest(API_V1, "/inventory/purchase-orders", {
                      method: "POST",
                      token: accessToken,
                      body: {
                        branch_id: branchId,
                        supplier_id: poSupplierId,
                        items: [
                          {
                            ingredient_id: poIngId,
                            quantity_ordered: poQty,
                            unit_cost_minor: Math.round(parseFloat(poUnitCostRupees || "0") * 100),
                          },
                        ],
                      },
                    });
                    setPoQty("");
                    setPoUnitCostRupees("");
                  }, "Purchase order created.");
                }}
                className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-2.5"
              >
                <div className="text-xs font-bold text-slate-900">Create Purchase Order</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select required value={poSupplierId} onChange={(e) => setPoSupplierId(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white">
                    <option value="">Select Supplier...</option>
                    {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                  <select required value={poIngId} onChange={(e) => setPoIngId(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white">
                    <option value="">Select Ingredient...</option>
                    {ingredients.map((i: any) => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}
                  </select>
                  <input required type="number" step="0.001" min="0.001" value={poQty} onChange={(e) => setPoQty(e.target.value)} placeholder="Order qty" className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono" />
                  <input required type="number" step="0.01" min="0" value={poUnitCostRupees} onChange={(e) => setPoUnitCostRupees(e.target.value)} placeholder="Unit cost ₹" className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono" />
                </div>
                <button disabled={busy} className="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-bold">
                  Issue Purchase Order
                </button>
              </form>
            )}

            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-2">
              <div className="font-bold text-sm text-slate-900">Purchase Orders ({purchaseOrders.length})</div>
              {purchaseOrders.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">No purchase orders created yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {purchaseOrders.map((po) => (
                    <div key={po.id} className="py-3 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-bold text-slate-900 font-mono">
                          {po.po_number} · <span className="font-sans">{po.supplier_name}</span>
                        </div>
                        <div className="text-slate-500">
                          Total <strong className="font-mono">{formatMinorCurrency(po.total_minor, currency)}</strong> · {po.status}
                        </div>
                      </div>
                      {po.status !== "RECEIVED" && canWrite ? (
                        <button
                          disabled={busy}
                          onClick={() =>
                            run(
                              () => apiRequest(API_V1, `/inventory/purchase-orders/${po.id}/receive`, { method: "POST", token: accessToken }),
                              `${po.po_number} received and stock updated.`
                            )
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Mark Received
                        </button>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                          {po.status}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MOVEMENTS LEDGER */}
      {subTab === "movements" && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs overflow-x-auto">
          {movements.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">No stock movements logged yet.</p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase">
                  <th className="py-2 pr-4">Time</th>
                  <th className="py-2 pr-4">Ingredient</th>
                  <th className="py-2 pr-4">Type</th>
                  <th className="py-2 pr-4">Qty Delta</th>
                  <th className="py-2">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {movements.map((m) => {
                  const negative = String(m.quantity_delta).startsWith("-");
                  return (
                    <tr key={m.id}>
                      <td className="py-2.5 pr-4 text-slate-500">{new Date(m.created_at).toLocaleString()}</td>
                      <td className="py-2.5 pr-4 font-semibold text-slate-900">{m.ingredient_name}</td>
                      <td className="py-2.5 pr-4">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[10px]">
                          {m.movement_type}
                        </span>
                      </td>
                      <td className={`py-2.5 pr-4 font-mono font-bold ${negative ? "text-rose-600" : "text-emerald-700"}`}>
                        {negative ? m.quantity_delta : `+${m.quantity_delta}`}
                      </td>
                      <td className="py-2.5 text-slate-600">{m.reason || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
